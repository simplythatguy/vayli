// Talk-over on the echo harness, offline (docs/live-engine.md §4, "Talk-over"): the engine's own
// CaptureGate, TalkOverDetector and EchoGate, fed what the phone's loudspeaker plays (Gemini's recorded
// Chinese voice, tools/live-probe/results/*raw-zh-Hans.wav) and what the microphone hears (that voice
// through an echo path, plus a roommate's reply from the ASCEND corpus when present).
//
//   sh Modules/LiveInterpreter/tests/swift/talkover/run.sh            false onsets and replies
//   ... run.sh false [levels]    pure playback only (false onsets), every recording, every level and path
//   ... run.sh replies [levels]  turns and reactions starting 0.5, 1, 2 and 3 s before the phone stops, under the rule
//                                before R7 (stop at the onset) and now (speak through a reaction, echo subtracted)
//   ... run.sh erle [levels]     echo removed by the subtraction on pure playback
//   ... run.sh cold [levels]     replies in the first 4 s, from nothing and from a stored path (right and wrong)
//   ... run.sh resume            where a voice stopped for a talker resumes, on the recorded Chinese voice
//   ... run.sh units             the cases tests/kotlin/TalkOverCheck.kt also checks (resume point, a kept path)
//   ... run.sh captions          the echo caption rule on real text
// Levels are comma-separated dB (default -12,-6,0,6,12); `over=<dB>` overrides `subtractDb` (measurement only).
//
// Echo paths: `harness` is the engine's debug echo simulator (gain, 30 ms late, nothing else). `room` is a
// model of a phone on a table: the speaker's band (high-pass 300 Hz, low-pass 6 kHz), a soft clip, a
// sparse reverberation tail (RT60 350 ms), 12 ms late, and the reference stamped 25 ms early (an output
// latency the engine misjudged), with room noise at −62 dBFS. Neither is a real iPhone: see the on-device check.
import Foundation

let root = URL(fileURLWithPath: CommandLine.arguments[1])
let mode = CommandLine.arguments.count > 2 ? CommandLine.arguments[2] : "all"
let results = root.appendingPathComponent("tools/live-probe/results")
let ascend = root.appendingPathComponent("tools/speaker-probe/data/ascend")

// MARK: Audio

func load(_ url: URL) -> (samples: [Int16], rate: Int)? {
  guard let data = try? Data(contentsOf: url), let audio = try? WavDecoder.decode(data) else { return nil }
  return (audio.samples, audio.sampleRate)
}

func to16k(_ samples: [Int16], rate: Int) -> [Int16] {
  if rate == 16000 { return samples }
  return StreamResampler(inputRate: Double(rate), outputRate: 16000).process(samples.map { Float($0) / 32768 })
}

func frames(_ samples: [Int16]) -> [Bool] {
  stride(from: 0, to: samples.count - 159, by: 160).map { AudioLevel.level(samples[$0..<($0 + 160)]) >= AudioLevel.voiceThreshold }
}

func activeDb(_ samples: [Int16]) -> Double {
  var sum = 0.0
  var count = 0
  for start in stride(from: 0, to: samples.count - 159, by: 160) where AudioLevel.level(samples[start..<(start + 160)]) >= AudioLevel.voiceThreshold {
    for sample in samples[start..<(start + 160)] { sum += Double(sample) * Double(sample) }
    count += 160
  }
  return count == 0 ? -120 : 10 * log10(sum / Double(count) / 32768 / 32768)
}

func scaled(_ samples: [Int16], db: Double) -> [Int16] {
  let gain = pow(10, db / 20)
  return samples.map { Int16(max(-32768, min(32767, (Double($0) * gain).rounded()))) }
}

struct Rng {
  var state: UInt64
  mutating func next() -> Double {
    state = state &* 6364136223846793005 &+ 1442695040888963407
    return Double(state >> 11) / Double(1 << 53)
  }
}

/// Pink-ish noise, deterministic.
func noise(count: Int, dbfs: Double, seed: UInt64) -> [Float] {
  var rng = Rng(state: seed)
  var b0 = 0.0, b1 = 0.0, b2 = 0.0
  var raw = [Double](repeating: 0, count: count)
  for index in 0..<count {
    let white = rng.next() * 2 - 1
    b0 = 0.99765 * b0 + white * 0.0990460
    b1 = 0.96300 * b1 + white * 0.2965164
    b2 = 0.57000 * b2 + white * 1.0526913
    raw[index] = b0 + b1 + b2 + white * 0.1848
  }
  let rms = (raw.reduce(0) { $0 + $1 * $1 } / Double(max(1, count))).squareRoot()
  let target = pow(10, dbfs / 20)
  return raw.map { Float($0 / max(rms, 1e-9) * target) }
}

// MARK: Echo paths

enum Path: String, CaseIterable { case harness, room }

/// Turns what the speaker played (a LoudspeakerReference on the emission clock) into the echo the
/// microphone hears during one chunk.
final class EchoPath {
  let path: Path
  let gain: Float
  private let impulse: [(offset: Int, gain: Float)]
  private let roomNoise: [Float]
  private var noiseIndex = 0

  init(path: Path, gainDb: Double, seed: UInt64) {
    self.path = path
    gain = Float(pow(10, gainDb / 20))
    var rng = Rng(state: seed &+ 99)
    var taps: [(Int, Float)] = [(0, 1)]
    // RT60 350 ms: amplitude falls 60 dB over 5,600 samples; 160 reflections, direct path 3 dB above the tail.
    for _ in 0..<160 {
      let offset = 40 + Int(rng.next() * 5600)
      let decay = Float(pow(10, -3 * Double(offset) / 5600))
      taps.append((offset, decay * Float(rng.next() * 2 - 1) * 0.12))
    }
    impulse = taps
    roomNoise = path == .room ? noise(count: 16000 * 20, dbfs: -62, seed: seed) : []
  }

  var delayMs: Double { path == .harness ? 30 : 12 }
  var span: Int { path == .harness ? 0 : 5640 }

  func echo(played: LoudspeakerReference, endMs: Double, count: Int) -> [Float] {
    let source = played.window(endMs: endMs - delayMs, count: count + span)
    var out = [Float](repeating: 0, count: count)
    if path == .harness {
      for index in 0..<count { out[index] = source[index] * gain }
      return out
    }
    // Band of a phone speaker and a soft clip, on the whole window so the filters see the history
    // (recomputed per chunk: the filters start from rest on a window longer than their memory).
    var band = [Float](repeating: 0, count: source.count)
    var first = BandPass(low: 300, high: 6000, sampleRate: 16000)
    var second = BandPass(low: 300, high: 6000, sampleRate: 16000)
    for index in source.indices {
      let filtered = second.process(first.process(Double(source[index]) * 1.6))
      band[index] = Float(tanh(filtered * 2.5) / 2.5)
    }
    for index in 0..<count {
      var value: Float = 0
      let at = index + span
      for tap in impulse where at - tap.offset >= 0 { value += band[at - tap.offset] * tap.gain }
      out[index] = value * gain + roomNoise[noiseIndex % roomNoise.count]
      noiseIndex += 1
    }
    return out
  }
}

