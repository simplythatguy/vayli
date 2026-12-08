import Foundation

/// What the phone's loudspeaker plays, on the capture clock: 16 kHz audio placed at the monotonic ms
/// it leaves the speaker. Fed from the voices' player (`TranslationVoice.onPlayerAudio`), cut when a
/// voice is paused, read by the talk-over detector (and by the debug echo simulator).
final class LoudspeakerReference {
  private var segments: [(startMs: Double, samples: [Int16])] = []
  static let sampleRate = 16.0 // samples per ms

  func add(_ samples: [Int16], startMs: Double) {
    guard !samples.isEmpty else { return }
    segments.append((startMs, samples))
  }

  /// Nothing after `afterMs` is played (the voice was paused or stopped).
  func cut(afterMs: Double) {
    segments = segments.compactMap { segment in
      if segment.startMs >= afterMs { return nil }
      let keep = Int(((afterMs - segment.startMs) * Self.sampleRate).rounded(.down))
      return keep >= segment.samples.count ? segment : (segment.startMs, Array(segment.samples.prefix(keep)))
    }
  }

  /// Forgets audio that ended before `beforeMs`.
  func prune(beforeMs: Double) {
    segments.removeAll { $0.startMs + Double($0.samples.count) / Self.sampleRate < beforeMs }
  }

  /// When the last audio placed so far ends (-infinity when none).
  var endMs: Double {
    segments.map { $0.startMs + Double($0.samples.count) / Self.sampleRate }.max() ?? -.infinity
  }

  /// The `count` samples that end at `endMs` (overlapping audio summed, nothing placed = 0), −1…1.
  func window(endMs: Double, count: Int) -> [Float] {
    var out = [Float](repeating: 0, count: count)
    let startMs = endMs - Double(count) / Self.sampleRate
    for segment in segments {
      let segmentEnd = segment.startMs + Double(segment.samples.count) / Self.sampleRate
      if segmentEnd <= startMs || segment.startMs >= endMs { continue }
      let offset = Int(((segment.startMs - startMs) * Self.sampleRate).rounded())
      let from = max(0, offset)
      let to = min(count, offset + segment.samples.count)
      if from >= to { continue }
      for index in from..<to { out[index] += Float(segment.samples[index - offset]) / 32768 }
    }
    return out
  }

  /// Adds what the speaker plays into microphone samples (the debug echo simulator): `gain`, `delayMs`.
  func mix(into samples: inout [Int16], endMs: Double, gain: Float, delayMs: Double) {
    let echo = window(endMs: endMs - delayMs, count: samples.count)
    for index in samples.indices where echo[index] != 0 {
      let mixed = Float(samples[index]) + echo[index] * 32768 * gain
      samples[index] = Int16(max(-32768, min(32767, mixed)))
    }
  }
}

/// Band amplitudes of 16 ms of 16 kHz audio, every 10 ms: a 256-point Hann-windowed FFT summed into
/// six bands across speech (150 Hz–7 kHz). Amplitude = root mean square of the band's bins.
struct BandAnalysis {
  static let size = 256
  static let hop = 160
  /// Band edges in FFT bins (62.5 Hz each): 150–400, 400–800, 800–1500, 1500–2500, 2500–4000, 4000–7000 Hz.
  static let bands: [Range<Int>] = [3..<7, 7..<13, 13..<24, 24..<40, 40..<64, 64..<112]
  private static let window: [Float] = (0..<size).map { 0.5 - 0.5 * Float(cos(2 * Double.pi * Double($0) / Double(size))) }
  private static let cosines: [Float] = (0..<(size / 2)).map { Float(cos(-2 * Double.pi * Double($0) / Double(size))) }
  private static let sines: [Float] = (0..<(size / 2)).map { Float(sin(-2 * Double.pi * Double($0) / Double(size))) }
  private static let reversed: [Int] = (0..<size).map { index in
    var value = 0
    var bits = index
    for _ in 0..<8 { value = (value << 1) | (bits & 1); bits >>= 1 }
    return value
  }

