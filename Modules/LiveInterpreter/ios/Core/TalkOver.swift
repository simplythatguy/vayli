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
/// The microphone hears the loudspeaker. Per band, the detector learns the echo path from what is played
/// to what the microphone hears (a normalised LMS filter over the last 320 ms of the played audio's band
/// amplitudes, so the delay and the room's reverberation are part of it), and so expects, frame by frame,
/// how loud the echo should be. A frame where the microphone is louder than that expectation plus the
/// room's noise, by more than the band's threshold, in at least two bands, is "excess". The threshold is
/// learned too: the 98th percentile of how far the microphone strays above the expectation on frames
/// that are echo only, plus headroom, never under `marginDb`. Someone is talking over the speaker when
/// 7 of the last 10 frames (100 ms) are excess; the onset is the first excess frame of that run.
///
/// It decides only once the echo path has been learned on 1.5 s of played speech (before that it never
/// fires), and only while the speaker played within the filter's reach. All numbers are in `stats` for the
/// on-device check.
final class TalkOverDetector {
  struct Settings: Equatable {
    /// Lags searched for the echo's delay, in 10 ms frames: −40…+270 ms from the played audio's timestamp.
    var taps = 32
    /// The played audio may reach the microphone this many 10 ms frames before its timestamp says.
    var leadFrames = 4
    /// Filter length around the delay: from 2 frames before it to `pathTaps − 2` after (early reverberation).
    var pathTaps = 14
    /// Frames the delay is estimated over, and how often.
    var delayWindow = 300
    var delayEvery = 25
    /// Correlation the delay needs before it is trusted.
    var delayCorrelation: Float = 0.5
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
    /// Frames of played speech the echo path must have been learned on before any decision.
    var readyFrames = 100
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
  }

  let settings: Settings
  let reference = LoudspeakerReference()
  var onFrame: ((Frame) -> Void)?
  private(set) var stats = Stats()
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
  /// The echo's delay as a filter lag, once found.
  private var delayLag: Int?
  private var frameIndex = 0
  private var fired = false

  init(settings: Settings = .standard) {
    self.settings = settings
    filter = Array(repeating: Array(repeating: 0, count: settings.taps), count: bandCount)
    history = Array(repeating: Array(repeating: 0, count: settings.taps), count: bandCount)
    noise = Array(repeating: settings.noiseFloorMin, count: bandCount)
    threshold = Array(repeating: settings.marginDb, count: bandCount)
    spread = Array(repeating: settings.marginDb - settings.headroomDb, count: bandCount)
    stats.echoGainDb = Array(repeating: -.infinity, count: bandCount)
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
    for band in 0..<bandCount {
      var estimate: Float = 0
      var power: Float = 0
      for tap in lags {
        let value = history[band][tap]
        estimate += filter[band][tap] * value
        power += value * value
      }
      expected[band] = estimate
      energy[band] = power
      let ratio = 20 * log10((mic[band] + 1e-7) / (estimate + noise[band] * 2 + 1e-7))
      excessDb[band] = ratio - threshold[band]
      if excessDb[band] > 0 { excessBands += 1 }
    }
    let isExcess = stats.isReady && !clipped && excessBands >= settings.excessBands
    // Learn the echo path and the threshold on frames that are echo only, once the delay is known.
    let strong: Float = 1e-6 * Float(lags.count)
    var learned = false
    for band in 0..<bandCount where energy[band] > strong && delayLag != nil {
      if isExcess || fired || clipped { continue }
      var error = max(0, mic[band] - noise[band]) - expected[band]
      if stats.isReady { error = min(error, expected[band]) }
      let step = settings.stepSize * error / (energy[band] + strong)
      for tap in lags { filter[band][tap] = max(0, filter[band][tap] + step * history[band][tap]) }
      // The threshold follows the echo-only frames' spread once the path is half learned, so it is
      // learned when deciding begins (and not inflated by the first, unfitted frames).
      if stats.learnedFrames >= settings.readyFrames / 2 {
        let ratio = excessDb[band] + threshold[band]
        spread[band] += ratio > spread[band] ? settings.quantileStepDb * settings.quantile : -settings.quantileStepDb * (1 - settings.quantile)
        threshold[band] = max(settings.marginDb, spread[band] + settings.headroomDb)
      }
      learned = true
    }
    if learned {
      stats.learnedFrames += 1
      if !stats.isReady && stats.learnedFrames >= settings.readyFrames { stats.isReady = true }
    }
    if stats.isReady && !isExcess && !fired && !clipped {
      let closest = excessDb.max() ?? -.infinity
      // Two bands decide; the second largest is how close this frame came.
      let sorted = excessDb.sorted(by: >)
      stats.closestFalseDb = max(stats.closestFalseDb, sorted.count > 1 ? sorted[1] : closest)
    }
    stats.thresholdDb = threshold
    stats.echoGainDb = filter.map { taps in
      let sum = taps.reduce(0, +)
      return sum > 0 ? 20 * log10(sum) : -.infinity
    }
    if let onFrame {
      func db(_ values: [Float]) -> [Float] { values.map { 20 * log10($0 + 1e-7) } }
      onFrame(Frame(atMs: startMs, micDb: db(mic), expectedDb: db(expected), noiseDb: db(noise), thresholdDb: threshold,
                    isExcess: isExcess, isReady: stats.isReady))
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
    let sorted = excessDb.sorted(by: >)
    stats.lastOnsetExcessDb = sorted[settings.excessBands - 1]
    stats.lastDelayMs = endMs - first.atMs
    return Onset(sample: first.sample, atMs: first.atMs, decidedAtMs: endMs)
  }

  /// The filter lags in use: around the delay (none until it is found).
  private var pathLags: Range<Int> {
    guard let lag = delayLag else { return 0..<0 }
    return max(0, lag - 2)..<min(settings.taps, lag - 2 + settings.pathTaps)
  }

  /// Finds the echo's delay: the lag at which the microphone's broadband envelope correlates best with the
  /// played audio's, over the last `delayWindow` frames. When it moves, the learned filter moves with it.
  private func trackDelay(mic: [Float], played: [Float], active: Bool) {
    func broadband(_ values: [Float]) -> Float { values.prefix(bandCount - 1).reduce(0, +) }
    micEnvelope.append(broadband(mic))
    playedEnvelope.append(broadband(played))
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
    guard activeFrames.count >= settings.delayWindow / 3 else { return }
    var best: (lag: Int, correlation: Float) = (0, -1)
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
      let correlation = product / max(1e-12, (micPower * playedPower).squareRoot())
      if correlation > best.correlation { best = (lag, correlation) }
    }
    stats.delayCorrelation = best.correlation
    guard best.correlation >= settings.delayCorrelation else { return }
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