// MARK: One run through the engine's gate

/// How the gate is run: `off` the gate before R6 (no detection), `stop` the rule before R7 (the loudspeaker stops at
/// the onset; the EN session hears the raw microphone), `now` the engine's rule (the phone speaks through a stretch
/// shorter than `CaptureGate.reactionMaxMs`; the EN session hears the microphone with the echo subtracted).
enum Rule: String { case off, stop, now }

struct Outcome {
  /// Per chunk: start sample, and whether the EN session heard it (not silenced).
  var heard: [(start: Int64, real: Bool)] = []
  var onsets: [TalkOverDetector.Onset] = []
  var events: [(event: CaptureGate.Event, atMs: Double)] = []
  /// When the loudspeaker was stopped for a reply (nil: it spoke through).
  var stoppedAtMs: Double?
  var stats = TalkOverDetector.Stats()
  var readyAtMs: Double?
  var path: [[Float]] = []
  var lags: Range<Int> = 0..<0
  /// What the EN session heard, split into the phone's echo and the reply (the same per-bin gains applied to each).
  var echoHeard: [Float] = []
  var replyHeard: [Float] = []
  /// What the detector had learned at the end (nil until it decides).
  var snapshot: TalkOverDetector.Snapshot?
}

/// Plays `played` (16 kHz) from 0 ms through the loudspeaker; the microphone hears it through `echo`
/// and `reply` from `replyAtMs`. With a detecting rule, the engine's talk-over detection runs and stops the
/// speaker when the gate says so, as LiveEngine does (20 ms later, the player's reaction).
var trace: ((TalkOverDetector.Frame) -> Void)?

func run(played: [Int16], reply: [Int16]?, replyAtMs: Double, echo: EchoPath, rule: Rule, settings: TalkOverDetector.Settings = harnessSettings, tailMs: Double = 1500, restore: TalkOverDetector.Snapshot? = nil) -> Outcome {
  let speaker = LoudspeakerReference()
  let detector = rule == .off ? nil : TalkOverDetector(settings: settings)
  if let restore { detector?.restore(restore) }
  // The gains of each frame, by its first sample (capture time × 16 here).
  var gains: [Int64: [Float]] = [:]
  detector?.onFrame = { frame in
    trace?(frame)
    if let frameGains = frame.gains { gains[Int64((frame.atMs * 16).rounded())] = frameGains }
  }
  let gap = ProcessInfo.processInfo.environment["GAP"].flatMap { Double($0) } ?? CaptureGate.gapMs
  let gate = CaptureGate(detector: detector, reactionMaxMs: rule == .stop ? 0 : CaptureGate.reactionMaxMs, gapMs: gap)
  var echoGate = EchoGate()
  let referenceLeadMs = echo.path == .room ? 25.0 : 0
  // The voice's 250 ms chunks, as scheduled: echo windows from their voiced spans.
  let piece = 4000
  for start in stride(from: 0, to: played.count, by: piece) {
    let chunk = Array(played[start..<min(played.count, start + piece)])
    let startMs = Double(start) / 16
    speaker.add(chunk, startMs: startMs)
    detector?.reference.add(chunk, startMs: startMs - referenceLeadMs)
    if let voiced = AudioLevel.voicedSpan(chunk, sampleRate: 16000) {
      echoGate.addPlayback(startMs: startMs + Double(voiced.lowerBound) / 16, endMs: startMs + Double(voiced.upperBound) / 16)
    }
  }
  let replyStart = Int((replyAtMs * 16).rounded())
  let totalMs = max(Double(played.count) / 16, reply.map { replyAtMs + Double($0.count) / 16 } ?? 0) + tailMs
  let totalSamples = Int(totalMs * 16) + 640
  var outcome = Outcome()
  var echoMic = [Float](repeating: 0, count: totalSamples)
  var replyMic = [Float](repeating: 0, count: totalSamples)
  var decidedChunks: [CaptureGate.Chunk] = []
  let chunkSize = 640
  var sample: Int64 = 0
  while Double(sample) / 16 < totalMs {
    let fromMs = Double(sample) / 16
    let toMs = fromMs + Double(chunkSize) / 16
    let echoPart = echo.echo(played: speaker, endMs: toMs, count: chunkSize)
    var mic = echoPart
    for index in 0..<chunkSize { echoMic[Int(sample) + index] = echoPart[index] }
    if let reply {
      for index in 0..<chunkSize {
        let at = Int(sample) + index - replyStart
        if at >= 0 && at < reply.count {
          mic[index] += Float(reply[at]) / 32768
          replyMic[Int(sample) + index] = Float(reply[at]) / 32768
        }
      }
    }
    let pcm = mic.map { Int16(max(-32768, min(32767, ($0 * 32768).rounded()))) }
    let audible = echoGate.overlapsPlayback(fromMs: fromMs, toMs: toMs) ? ["zh-Hans"] : []
    let step = gate.push(CaptureGate.Chunk(samples: pcm, start: sample, fromMs: fromMs, toMs: toMs, audible: audible, ownPlayback: false))
    decidedChunks += step.decided
    for event in step.events {
      outcome.events.append((event, toMs))
      switch event {
      case .started(let onset): outcome.onsets.append(onset)
      case .reply(let onset):
        guard outcome.stoppedAtMs == nil else { break }
        let stopMs = (rule == .stop ? onset.decidedAtMs : toMs) + 20
        outcome.stoppedAtMs = stopMs
        speaker.cut(afterMs: stopMs)
        detector?.reference.cut(afterMs: stopMs - referenceLeadMs)
        echoGate.close(atMs: stopMs)
      case .reaction: break
      }
    }
    if outcome.readyAtMs == nil, detector?.stats.isReady == true { outcome.readyAtMs = toMs }
    sample += Int64(chunkSize)
  }
  decidedChunks += gate.flush()
  // The echo and the reply through the same gains (frames every 160 samples from 0, as the detector frames them).
  func through(_ signal: [Float]) -> [Float] {
    var add = OverlapAdd(keep: .max / 2)
    var start = 0
    while start + BandAnalysis.size <= signal.count {
      let frame = Array(signal[start..<(start + BandAnalysis.size)])
      let frameGains = gains[Int64(start)]
      add.add(frame, spectrum: BandAnalysis.spectrum(frame), gains: frameGains, at: Int64(start))
      start += BandAnalysis.hop
    }
    return add.samples(from: 0, count: start) ?? []
  }
  let echoClean = rule == .now ? through(echoMic) : echoMic
  let replyClean = rule == .now ? through(replyMic) : replyMic
  outcome.echoHeard = [Float](repeating: 0, count: totalSamples)
  outcome.replyHeard = [Float](repeating: 0, count: totalSamples)
  for chunk in decidedChunks {
    let real = !chunk.isSilenced(for: "en")
    outcome.heard.append((chunk.start, real))
    guard real else { continue }
    let cleaned = chunk.decision == .talk && !chunk.audible.isEmpty
    for index in 0..<chunk.samples.count {
      let at = Int(chunk.start) + index
      guard at < totalSamples else { break }
      outcome.echoHeard[at] = cleaned && at < echoClean.count ? echoClean[at] : echoMic[at]
      outcome.replyHeard[at] = cleaned && at < replyClean.count ? replyClean[at] : replyMic[at]
    }
  }
  outcome.stats = detector?.stats ?? TalkOverDetector.Stats()
  outcome.snapshot = detector?.snapshot
  outcome.path = detector?.learnedPath ?? []
  outcome.lags = detector?.learnedLags ?? 0..<0
  return outcome
}