  /// `samples`: exactly `size` values, −1…1.
  static func amplitudes(_ samples: [Float]) -> [Float] {
    var real = [Float](repeating: 0, count: size)
    var imag = [Float](repeating: 0, count: size)
    for index in 0..<size { real[reversed[index]] = samples[index] * window[index] }
    var length = 2
    while length <= size {
      let half = length / 2
      let stride = size / length
      var start = 0
      while start < size {
        for k in 0..<half {
          let c = cosines[k * stride], s = sines[k * stride]
          let i = start + k, j = i + half
          let tr = real[j] * c - imag[j] * s
          let ti = real[j] * s + imag[j] * c
          real[j] = real[i] - tr
          imag[j] = imag[i] - ti
          real[i] += tr
          imag[i] += ti
        }
        start += length
      }
      length <<= 1
    }
    return bands.map { band in
      var sum: Float = 0
      for bin in band { sum += real[bin] * real[bin] + imag[bin] * imag[bin] }
      return (sum / Float(band.count)).squareRoot() / Float(size)
    }
  }
}

/// Talk-over: someone speaks while the phone's loudspeaker plays (docs/live-engine.md §4, "Talk-over").
///
/// The microphone hears the loudspeaker; the detector knows what the loudspeaker plays (`reference`).
/// - The echo's delay: the lag (−40…+270 ms) at which rises of the microphone's level line up with rises of
///   the played audio's, as a running score per lag that moves only on clear, repeated evidence.
/// - The echo path, per band of six: a normalised LMS filter over 160 ms of the played audio's band amplitudes
///   around that delay (direct sound and early reverberation), learned only from frames that say something
///   about it, and, once the band decides, allowed to rise only slowly so a talker is not learned as echo.
/// - A frame is "excess" when the microphone is louder than the expected echo (the largest prediction over the
///   next 30 ms) plus the room's noise by more than the band's threshold, in at least two bands that decide.
///   A band decides once it has learned on 60 frames and predicts within 3 dB on average. The threshold is
///   learned: the 98th percentile of how far echo-only frames stray above the expectation, plus 3 dB, never
///   under 6 dB. Clipped frames neither decide nor teach.
/// - Someone is talking over the speaker when 7 of the last 10 frames (100 ms) are excess; the onset is the
///   first excess frame of that run.
/// All numbers are in `stats` for the on-device check; measured in tests/swift/talkover.
final class TalkOverDetector {
  struct Settings: Equatable {
    /// Lags searched for the echo's delay, in 10 ms frames: −40…+270 ms from the played audio's timestamp.
    var taps = 32
    /// The played audio may reach the microphone this many 10 ms frames before its timestamp says.
    var leadFrames = 4
    /// Filter length around the delay: from `pathLead` frames before it to the rest after (early reverberation).
    var pathTaps = 16
    var pathLead = 3
    /// Deciding uses the largest prediction over this many frames ahead.
    var lookAheadFrames = 3
    /// How fast a deciding band's expected echo may rise, dB per second of learning frames.
    var riseDbPerSecond: Float = 20
    /// Frames the delay is estimated over, and how often.
    var delayWindow = 300
    var delayEvery = 20
    /// Frames of played sound the first delay estimate needs.
    var delayFrames = 60
    /// Correlation the delay needs before it is trusted (of the envelopes' rises).
    var delayCorrelation: Float = 0.3
    var delayHysteresis: Float = 0.1
    /// Lowest noise floor per band (band amplitude; −80 dB): a microphone is never digitally silent.
    var noiseFloorMin: Float = 1e-4
    var stepSize: Float = 0.25
    var marginDb: Float = 6
    var headroomDb: Float = 3
    var quantile: Float = 0.98
    var quantileStepDb: Float = 0.25
    var excessBands = 2
    var windowFrames = 10
    var fireFrames = 7
    /// Before any decision: frames the echo path learned from where the microphone was well above the noise,
    /// and how well it must predict them by then (average error, dB).
    var readyFrames = 60
    var readyFitDb: Float = 3
    static let standard = Settings()
  }

  struct Onset: Equatable {
    /// First microphone sample of the speech over the speaker, and its capture time.
    let sample: Int64
    let atMs: Double
    /// When the detector was sure (capture time of the frame that decided).
    let decidedAtMs: Double
  }