// MARK: Recordings

struct Recording { let name: String; let samples: [Int16] }

func recordings() -> [Recording] {
  let names = ((try? FileManager.default.contentsOfDirectory(atPath: results.path)) ?? []).filter { $0.hasSuffix("raw-zh-Hans.wav") }.sorted()
  let nested = ["sim-before", "sim-after", "sim-after400", "sim-final", "sim-final2", "sim-regression"].map { "\($0)/raw-zh-Hans.wav" }
  return (names + nested).compactMap { name in
    guard let audio = load(results.appendingPathComponent(name)) else { return nil }
    let samples = to16k(audio.samples, rate: audio.rate)
    return Recording(name: name, samples: scaled(samples, db: -16 - activeDb(samples)))
  }
}

struct Reply { let id: String; let text: String; let samples: [Int16] }

func replies(limit: Int, short: Bool) -> [Reply] {
  guard let data = try? Data(contentsOf: ascend.appendingPathComponent("index.json")),
        let index = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return [] }
  var picked: [Reply] = []
  var rng = Rng(state: short ? 11 : 7)
  let pool = index.filter {
    guard ($0["language"] as? String) == "zh", let duration = $0["durationS"] as? Double else { return false }
    return short ? duration < 0.8 : duration >= 1.0 && duration <= 6
  }.sorted { ($0["id"] as! String) < ($1["id"] as! String) }
  var order = Array(pool.indices)
  for index in stride(from: order.count - 1, to: 0, by: -1) { order.swapAt(index, Int(rng.next() * Double(index + 1))) }
  for index in order where picked.count < limit {
    let entry = pool[index]
    let id = entry["id"] as! String
    guard let audio = load(ascend.appendingPathComponent("wav/\(id).wav")) else { continue }
    let samples = to16k(audio.samples, rate: audio.rate)
    let level = activeDb(samples)
    guard level > -60, frames(samples).filter({ $0 }).count >= 15 else { continue }
    picked.append(Reply(id: id, text: entry["text"] as? String ?? "", samples: scaled(samples, db: -16 - level)))
  }
  return picked
}

/// Where the phone stops speaking: ends of voiced stretches followed by at least 1.2 s without speech,
/// with at least 6 s before them in the recording. Returns sample offsets of the ends.
func sentenceEnds(_ samples: [Int16]) -> [Int] {
  let voiced = frames(samples)
  var ends: [Int] = []
  var index = 600
  while index < voiced.count - 120 {
    if voiced[index - 1] && !voiced[index] && !voiced[index..<(index + 120)].contains(true) {
      ends.append(index * 160)
      index += 600
    } else {
      index += 1
    }
  }
  return ends
}

// MARK: Measurements

/// Detector settings from `name=value` arguments (measurement only): over (`subtractDb`), floor (`floorDb`),
/// validate (`validateFrames`).
let harnessSettings: TalkOverDetector.Settings = {
  var settings = TalkOverDetector.Settings.standard
  for argument in CommandLine.arguments.dropFirst(4) {
    let parts = argument.split(separator: "=")
    guard parts.count == 2, let value = Double(parts[1]) else { continue }
    switch parts[0] {
    case "over": settings.subtractDb = Float(value)
    case "floor": settings.floorDb = Float(value)
    case "validate": settings.validateFrames = Int(value)
    default: break
    }
  }
  return settings
}()

let levels: [Double] = CommandLine.arguments.count > 3 ? CommandLine.arguments[3].split(separator: ",").compactMap { Double($0) } : [-12, -6, 0, 6, 12]
let explainMisses = CommandLine.arguments.contains("--misses")
let named: Set<Double> = [-12, -6, 0]

func falseOnsets() {
  print("## Pure playback: onsets (each one would let the EN session hear the phone)")
  let all = recordings()
  let seconds = all.reduce(0) { $0 + Double($1.samples.count) / 16000 }
  print("recordings: \(all.count), \(Int(seconds)) s of Gemini's Chinese voice")
  for path in Path.allCases {
    for level in levels {
      var onsets = 0
      var worst: Float = -.infinity
      var worstName = ""
      var readyMs: [Double] = []
      var neverReady = 0
      for (index, recording) in all.enumerated() {
        let echo = EchoPath(path: path, gainDb: level, seed: UInt64(index + 1))
        let outcome = run(played: recording.samples, reply: nil, replyAtMs: 0, echo: echo, rule: .now, tailMs: 500)
        onsets += outcome.onsets.count

        if outcome.stats.closestFalseDb > worst { worst = outcome.stats.closestFalseDb; worstName = recording.name }
        let firstSpeechMs = Double(frames(recording.samples).firstIndex(of: true) ?? 0) * 10
        if let ready = outcome.readyAtMs { readyMs.append(ready - firstSpeechMs) } else { neverReady += 1 }
        if !outcome.onsets.isEmpty { print("  onset in \(recording.name) at \(outcome.onsets.map { Int($0.atMs) }) ms") }
      }
      readyMs.sort()
      let median = readyMs.isEmpty ? 0 : readyMs[readyMs.count / 2]
      print("\(path.rawValue) echo \(Int(level)) dB\(named.contains(level) ? "" : " (stress)"): onsets \(onsets); closest echo-only frame \(String(format: "%.1f", worst)) dB from deciding (\(worstName)); ready \(Int(median)) ms (median) after the phone first spoke, never in \(neverReady)")
    }
  }
}

func percentile(_ values: [Double], _ p: Double) -> Double {
  guard !values.isEmpty else { return .nan }
  let sorted = values.sorted()
  return sorted[min(sorted.count - 1, Int(Double(sorted.count - 1) * p))]
}