  /// The detector's numbers (`PlaybackStats.talkOver*`, the on-device check).
  struct Stats: Equatable {
    /// 10 ms frames analysed while the speaker could be heard, and those the echo path learned from.
    var echoFrames = 0
    var learnedFrames = 0
    /// Frames where the microphone clipped (left out: neither deciding nor learning).
    var clippedFrames = 0
    /// How well the learned path predicts the echo, per band: running average of |microphone − expected| in dB
    /// on echo-only frames well above the noise (99 until measured). Small (a few dB) when the path is learned.
    var fitDb: [Float] = []
    /// Bands that take part in decisions: learned on `readyFrames` of their own frames and fitting within `readyFitDb`.
    var readyBands = 0
    var isReady = false
    var onsets = 0
    /// The echo's delay found by correlation (ms after the played audio's timestamp; nil until found), and that correlation.
    var delayMs: Double?
    var delayCorrelation: Float = 0
    /// Learned echo path gain per band (sum of the filter), dB; and the learned threshold per band, dB.
    var echoGainDb: [Float] = []
    var thresholdDb: [Float] = []
    /// Largest excess seen on an echo-only frame since start: how close pure playback came to a decision, dB above threshold.
    var closestFalseDb: Float = -.infinity
    /// Largest excess of the frame that decided the last onset, dB above threshold.
    var lastOnsetExcessDb: Float = 0
    /// Detection delay of the last onset: decided − onset, ms.
    var lastDelayMs: Double = 0
  }

  /// One analysed frame while the speaker could be heard (measurement tools only), dB per band.
  struct Frame {
    let atMs: Double
    let micDb: [Float]
    let expectedDb: [Float]
    let noiseDb: [Float]
    let thresholdDb: [Float]
    let isExcess: Bool
    let isReady: Bool
    let delayMs: Double?
  }

  let settings: Settings
  let reference = LoudspeakerReference()
  var onFrame: ((Frame) -> Void)?
  private(set) var stats = Stats()
  /// The learned filter per band, by lag (measurement tools).
  var learnedPath: [[Float]] { filter }
  var learnedLags: Range<Int> { pathLags }
  private let bandCount = BandAnalysis.bands.count
  private var filter: [[Float]]
  private var history: [[Float]]
  private var noise: [Float]
  private var threshold: [Float]
  /// Per band: the running `quantile` of how far the microphone is above the expected echo on echo-only frames, dB.
  private var spread: [Float]
  private var micBuffer = [Float]()
  private var bufferStartSample: Int64 = 0
  private var bufferStartMs = 0.0
  /// Recent frames: excess or not, with their first sample and capture time.
  private var recent: [(excess: Bool, sample: Int64, atMs: Double)] = []
  private var lastReferenceFrame = -1_000_000
  /// Broadband envelopes for the delay search: the microphone's, and the played audio's at lag 0 (ring, newest last).
  private var micEnvelope: [Float] = []
  private var playedEnvelope: [Float] = []
  private var playedActive: [Bool] = []
  private var lastMicLevel: Float = -100
  private var lastPlayedLevel: Float = -100
  /// The echo's delay as a filter lag, once found.
  private var delayLag: Int?
  private var lagScores: [Float] = []
  /// Frames each band learned from while the microphone was well above the noise there.
  private var bandFrames: [Int]
  private var frameIndex = 0
  private var fired = false

  /// Largest error a deciding band learns from, as a share of its expected echo: a rise of `riseDbPerSecond`.
  private let riseLimit: Float

  init(settings: Settings = .standard) {
    self.settings = settings
    riseLimit = (pow(10, settings.riseDbPerSecond / 20 / 100) - 1) / settings.stepSize
    filter = Array(repeating: Array(repeating: 0, count: settings.taps), count: bandCount)
    history = Array(repeating: Array(repeating: 0, count: settings.taps), count: bandCount)
    noise = Array(repeating: settings.noiseFloorMin, count: bandCount)
    threshold = Array(repeating: settings.marginDb, count: bandCount)
    spread = Array(repeating: settings.marginDb - settings.headroomDb, count: bandCount)
    stats.echoGainDb = Array(repeating: -.infinity, count: bandCount)
    stats.fitDb = Array(repeating: 99, count: bandCount)
    bandFrames = Array(repeating: 0, count: bandCount)
    stats.thresholdDb = threshold
  }