/// dBFS of each 10 ms frame of `signal` from `start`.
func frameDb(_ signal: [Float], start: Int, count: Int) -> [Double] {
  (0..<count).map { frame in
    var sum = 0.0
    for index in 0..<160 {
      let at = start + frame * 160 + index
      if at >= 0 && at < signal.count { sum += Double(signal[at]) * Double(signal[at]) }
    }
    return 10 * log10(sum / 160 + 1e-12)
  }
}

/// The voice detector's speech level (`VoiceActivity`: level 0.3 = −42 dBFS).
let voiceDb = 0.3 * 60 - 60

struct Tally {
  var cases = 0, cold = 0
  var started = 0, stopped = 0, stopDelays: [Double] = []
  var losses: [Double] = []
  var replyFrames = 0, replyHeard = 0
  /// Frames of the phone's echo the EN session heard at speech level, ms, per case; and the echo's level against the
  /// reply's over the frames where both were heard.
  var echoMs: [Double] = []
  var echoOverReply: [Double] = []
  var stretchMs: [Double] = []
  /// Replies whose voice goes on past the bound plus the detection delay while the phone still plays (they need the
  /// phone stopped), and how many of them stopped it.
  var long = 0, longStopped = 0
}

/// One case under a rule: what the EN session heard of the reply (a voiced frame counts as heard when it reaches the
/// session within 6 dB of its level) and of the phone's echo.
func score(_ outcome: Outcome, reply: [Int16], replyAtMs: Double, playbackEndMs: Double, warm: Bool, into tally: inout Tally) {
  let voiced = frames(reply)
  guard let first = voiced.firstIndex(of: true), let last = voiced.lastIndex(of: true) else { return }
  let replyStart = Int(replyAtMs * 16)
  let replyOnsetMs = replyAtMs + Double(first) * 10
  tally.cases += 1
  if !warm { tally.cold += 1; return }
  let original = frameDb(reply.map { Float($0) / 32768 }, start: 0, count: voiced.count)
  let heard = frameDb(outcome.replyHeard, start: replyStart, count: voiced.count)
  let echo = frameDb(outcome.echoHeard, start: replyStart, count: voiced.count)
  let kept = voiced.indices.map { voiced[$0] && heard[$0] >= original[$0] - 6 }
  if outcome.events.contains(where: { if case .started(let onset) = $0.event { return onset.atMs >= replyOnsetMs - 300 } else { return false } }) { tally.started += 1 }
  let stoppedForIt = outcome.stoppedAtMs.map { $0 >= replyOnsetMs } ?? false
  if let stop = outcome.stoppedAtMs, stoppedForIt { tally.stopped += 1; tally.stopDelays.append(stop - replyOnsetMs) }
  let needEnd = replyOnsetMs + CaptureGate.reactionMaxMs + 500
  if replyAtMs + Double(last) * 10 > needEnd && playbackEndMs > needEnd {
    tally.long += 1
    if stoppedForIt { tally.longStopped += 1 }
    if !stoppedForIt && ProcessInfo.processInfo.environment["MISSES"] != nil {
      // 10 ms frames from the reply's first voiced frame: reply voiced (r), heard by EN at speech level (h), echo heard (e).
      let heardAll = frameDb(outcome.replyHeard, start: replyStart, count: voiced.count)
      let mixed = frameDb(zip(outcome.replyHeard, outcome.echoHeard).map { $0 + $1 }, start: replyStart, count: voiced.count)
      var line = ""
      for index in first...last { line += voiced[index] ? (mixed[index] >= voiceDb ? "R" : "r") : (mixed[index] >= voiceDb ? "e" : (heardAll[index] > -90 ? "." : "_")) }
      let described = outcome.events.map { event -> String in
        switch event.event {
        case .started(let onset): return "started \(Int(onset.atMs - replyOnsetMs))"
        case .reply(let onset): return "reply \(Int(onset.atMs - replyOnsetMs)) decided \(Int(event.atMs - replyOnsetMs))"
        case .reaction(let onset, let length): return "reaction \(Int(onset.atMs - replyOnsetMs))+\(Int(length))"
        }
      }
      print("  miss: \(described) playback ends +\(Int(playbackEndMs - replyOnsetMs))")
      print("    \(line)")
    }
  }
  for case (.reaction(_, let length), _) in outcome.events { tally.stretchMs.append(length) }
  let firstKept = kept.firstIndex(of: true)
  tally.losses.append(firstKept.map { Double($0 - first) * 10 } ?? Double(voiced.count - first) * 10)
  tally.replyFrames += voiced.filter { $0 }.count
  tally.replyHeard += kept.filter { $0 }.count
  let allEcho = frameDb(outcome.echoHeard, start: 0, count: outcome.echoHeard.count / 160)
  tally.echoMs.append(Double(allEcho.filter { $0 >= voiceDb }.count) * 10)
  for index in voiced.indices where voiced[index] && heard[index] > -90 && echo[index] > -90 { tally.echoOverReply.append(echo[index] - heard[index]) }
}

func replyRuns() {
  let all = recordings()
  let only = ProcessInfo.processInfo.environment["ONLY"]
  let turns = only == "reactions" ? [] : replies(limit: 40, short: false)
  let reactions = only == "turns" ? [] : replies(limit: 20, short: true)
  guard !turns.isEmpty || !reactions.isEmpty else {
    print("ASCEND audio not found under tools/speaker-probe/data/ascend: run tools/speaker-probe/fetch-ascend.ts first")
    return
  }
  // Playback: up to 40 s of the recording before a sentence end (the conversation so far: the detector lives
  // for the whole run), from different recordings; the reply comes in over the last sentence.
  var spans: [(name: String, samples: [Int16])] = []
  for recording in all {
    for end in sentenceEnds(recording.samples).filter({ $0 >= 128_000 }).prefix(2) {
      spans.append((recording.name, Array(recording.samples[max(0, end - 640_000)..<end])))
    }
  }
  print("## Replies over the phone's voice: \(turns.count) turns (1–6 s) and \(reactions.count) reactions (< 0.8 s) from ASCEND, \(spans.count) playback endings")
  print("rules: stop = the loudspeaker stops at the onset, the EN session hears the raw microphone (R6); now = it speaks through a stretch under \(Int(CaptureGate.reactionMaxMs)) ms, the EN session hears the echo subtracted (R7)")
  for (label, set) in [("turns", turns), ("reactions", reactions)] {
    for path in Path.allCases {
      for level in levels {
        for before in [500.0, 1000, 2000, 3000] {
          var tallies: [Rule: Tally] = [.stop: Tally(), .now: Tally()]
          for (index, reply) in set.enumerated() {
            let span = spans[(index * 7 + Int(before) / 500) % spans.count]
            let endMs = Double(span.samples.count) / 16
            // The reply's first voiced frame lands `before` ms before the phone stops.
            let lead = Double(frames(reply.samples).firstIndex(of: true) ?? 0) * 10
            let atMs = endMs - before - lead
            for rule in [Rule.stop, .now] {
              let echo = EchoPath(path: path, gainDb: level, seed: UInt64(index + 3))
              let outcome = run(played: span.samples, reply: reply.samples, replyAtMs: atMs, echo: echo, rule: rule)
              let warm = outcome.readyAtMs.map { $0 <= atMs + lead } ?? false
              score(outcome, reply: reply.samples, replyAtMs: atMs, playbackEndMs: endMs, warm: warm, into: &tallies[rule]!)
            }
          }
          func f(_ value: Double) -> String { value.isNaN ? "-" : String(Int(value.rounded())) }
          func line(_ t: Tally) -> String {
            let warm = t.cases - t.cold
            return "heard \(t.started)/\(warm), phone stopped \(t.stopped)/\(warm) (after p50 \(f(percentile(t.stopDelays, 0.5))) ms; replies going on past \(Int(CaptureGate.reactionMaxMs) + 500) ms while it plays: \(t.longStopped)/\(t.long) stopped it); "
              + "first-word loss p50/p90 \(f(percentile(t.losses, 0.5)))/\(f(percentile(t.losses, 0.9))) ms; reply frames heard \(t.replyHeard * 100 / max(1, t.replyFrames))%; "
              + "echo at speech level heard p50/max \(f(percentile(t.echoMs, 0.5)))/\(f(percentile(t.echoMs, 1))) ms, echo vs reply p50 \(f(percentile(t.echoOverReply, 0.5))) dB"
              + (t.stretchMs.isEmpty ? "" : "; stretches ended p50/max \(f(percentile(t.stretchMs, 0.5)))/\(f(percentile(t.stretchMs, 1))) ms")
          }
          print("\(label) \(path.rawValue) \(Int(level)) dB\(named.contains(level) ? "" : " (stress)"), \(Int(before)) ms before the phone stops, \(tallies[.now]!.cases - tallies[.now]!.cold) warm:")
          print("  stop: \(line(tallies[.stop]!))")
          print("  now:  \(line(tallies[.now]!))")
        }
      }
    }
  }
}

/// `diag <recording> <path> <level>`: frames around each onset on pure playback.
func diagnose() {
  let arguments = CommandLine.arguments
  let name = arguments[3]
  guard let recording = recordings().first(where: { $0.name.contains(name) }), let path = Path(rawValue: arguments[4]), let level = Double(arguments[5]) else { return }
  var frames: [TalkOverDetector.Frame] = []
  trace = { frames.append($0) }
  let index = recordings().firstIndex { $0.name == recording.name }!
  let outcome = run(played: recording.samples, reply: nil, replyAtMs: 0, echo: EchoPath(path: path, gainDb: level, seed: UInt64(index + 1)), rule: .now, tailMs: 500)
  let voiced = frames.first { $0.micDb.max()! > -60 }
  print("first frame with sound \(voiced.map { Int($0.atMs) } ?? -1) ms, ready at \(Int(frames.first { $0.isReady }?.atMs ?? -1)) ms, stats \(outcome.stats)")
  func row(_ v: [Float]) -> String { v.map { String(format: "%6.1f", $0) }.joined() }
  print("lags \(outcome.lags) (delay = (lag − 4) × 10 ms)")
  var lastDelay: Double? = nil
  for frame in frames where frame.delayMs != lastDelay { print("  delay \(frame.delayMs.map { String(Int($0)) } ?? "-") from \(Int(frame.atMs))"); lastDelay = frame.delayMs }
  for (band, taps) in outcome.path.enumerated() { print("band \(band): " + outcome.lags.map { String(format: "%5.3f", taps[$0]) }.joined(separator: " ")) }
  let from = arguments.count > 6 ? Double(arguments[6]) : nil
  for onset in outcome.onsets {
    print("onset \(Int(onset.atMs)) decided \(Int(onset.decidedAtMs))")
    for frame in frames where frame.atMs >= (from ?? onset.atMs - 200) && frame.atMs <= onset.decidedAtMs + 20 {
      print("\(Int(frame.atMs)) \(frame.isExcess ? "X" : ".") mic\(row(frame.micDb)) | exp\(row(frame.expectedDb)) | noise\(row(frame.noiseDb)) | thr\(row(frame.thresholdDb))")
    }
  }
}