  /// Feeds microphone audio (16 kHz) whose first sample is `startSample`, captured at `startMs`.
  /// Returns the onset of speech over the loudspeaker when this audio decides it (once per run of speech).
  func process(_ samples: [Int16], startSample: Int64, startMs: Double) -> Onset? {
    // Times follow the capture clock of each delivery; the frame carries the samples still buffered.
    bufferStartSample = startSample - Int64(micBuffer.count)
    bufferStartMs = startMs - Double(micBuffer.count) / LoudspeakerReference.sampleRate
    micBuffer.append(contentsOf: samples.map { Float($0) / 32768 })
    var onset: Onset?
    // A frame is the last `size` samples, every `hop` samples.
    while micBuffer.count >= BandAnalysis.size {
      let frame = Array(micBuffer.prefix(BandAnalysis.size))
      let frameStartSample = bufferStartSample
      let frameStartMs = bufferStartMs
      let frameEndMs = frameStartMs + Double(BandAnalysis.size) / LoudspeakerReference.sampleRate
      if let found = analyse(frame, startSample: frameStartSample, startMs: frameStartMs, endMs: frameEndMs) { onset = onset ?? found }
      micBuffer.removeFirst(BandAnalysis.hop)
      bufferStartSample += Int64(BandAnalysis.hop)
      bufferStartMs += Double(BandAnalysis.hop) / LoudspeakerReference.sampleRate
    }
    reference.prune(beforeMs: startMs - Double(settings.taps + settings.leadFrames + 10) * 10)
    return onset
  }