/// `captions`: the caption rule (EchoText) on real text. For each recorded probe run, the phone's Chinese output
/// pieces as received, its echo heard back 2 s later as captions (which must be caught), and at a cut point an
/// ASCEND reply split into caption pieces of four characters a second (which must be kept).
func captionRule(reuse: Bool, lagMs: Double) {
  guard let data = try? Data(contentsOf: ascend.appendingPathComponent("index.json")),
        let index = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return print("ASCEND index missing") }
  let texts = index.filter { ($0["language"] as? String) == "zh" }.compactMap { $0["text"] as? String }.filter { $0.count >= 1 }
  let runs = ((try? FileManager.default.contentsOfDirectory(atPath: results.path)) ?? []).filter { $0.hasSuffix("chunk40.json") || $0.hasSuffix("-cut.json") || $0.hasSuffix("-pause.json") || $0.hasSuffix("-idle.json") || $0.hasSuffix("-drain.json") }.sorted()
  var echoPieces = 0, echoCaught = 0, replyChars = 0, replyDropped = 0, replies = 0, repliesTouched = 0
  var examples: [String] = []
  var missed: [String] = []
  var replyIndex = 0
  for name in runs {
    guard let raw = try? Data(contentsOf: results.appendingPathComponent(name)),
          let json = try? JSONSerialization.jsonObject(with: raw) as? [String: Any],
          let sessions = json["events"] as? [[String: Any]],
          let zh = sessions.first(where: { ($0["target"] as? String) == "zh-Hans" })?["events"] as? [[String: Any]] else { continue }
    let pieces: [(Double, String)] = zh.compactMap { event in
      guard (event["type"] as? String) == "transcript", (event["kind"] as? String) == "output",
            let t = event["t"] as? Double, let text = event["text"] as? String,
            text.unicodeScalars.contains(where: { $0.value >= 0x4E00 && $0.value <= 0x9FFF }) else { return nil }
      return (t, text)
    }
    guard pieces.count >= 6 else { continue }
    // Cut points: every sixth piece; the reply comes 0.5 s after it, one piece a second.
    for cut in stride(from: 5, to: pieces.count, by: 6) {
      var echo = EchoText()
      var events: [(Double, Int, String)] = [] // 0 played, 1 echo, 2 reply
      for piece in pieces[0...cut] {
        events.append((piece.0, 0, piece.1))
        events.append((piece.0 + lagMs, 1, piece.1))
      }
      // Every third reply reuses the phone's last words (an answer echoing its question): "对，" + the first
      // three characters of the last piece, its last three, or its first character alone.
      let last = Array(pieces[cut].1.filter { $0.unicodeScalars.allSatisfy { $0.value >= 0x4E00 && $0.value <= 0x9FFF } })
      let reply: String
      switch (reuse ? replyIndex % 3 : 3, last.count >= 3) {
      case (0, true): reply = "对，" + String(last.prefix(3))
      case (1, true): reply = String(last.suffix(3))
      case (2, _) where !last.isEmpty: reply = String(last[0])
      default: reply = texts[replyIndex % texts.count]
      }
      replyIndex += 1
      let characters = Array(reply.filter { !$0.isWhitespace })
      let cutMs = pieces[cut].0
      // A reply's caption arrives 2 s after the roommate starts, who starts after hearing the phone (0.5–1.5 s).
      let replyLagMs = 2500.0 + Double(replyIndex % 3) * 500
      for (offset, start) in stride(from: 0, to: characters.count, by: 4).enumerated() {
        events.append((cutMs + replyLagMs + Double(offset) * 1000, 2, String(characters[start..<min(characters.count, start + 4)])))
      }
      events.sort { $0.0 < $1.0 || ($0.0 == $1.0 && $0.1 < $1.1) }
      var dropped = 0
      for (atMs, kind, text) in events {
        switch kind {
        case 0: echo.played(text, atMs: atMs)
        case 1:
          echoPieces += 1
          if echo.isEcho(text, atMs: atMs) { echoCaught += 1 } else if missed.count < 15 { missed.append(text) }
        default:
          let units = EchoText.normalized(text).count
          replyChars += units
          if echo.isEcho(text, atMs: atMs) {
            dropped += units
            if examples.count < 12 { examples.append("\(text) (reply \(reply)) after the phone said …\(pieces[max(0, cut - 2)...cut].map(\.1).joined())") }
          }
        }
      }
      replies += 1
      replyDropped += dropped
      if dropped > 0 { repliesTouched += 1 }
    }
  }
  print("## Caption rule on real text: \(runs.count) recorded runs, echo captions \(Int(lagMs)) ms after the text, replies \(reuse ? "reusing the phone's last words (2 of 3)" : "from ASCEND")")
  print("echo captions caught: \(echoCaught)/\(echoPieces) (the phone's own pieces heard back 2 s later)")
  print("reply characters dropped as echo: \(replyDropped)/\(replyChars) in \(repliesTouched) of \(replies) replies")
  for example in examples { print("  dropped: \(example)") }
  print("  echo pieces missed (first 15): \(missed)")
}

/// `erle`: how much of the phone's echo the subtraction removes on pure playback once the path is learned (every
/// frame cleaned, as a stretch's would be): energy and frames at speech level, raw against cleaned.
func echoRemoved() {
  let settings = harnessSettings
  let limit = ProcessInfo.processInfo.environment["RECORDINGS"].flatMap { Int($0) } ?? .max
  let all = Array(recordings().prefix(limit))
  for path in Path.allCases {
    for level in levels {
      var raw = 0.0, clean = 0.0, rawFrames = 0, cleanFrames = 0, total = 0
      for (index, recording) in all.enumerated() {
        var gains: [Int64: [Float]] = [:]
        var ready: Double?
        trace = { frame in
          if let g = frame.gains { gains[Int64((frame.atMs * 16).rounded())] = g }
          if frame.isReady && ready == nil { ready = frame.atMs }
        }
        let echo = EchoPath(path: path, gainDb: level, seed: UInt64(index + 1))
        // The echo alone, as the microphone hears it.
        var mic: [Float] = []
        let reference = LoudspeakerReference()
        reference.add(recording.samples, startMs: 0)
        var at = 0
        while at + 640 <= recording.samples.count { mic += echo.echo(played: reference, endMs: Double(at + 640) / 16, count: 640); at += 640 }
        _ = run(played: recording.samples, reply: nil, replyAtMs: 0, echo: EchoPath(path: path, gainDb: level, seed: UInt64(index + 1)), rule: .now, settings: settings, tailMs: 0)
        trace = nil
        guard let readyMs = ready else { print("  \(recording.name): never ready (\(gains.count) frames with gains)"); continue }
        var add = OverlapAdd(keep: .max / 2)
        var start = 0
        while start + 256 <= mic.count {
          let frame = Array(mic[start..<(start + 256)])
          add.add(frame, spectrum: BandAnalysis.spectrum(frame), gains: gains[Int64(start)], at: Int64(start))
          start += 160
        }
        let cleaned = add.samples(from: 0, count: start) ?? []
        let from = Int(readyMs * 16) + 16000
        guard from < cleaned.count else { continue }
        for index in from..<cleaned.count { raw += Double(mic[index] * mic[index]); clean += Double(cleaned[index] * cleaned[index]) }
        if ProcessInfo.processInfo.environment["BANDS"] != nil {
          var rawBand = [Double](repeating: 0, count: 8), cleanBand = [Double](repeating: 0, count: 8)
          var noGains = 0, frames = 0
          var at = from
          while at + 256 <= cleaned.count {
            frames += 1
            if gains[Int64(at / 160 * 160)] == nil { noGains += 1 }
            let r = BandAnalysis.magnitudes(BandAnalysis.spectrum(Array(mic[at..<(at + 256)])))
            let c = BandAnalysis.magnitudes(BandAnalysis.spectrum(Array(cleaned[at..<(at + 256)])))
            for bin in 0..<BandAnalysis.bins {
              let group = bin < 3 ? 0 : bin >= 112 ? 7 : BandAnalysis.bandOfBin[bin] + 1
              rawBand[group] += Double(r[bin] * r[bin]); cleanBand[group] += Double(c[bin] * c[bin])
            }
            at += 1600
          }
          let total = rawBand.reduce(0, +)
          print("  \(recording.name.prefix(24)): frames without gains \(noGains)/\(frames); per group (<150, 6 bands, >7k) share of raw energy % / removed dB: " + (0..<8).map { String(format: "%.0f/%.0f", rawBand[$0] / total * 100, 10 * log10(rawBand[$0] / max(cleanBand[$0], 1e-20))) }.joined(separator: " "))
        }
        let rawDb = frameDb(mic, start: from, count: (cleaned.count - from) / 160)
        let cleanDb = frameDb(cleaned, start: from, count: (cleaned.count - from) / 160)
        rawFrames += rawDb.filter { $0 >= voiceDb }.count
        cleanFrames += cleanDb.filter { $0 >= voiceDb }.count
        total += rawDb.count
      }
      print("\(path.rawValue) \(Int(level)) dB: echo energy removed \(String(format: "%.1f", 10 * log10(raw / max(clean, 1e-12)))) dB; 10 ms frames at speech level \(rawFrames) raw → \(cleanFrames) cleaned (of \(total))")
    }
  }
}

/// `resume`: where a voice stopped for a talker resumes (`ResumePoint`), on the phone's recorded Chinese voice at
/// 24 kHz. Stops every 97 ms inside speech; for each, how much already heard plays again, against resuming from the
/// start of the 250 ms chunk that was playing (the rule before R7) and from the exact stop.
func resumePoints() {
  let names = ((try? FileManager.default.contentsOfDirectory(atPath: results.path)) ?? []).filter { $0.hasSuffix("raw-zh-Hans.wav") }.sorted()
  var repeats: [Double] = [], chunkRepeats: [Double] = [], inDip = 0, noDip = 0, stops = 0
  var dipDepth: [Double] = []
  for name in names {
    guard let audio = load(results.appendingPathComponent(name)), audio.rate == 24000 else { continue }
    let samples = audio.samples
    let frame = 240
    let levels = stride(from: 0, to: samples.count - frame, by: frame).map { AudioLevel.level(samples[$0..<($0 + frame)]) }
    var stop = 24000
    while stop < samples.count - 24000 {
      defer { stop += 2328 }
      // Inside speech: the frame before the stop is voiced.
      guard levels[stop / frame - 1] >= AudioLevel.voiceThreshold else { continue }
      stops += 1
      let from = ResumePoint.sample(in: samples, stop: stop, sampleRate: 24000)
      repeats.append(Double(stop - from) / 24)
      chunkRepeats.append(Double(stop % 6000) / 24)
      if from == stop {
        let before = levels[max(0, stop / frame - 11)..<(stop / frame - 1)].max() ?? 0
        if (levels[stop / frame - 1] - before) * 60 <= -ResumePoint.dipDb { inDip += 1 } else { noDip += 1 }
      } else {
        // How deep the dip it resumed at is, against the loudest frame after it up to the stop.
        let at = from / frame
        let after = levels[(at + 1)...(stop / frame - 1)].max() ?? levels[at]
        dipDepth.append((after - levels[at]) * 60)
      }
    }
  }
  func f(_ value: Double) -> String { String(Int(value.rounded())) }
  print("## Resume point: \(stops) stops inside speech in \(names.count) recordings of the phone's Chinese voice")
  print("syllable start (now): replayed p50/p90/max \(f(percentile(repeats, 0.5)))/\(f(percentile(repeats, 0.9)))/\(f(percentile(repeats, 1))) ms; resumed where it stopped \(inDip) (stop in a dip) + \(noDip) (no dip within \(ResumePoint.searchMs) ms); dip depth p10/p50 \(f(percentile(dipDepth, 0.1)))/\(f(percentile(dipDepth, 0.5))) dB")
  print("chunk start (R6): replayed p50/p90/max \(f(percentile(chunkRepeats, 0.5)))/\(f(percentile(chunkRepeats, 0.9)))/\(f(percentile(chunkRepeats, 1))) ms")
}

/// `cold`: the first seconds of the phone's speech, before the detector has learned (about 4 s), with a path stored
/// for the same route and volume (learned on another recording, same echo model and level), and with a wrong one (the
/// other echo model, learned 6 dB quieter than now). Replies start 1, 2 and 3 s after the phone first speaks; pure
/// playback counts false onsets with each start.
func coldStart() {
  let all = recordings()
  let turns = replies(limit: 40, short: false)
  print("## Cold start: \(turns.count) replies in the first 4 s of the phone's speech; pure playback over \(all.count) recordings")
  let only = ProcessInfo.processInfo.environment["PATHS"]
  for path in Path.allCases where only == nil || only == path.rawValue {
    for level in levels {
      let other: Path = path == .harness ? .room : .harness
      // Stored paths: learned on whole recordings (the previous one), as a session before this one would have.
      func learned(_ index: Int, _ path: Path, _ level: Double) -> TalkOverDetector.Snapshot? {
        let source = all[(index + 1) % all.count]
        return run(played: source.samples, reply: nil, replyAtMs: 0, echo: EchoPath(path: path, gainDb: level, seed: UInt64(index + 50)), rule: .now, tailMs: 0).snapshot
      }
      var falseOnsets: [String: Int] = ["cold": 0, "stored": 0, "wrong": 0]
      var readyMs: [String: [Double]] = [:]
      var stored: [Int: TalkOverDetector.Snapshot?] = [:]
      var wrong: [Int: TalkOverDetector.Snapshot?] = [:]
      for (index, recording) in all.enumerated() {
        stored[index] = learned(index, path, level)
        wrong[index] = learned(index, other, level - 6)
        let firstSpeechMs = Double(frames(recording.samples).firstIndex(of: true) ?? 0) * 10
        for (name, snapshot) in [("cold", nil), ("stored", stored[index]!), ("wrong", wrong[index]!)] as [(String, TalkOverDetector.Snapshot?)] {
          let outcome = run(played: recording.samples, reply: nil, replyAtMs: 0, echo: EchoPath(path: path, gainDb: level, seed: UInt64(index + 1)), rule: .now, tailMs: 500, restore: snapshot)
          falseOnsets[name]! += outcome.onsets.count
          if !outcome.onsets.isEmpty { print("  \(name): onset on pure playback in \(recording.name) at \(outcome.onsets.map { Int($0.atMs) }) ms (phone first spoke at \(Int(firstSpeechMs)) ms)") }
          if let onset = outcome.onsets.first, ProcessInfo.processInfo.environment["TRACE"] != nil {
            var seen: [TalkOverDetector.Frame] = []
            trace = { seen.append($0) }
            _ = run(played: recording.samples, reply: nil, replyAtMs: 0, echo: EchoPath(path: path, gainDb: level, seed: UInt64(index + 1)), rule: .now, tailMs: 500, restore: snapshot)
            trace = nil
            func row(_ v: [Float]) -> String { v.map { String(format: "%6.1f", $0) }.joined() }
            for frame in seen where frame.atMs >= onset.atMs - 400 && frame.atMs <= onset.decidedAtMs + 10 {
              print("   \(Int(frame.atMs)) \(frame.isExcess ? "X" : ".") ready \(frame.isReady) mic\(row(frame.micDb)) | exp\(row(frame.expectedDb)) | noise\(row(frame.noiseDb)) | thr\(row(frame.thresholdDb))")
            }
          }
          if let ready = outcome.readyAtMs { readyMs[name, default: []].append(ready - firstSpeechMs) }
        }
      }
      if ProcessInfo.processInfo.environment["NOREPLIES"] != nil {
        print("\(path.rawValue) \(Int(level)) dB: onsets on pure playback \(falseOnsets)")
        continue
      }
      var caught: [String: [Int]] = [:]
      var cases = 0
      for (index, reply) in turns.enumerated() {
        let recordingIndex = index % all.count
        let recording = all[recordingIndex]
        let firstSpeechMs = Double(frames(recording.samples).firstIndex(of: true) ?? 0) * 10
        let played = Array(recording.samples.prefix(Int((firstSpeechMs + 8000) * 16)))
        let lead = Double(frames(reply.samples).firstIndex(of: true) ?? 0) * 10
        for (slot, afterMs) in [1000.0, 2000, 3000].enumerated() {
          cases += slot == 0 ? 1 : 0
          let atMs = firstSpeechMs + afterMs - lead
          for (name, snapshot) in [("cold", nil), ("stored", stored[recordingIndex]!), ("wrong", wrong[recordingIndex]!)] as [(String, TalkOverDetector.Snapshot?)] {
            let outcome = run(played: played, reply: reply.samples, replyAtMs: atMs, echo: EchoPath(path: path, gainDb: level, seed: UInt64(index + 3)), rule: .now, restore: snapshot)
            let onsetMs = atMs + lead
            let heard = outcome.onsets.contains { $0.atMs >= onsetMs - 300 && $0.atMs <= onsetMs + 1500 }
            caught[name, default: [0, 0, 0]][slot] += heard ? 1 : 0
          }
        }
      }
      for name in ["cold", "stored", "wrong"] {
        let ready = (readyMs[name] ?? []).sorted()
        print("\(path.rawValue) \(Int(level)) dB, \(name): replies heard 1 / 2 / 3 s after the phone first spoke \(caught[name]!.map { "\($0)/\(cases)" }.joined(separator: " · ")); onsets on pure playback \(falseOnsets[name]!); ready p50 \(ready.isEmpty ? -1 : Int(ready[ready.count / 2])) ms after the phone first spoke")
      }
    }
  }
}