  private func analyse(_ frame: [Float], startSample: Int64, startMs: Double, endMs: Double) -> Onset? {
    frameIndex += 1
    let mic = BandAnalysis.amplitudes(frame)
    // A clipped frame (the microphone saturated by the speaker) is distorted beyond any echo model: it
    // neither decides nor teaches.
    let clipped = frame.contains { abs($0) >= 0.98 }
    if clipped { stats.clippedFrames += 1 }
    let leadMs = Double(settings.leadFrames) * 10
    let played = BandAnalysis.amplitudes(reference.window(endMs: endMs + leadMs, count: BandAnalysis.size))
    var referenceActive = false
    for band in 0..<bandCount {
      history[band].removeLast()
      history[band].insert(played[band], at: 0)
      if played[band] > 1e-4 { referenceActive = true }
    }
    if referenceActive { lastReferenceFrame = frameIndex }
    let audible = frameIndex - lastReferenceFrame < settings.taps
    // The room's noise per band: follows quiet frames down at once, rises 0.5 dB a second.
    for band in 0..<bandCount {
      noise[band] = max(settings.noiseFloorMin, mic[band] < noise[band] ? mic[band] : noise[band] * 1.000576)
    }
    trackDelay(mic: mic, played: played, active: referenceActive)
    guard audible else {
      recent.removeAll()
      fired = false
      return nil
    }
    stats.echoFrames += 1
    var expected = [Float](repeating: 0, count: bandCount)
    var energy = [Float](repeating: 0, count: bandCount)
    var excessDb = [Float](repeating: -.infinity, count: bandCount)
    var excessBands = 0
    let lags = pathLags
    // Deciding compares with the largest prediction over the next `lookAheadFrames` (the played audio is known
    // ahead): a learned path that is a little late on an isolated sound (a click, a breath after silence) must
    // not make the phone's own sound look like a new voice.
    let ahead = min(settings.lookAheadFrames, lags.lowerBound)
    var bound = [Float](repeating: 0, count: bandCount)
    for band in 0..<bandCount {
      var power: Float = 0
      for tap in lags { power += history[band][tap] * history[band][tap] }
      for shift in 0...ahead {
        var estimate: Float = 0
        for tap in lags { estimate += filter[band][tap] * history[band][tap - shift] }
        if shift == 0 { expected[band] = estimate }
        bound[band] = max(bound[band], estimate)
      }
      energy[band] = power
      let ratio = 20 * log10((mic[band] + 1e-7) / (bound[band] + noise[band] * 2 + 1e-7))
      excessDb[band] = ratio - threshold[band]
      if excessDb[band] > 0 && isBandReady(band) { excessBands += 1 }
    }
    let isExcess = stats.isReady && !clipped && excessBands >= settings.excessBands
    // Learn the echo path and the threshold on frames that are echo only, once the delay is known. A frame where
    // any deciding band already looks like someone else (one band above its threshold) teaches nothing: a
    // talker who has not been caught yet must not be learned as echo.
    var learned = false
    if delayLag != nil && excessBands == 0 && !fired && !clipped {
      // The path, per band, from frames that say something about it: the microphone well above the noise in
      // that band (how loud the echo is), or the played audio so loud there (50 dB over the noise) that a
      // microphone at the noise means the speaker cannot make that band. A frame whose echo would sink in the
      // noise anyway says nothing, and learning from it would pull the path toward zero.
      let reach = settings.noiseFloorMin * settings.noiseFloorMin * Float(lags.count)
      for band in 0..<bandCount where energy[band] > reach {
        let heard = mic[band] > 4 * noise[band]
        let loudPlayed = lags.contains { history[band][$0] > 300 * noise[band] }
        guard heard || loudPlayed else { continue }
        var error = max(0, mic[band] - noise[band]) - expected[band]
        // Once the band decides, its expected echo rises at most `riseDbPerSecond` (it may fall at once). A real
        // jump in the echo (the phone's volume turned up) is handled by `relearn`.
        if isBandReady(band) { error = min(error, expected[band] * riseLimit) }
        let step = settings.stepSize * error / (energy[band] + reach)
        for tap in lags { filter[band][tap] = max(0, filter[band][tap] + step * history[band][tap]) }
        let miss = abs(20 * log10((mic[band] + 1e-7) / (expected[band] + noise[band] + 1e-7)))
        stats.fitDb[band] = stats.fitDb[band] == 99 ? miss : stats.fitDb[band] + 0.02 * (miss - stats.fitDb[band])
        bandFrames[band] += 1
        learned = true
      }
      // The threshold, in every band, once the path is half learned (so the first, unfitted frames do not
      // inflate it): how far echo-only frames stray above the expectation.
      if stats.learnedFrames >= settings.readyFrames / 2 {
        for band in 0..<bandCount {
          let ratio = excessDb[band] + threshold[band]
          spread[band] += ratio > spread[band] ? settings.quantileStepDb * settings.quantile : -settings.quantileStepDb * (1 - settings.quantile)
          threshold[band] = max(settings.marginDb, spread[band] + settings.headroomDb)
        }
      }
    }
    if learned {
      stats.learnedFrames += 1
      stats.readyBands = (0..<bandCount).filter(isBandReady).count
      stats.isReady = stats.readyBands >= settings.excessBands
    }
    // How close this frame came to deciding: the `excessBands`-th largest excess among the ready bands.
    let deciding = (0..<bandCount).filter(isBandReady).map { excessDb[$0] }.sorted(by: >)
    let margin = deciding.count >= settings.excessBands ? deciding[settings.excessBands - 1] : -.infinity
    if stats.isReady && !isExcess && !fired && !clipped { stats.closestFalseDb = max(stats.closestFalseDb, margin) }
    stats.thresholdDb = threshold
    stats.echoGainDb = filter.map { taps in
      let sum = taps.reduce(0, +)
      return sum > 0 ? 20 * log10(sum) : -.infinity
    }
    if let onFrame {
      func db(_ values: [Float]) -> [Float] { values.map { 20 * log10($0 + 1e-7) } }
      onFrame(Frame(atMs: startMs, micDb: db(mic), expectedDb: db(expected), noiseDb: db(noise), thresholdDb: threshold,
                    isExcess: isExcess, isReady: stats.isReady, delayMs: stats.delayMs))
    }
    recent.append((isExcess, startSample, startMs))
    if recent.count > settings.windowFrames { recent.removeFirst(recent.count - settings.windowFrames) }
    let count = recent.filter(\.excess).count
    if fired {
      if count == 0 { fired = false }
      return nil
    }
    guard isExcess, count >= settings.fireFrames, let first = recent.first(where: \.excess) else { return nil }
    fired = true
    stats.onsets += 1
    stats.lastOnsetExcessDb = margin
    stats.lastDelayMs = endMs - first.atMs
    return Onset(sample: first.sample, atMs: first.atMs, decidedAtMs: endMs)
  }

  /// The echo path changed at once (the phone's volume, its route): the bands learn again from the next frames
  /// and do not decide until they fit again. The delay is kept.
  func relearn() {
    bandFrames = Array(repeating: 0, count: bandCount)
    stats.fitDb = Array(repeating: 99, count: bandCount)
    stats.readyBands = 0
    stats.isReady = false
  }

  private func isBandReady(_ band: Int) -> Bool {
    bandFrames[band] >= settings.readyFrames && stats.fitDb[band] <= settings.readyFitDb
  }

  /// The filter lags in use: around the delay (none until it is found).
  private var pathLags: Range<Int> {
    guard let lag = delayLag else { return 0..<0 }
    return max(0, lag - settings.pathLead)..<min(settings.taps, lag - settings.pathLead + settings.pathTaps)
  }

  /// Finds the echo's delay: the lag at which the microphone's broadband envelope correlates best with the
  /// played audio's, over the last `delayWindow` frames. When it moves, the learned filter moves with it.
  private func trackDelay(mic: [Float], played: [Float], active: Bool) {
    // Rises of the log envelope: a syllable's onset reaches the microphone first by the direct path, so rises
    // line up at the true delay, where whole envelopes smeared by the room's reverberation peak too late.
    func broadband(_ values: [Float]) -> Float { 20 * log10(values.prefix(bandCount - 1).reduce(0, +) + 1e-5) }
    let micLevel = broadband(mic), playedLevel = broadband(played)
    micEnvelope.append(max(0, micLevel - lastMicLevel))
    playedEnvelope.append(max(0, playedLevel - lastPlayedLevel))
    lastMicLevel = micLevel
    lastPlayedLevel = playedLevel
    playedActive.append(active)
    let keep = settings.delayWindow + settings.taps
    if playedEnvelope.count > keep {
      micEnvelope.removeFirst(micEnvelope.count - keep)
      playedEnvelope.removeFirst(playedEnvelope.count - keep)
      playedActive.removeFirst(playedActive.count - keep)
    }
    guard frameIndex % settings.delayEvery == 0, micEnvelope.count > settings.taps else { return }
    let frames = settings.taps..<micEnvelope.count
    let activeFrames = frames.filter { playedActive[$0 - settings.taps / 2] }
    guard activeFrames.count >= settings.delayFrames else { return }
    var correlations = [Float](repeating: 0, count: settings.taps)
    for lag in 0..<settings.taps {
      var sumMic: Float = 0, sumPlayed: Float = 0
      for frame in activeFrames { sumMic += micEnvelope[frame]; sumPlayed += playedEnvelope[frame - lag] }
      let meanMic = sumMic / Float(activeFrames.count), meanPlayed = sumPlayed / Float(activeFrames.count)
      var product: Float = 0, micPower: Float = 0, playedPower: Float = 0
      for frame in activeFrames {
        let a = micEnvelope[frame] - meanMic, b = playedEnvelope[frame - lag] - meanPlayed
        product += a * b
        micPower += a * a
        playedPower += b * b
      }
      correlations[lag] = product / max(1e-12, (micPower * playedPower).squareRoot())
    }
    // A room's echo delay does not wander: each search moves a running score per lag by a fifth, and the delay
    // moves only when another lag's score beats the current one's by `delayHysteresis`. Neighbouring searches
    // share most of their frames, so one odd stretch (a click after silence) cannot move it.
    lagScores = lagScores.isEmpty ? correlations : zip(lagScores, correlations).map { $0 + 0.2 * ($1 - $0) }
    let bestLag = lagScores.indices.max { lagScores[$0] < lagScores[$1] }!
    let best = (lag: bestLag, correlation: lagScores[bestLag])
    stats.delayCorrelation = best.correlation
    guard best.correlation >= settings.delayCorrelation else { return }
    if let old = delayLag, old != best.lag, best.correlation - lagScores[old] < settings.delayHysteresis { return }
    if let old = delayLag, old != best.lag {
      let shift = best.lag - old
      filter = filter.map { taps in (0..<settings.taps).map { index in
        let from = index - shift
        return from >= 0 && from < settings.taps ? taps[from] : 0
      } }
    }
    delayLag = best.lag
    stats.delayMs = Double(best.lag - settings.leadFrames) * 10
  }
}