/// `units`: the same cases as the Kotlin check (tests/kotlin/TalkOverCheck.kt): where a voice resumes on two
/// synthetic syllables, and a kept path restored on the probe clips (zh-paragraph played, its echo 30 ms late at
/// −6 dB in a room at −65 dBFS, zh-male over it 2 s in).
func units() {
  var passes = 0, failures = 0
  func check(_ ok: Bool, _ message: String) { if ok { passes += 1 } else { failures += 1; print("FAIL \(message)") } }
  func tone(_ ms: Int) -> [Int16] { (0..<(ms * 24)).map { Int16(8000 * sin(2 * Double.pi * 200 * Double($0) / 24000)) } }
  let syllables = tone(200) + [Int16](repeating: 0, count: 30 * 24) + tone(200)
  let resumed = ResumePoint.sample(in: syllables, stop: 330 * 24, sampleRate: 24000)
  check((200 * 24...230 * 24).contains(resumed), "stopped inside the second syllable: resumes at its start, got \(resumed / 24) ms")
  check(ResumePoint.sample(in: syllables, stop: 215 * 24, sampleRate: 24000) == 215 * 24, "stopped in the gap: resumes where it stopped")
  check(ResumePoint.sample(in: tone(500), stop: 400 * 24, sampleRate: 24000) == 400 * 24, "no dip within 300 ms: where it stopped")
  check(ResumePoint.sample(in: syllables, stop: 5, sampleRate: 24000) == 5, "stopped at the very start: resumes there")
  let clips = root.appendingPathComponent("tools/live-probe/clips")
  guard let played = load(clips.appendingPathComponent("zh-paragraph.wav"))?.samples, let talker = load(clips.appendingPathComponent("zh-male.wav"))?.samples else {
    return print("clips missing")
  }
  let room = noise(count: played.count, dbfs: -65, seed: 7)
  let talkerFirst = Double((0..<(talker.count / 160)).first { AudioLevel.level(talker[($0 * 160)..<($0 * 160 + 160)]) >= AudioLevel.voiceThreshold } ?? 0) * 10
  func feed(talkerAtMs: Double?, restore: TalkOverDetector.Snapshot?) -> (onsets: [TalkOverDetector.Onset], snapshot: TalkOverDetector.Snapshot?) {
    let detector = TalkOverDetector()
    if let restore { detector.restore(restore) }
    detector.reference.add(played, startMs: 0)
    var onsets: [TalkOverDetector.Onset] = []
    for start in stride(from: 0, to: played.count - 640, by: 640) {
      let mic = (0..<640).map { index -> Int16 in
        let at = start + index
        var value = (at >= 480 ? Double(played[at - 480]) * 0.5 : 0) + Double(room[at]) * 32768
        if let talkerAtMs { let t = at - Int(talkerAtMs * 16); if t >= 0 && t < talker.count { value += Double(talker[t]) } }
        return Int16(max(-32767, min(32767, value)))
      }
      if let onset = detector.process(mic, startSample: Int64(start), startMs: Double(start) / 16) { onsets.append(onset) }
    }
    return (onsets, detector.snapshot)
  }
  let kept = feed(talkerAtMs: nil, restore: nil).snapshot
  let stored = kept.flatMap { try? JSONEncoder().encode($0) }.flatMap { try? JSONDecoder().decode(TalkOverDetector.Snapshot.self, from: $0) }
  check(stored != nil && stored == kept, "the kept path survives its stored form")
  if let stored {
    let alone = feed(talkerAtMs: nil, restore: stored).onsets
    check(alone.isEmpty, "restored path, echo alone: no onset (\(alone.map { Int($0.atMs) }))")
    let early = feed(talkerAtMs: 2000, restore: stored).onsets
    let cold = feed(talkerAtMs: 2000, restore: nil).onsets
    check(early.contains { $0.atMs >= 2000 && $0.atMs <= 2600 + talkerFirst } && !cold.contains { $0.atMs <= 2600 + talkerFirst },
          "a talker 2 s in: caught from a restored path (\(early.prefix(2).map { Int($0.atMs) })), not from nothing (\(cold.prefix(2).map { Int($0.atMs) }))")
  }
  print("TalkOver units (Swift): \(passes) passed, \(failures) failed")
  if failures > 0 { exit(1) }
}

switch mode {
case "units": units()
case "cold": coldStart()
case "resume": resumePoints()
case "erle": echoRemoved()
case "captions":
  for lag in [2000.0, 2800.0, 3500.0] { captionRule(reuse: false, lagMs: lag) }
  for lag in [2000.0, 2800.0, 3500.0] { captionRule(reuse: true, lagMs: lag) }
case "diag": diagnose()
case "false": falseOnsets()
case "replies": replyRuns()
default:
  falseOnsets()
  replyRuns()
}
