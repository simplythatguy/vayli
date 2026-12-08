// Talk-over on the echo harness, offline (docs/live-engine.md §4, "Talk-over"): the engine's own
// CaptureGate, TalkOverDetector and EchoGate, fed what the phone's loudspeaker plays (Gemini's recorded
// Chinese voice, tools/live-probe/results/*raw-zh-Hans.wav) and what the microphone hears (that voice
// through an echo path, plus a roommate's reply from the ASCEND corpus when present).
//
//   sh Modules/LiveInterpreter/tests/swift/talkover/run.sh            all measurements
//   ... run.sh false     pure playback only (false onsets), every recording, every level and path
//   ... run.sh replies   replies starting 0.5, 1, 2 and 3 s before the phone stops, today and with detection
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

struct Outcome {
  /// Per chunk: start sample, and whether the EN session heard it (not silenced).
  var heard: [(start: Int64, real: Bool)] = []
  var onsets: [TalkOverDetector.Onset] = []
  var stats = TalkOverDetector.Stats()
  var readyAtMs: Double?
  var path: [[Float]] = []
  var lags: Range<Int> = 0..<0
}

/// Plays `played` (16 kHz) from 0 ms through the loudspeaker; the microphone hears it through `echo`
/// and `reply` from `replyAtMs`. With `detect`, the engine's talk-over detection runs and pauses the
/// speaker when it fires, as LiveEngine does (20 ms later, the player's reaction).
var trace: ((TalkOverDetector.Frame) -> Void)?

func run(played: [Int16], reply: [Int16]?, replyAtMs: Double, echo: EchoPath, detect: Bool, settings: TalkOverDetector.Settings = .standard, tailMs: Double = 1500) -> Outcome {
  let speaker = LoudspeakerReference()
  let detector = detect ? TalkOverDetector(settings: settings) : nil
  detector?.onFrame = trace
  let gate = CaptureGate(detector: detector)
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
  var outcome = Outcome()
  let chunkSize = 640
  var sample: Int64 = 0
  while Double(sample) / 16 < totalMs {
    let fromMs = Double(sample) / 16
    let toMs = fromMs + Double(chunkSize) / 16
    var mic = echo.echo(played: speaker, endMs: toMs, count: chunkSize)
    if let reply {
      for index in 0..<chunkSize {
        let at = Int(sample) + index - replyStart
        if at >= 0 && at < reply.count { mic[index] += Float(reply[at]) / 32768 }
      }
    }
    let pcm = mic.map { Int16(max(-32768, min(32767, ($0 * 32768).rounded()))) }
    let audible = echoGate.overlapsPlayback(fromMs: fromMs, toMs: toMs) ? ["zh-Hans"] : []
    let step = gate.push(CaptureGate.Chunk(samples: pcm, start: sample, fromMs: fromMs, toMs: toMs, audible: audible, ownPlayback: false))
    for chunk in step.decided { outcome.heard.append((chunk.start, !chunk.isSilenced(for: "en"))) }
    if let onset = step.onset {
      outcome.onsets.append(onset)
      let stopMs = onset.decidedAtMs + 20
      speaker.cut(afterMs: stopMs)
      detector?.reference.cut(afterMs: stopMs - referenceLeadMs)
      echoGate.close(atMs: stopMs)
    }
    if outcome.readyAtMs == nil, detector?.stats.isReady == true { outcome.readyAtMs = toMs }
    sample += Int64(chunkSize)
  }
  for chunk in gate.flush() { outcome.heard.append((chunk.start, !chunk.isSilenced(for: "en"))) }
  outcome.stats = detector?.stats ?? TalkOverDetector.Stats()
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
        let outcome = run(played: recording.samples, reply: nil, replyAtMs: 0, echo: echo, detect: true, tailMs: 500)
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

struct Tally {
  var cases = 0, detected = 0, cold = 0, coldDetected = 0
  var delays: [Double] = [], losses: [Double] = [], todayLosses: [Double] = []
  var heardVoiced = 0, todayVoiced = 0, totalVoiced = 0
  var textKept = 0.0, todayTextKept = 0.0, textTotal = 0.0
  var onsetsBeforeReply = 0

  func percentile(_ values: [Double], _ p: Double) -> Double {
    guard !values.isEmpty else { return .nan }
    let sorted = values.sorted()
    return sorted[min(sorted.count - 1, Int(Double(sorted.count - 1) * p))]
  }
}

/// Of `reply` placed at `replyAtMs`: ms from its first voiced frame to the first audio the EN session
/// heard of it, and how many of its voiced frames the EN session heard.
func measure(_ outcome: Outcome, reply: [Int16], replyAtMs: Double) -> (lossMs: Double, heard: Int, total: Int) {
  let voiced = frames(reply)
  guard let first = voiced.firstIndex(of: true) else { return (0, 0, 0) }
  let replyStart = Int64(replyAtMs * 16)
  var real = Set<Int64>()
  for chunk in outcome.heard where chunk.real { real.insert(chunk.start) }
  func heard(_ frame: Int) -> Bool { real.contains((replyStart + Int64(frame * 160)) / 640 * 640) }
  let firstHeard = voiced.indices.first { voiced[$0] && heard($0) }
  let lossMs = firstHeard.map { Double($0 - first) * 10 } ?? Double(voiced.count - first) * 10
  return (lossMs, voiced.indices.filter { voiced[$0] && heard($0) }.count, voiced.filter { $0 }.count)
}

/// Text of the reply a caption rule keeps, modelled: characters spread evenly over the voiced span,
/// each caption piece arriving `lagMs` after its last character was said (recorded runs: 1.5–2.5 s,
/// `ack-zh-para`). The rule before R6 dropped Chinese captions arriving up to 3.3 s after the phone stopped
/// (the echo window's 300 ms tail plus 3 s).
let oldCaptionWindowMs = 3300.0
func textKept(reply: Reply, replyAtMs: Double, playbackEndMs: Double, lagMs: Double = 2000) -> (today: Double, total: Double) {
  let voiced = frames(reply.samples)
  guard let first = voiced.firstIndex(of: true), let last = voiced.lastIndex(of: true) else { return (0, 0) }
  let characters = reply.text.unicodeScalars.filter { $0.value >= 0x4E00 && $0.value <= 0x9FFF }.count
  guard characters > 0 else { return (0, 0) }
  var kept = 0.0
  for index in 0..<characters {
    let saidMs = replyAtMs + Double(first) * 10 + Double(last - first) * 10 * Double(index + 1) / Double(characters)
    if saidMs + lagMs > playbackEndMs + oldCaptionWindowMs { kept += 1 }
  }
  return (kept, Double(characters))
}

func replyRuns() {
  let all = recordings()
  let turns = replies(limit: 40, short: false)
  let reactions = replies(limit: 20, short: true)
  guard !turns.isEmpty else {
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
  for (label, set) in [("turns", turns), ("reactions", reactions)] {
    for path in Path.allCases {
      for level in levels {
        for before in [500.0, 1000, 2000, 3000] {
          var tally = Tally()
          for (index, reply) in set.enumerated() {
            let span = spans[(index * 7 + Int(before) / 500) % spans.count]
            let endMs = Double(span.samples.count) / 16
            // The reply's first voiced frame lands `before` ms before the phone stops.
            let lead = Double(frames(reply.samples).firstIndex(of: true) ?? 0) * 10
            let atMs = endMs - before - lead
            let echo = EchoPath(path: path, gainDb: level, seed: UInt64(index + 3))
            let today = run(played: span.samples, reply: reply.samples, replyAtMs: atMs, echo: echo, detect: false)
            let echo2 = EchoPath(path: path, gainDb: level, seed: UInt64(index + 3))
            let now = run(played: span.samples, reply: reply.samples, replyAtMs: atMs, echo: echo2, detect: true)
            let old = measure(today, reply: reply.samples, replyAtMs: atMs)
            let new = measure(now, reply: reply.samples, replyAtMs: atMs)
            tally.cases += 1
            let replyOnsetMs = atMs + lead
            if now.onsets.contains(where: { $0.atMs < replyOnsetMs - 300 }) { tally.onsetsBeforeReply += 1 }
            let warm = now.readyAtMs.map { $0 <= replyOnsetMs } ?? false
            if !warm { tally.cold += 1 }
            if let onset = now.onsets.first(where: { $0.atMs >= replyOnsetMs - 300 }) {
              if warm { tally.detected += 1 } else { tally.coldDetected += 1 }
              tally.delays.append(onset.decidedAtMs - replyOnsetMs)
            } else if explainMisses && warm {
              // What the detector saw during the reply's overlap with the phone.
              var seen: [TalkOverDetector.Frame] = []
              trace = { seen.append($0) }
              let again = run(played: span.samples, reply: reply.samples, replyAtMs: atMs, echo: EchoPath(path: path, gainDb: level, seed: UInt64(index + 3)), detect: true)
              let st = again.stats
              print("  span \(span.name) \(span.samples.count / 16000) s, voiced \(frames(span.samples).filter { $0 }.count / 100) s; delay \(st.delayMs.map { String(Int($0)) } ?? "-") corr \(st.delayCorrelation) learned \(st.learnedFrames) echo \(st.echoFrames) ready at \(again.readyAtMs.map { String(Int($0)) } ?? "-") reply at \(Int(replyOnsetMs))")
              trace = nil
              let during = seen.filter { $0.atMs >= replyOnsetMs && $0.atMs < endMs }
              let excess = during.filter(\.isExcess).count
              let margins = during.map { frame in (0..<6).map { frame.micDb[$0] - max(frame.expectedDb[$0], frame.noiseDb[$0] + 6) - frame.thresholdDb[$0] }.sorted(by: >)[1] }.sorted(by: >)
              print("  miss \(reply.id) \(reply.text) ready \(during.first?.isReady ?? false) frames \(during.count) excess \(excess) best second-band margins \(margins.prefix(5).map { Int($0) }) replyDb \(Int(activeDb(reply.samples)))")
            }
            tally.losses.append(new.lossMs)
            tally.todayLosses.append(old.lossMs)
            tally.heardVoiced += new.heard
            tally.todayVoiced += old.heard
            tally.totalVoiced += new.total
            let text = textKept(reply: reply, replyAtMs: atMs, playbackEndMs: endMs)
            tally.todayTextKept += text.today
            tally.textTotal += text.total
          }
          func f(_ value: Double) -> String { value.isNaN ? "-" : String(Int(value.rounded())) }
          print("\(label) \(path.rawValue) echo \(Int(level)) dB\(named.contains(level) ? "" : " (stress)"), reply starts \(Int(before)) ms before the phone stops: "
            + "detected \(tally.detected)/\(tally.cases - tally.cold) with the detector warm, \(tally.coldDetected)/\(tally.cold) cold (delay p50 \(f(tally.percentile(tally.delays, 0.5))) ms, p90 \(f(tally.percentile(tally.delays, 0.9))) ms); "
            + "first-word loss p50/p90/max: today \(f(tally.percentile(tally.todayLosses, 0.5)))/\(f(tally.percentile(tally.todayLosses, 0.9)))/\(f(tally.percentile(tally.todayLosses, 1))) ms, "
            + "now \(f(tally.percentile(tally.losses, 0.5)))/\(f(tally.percentile(tally.losses, 0.9)))/\(f(tally.percentile(tally.losses, 1))) ms; "
            + "voiced speech the EN session heard: today \(tally.todayVoiced * 100 / max(1, tally.totalVoiced))%, now \(tally.heardVoiced * 100 / max(1, tally.totalVoiced))%; "
            + "caption characters kept today \(Int(tally.todayTextKept * 100 / max(1, tally.textTotal)))%"
            + (tally.onsetsBeforeReply > 0 ? "; ONSETS BEFORE THE REPLY \(tally.onsetsBeforeReply)" : ""))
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
  let outcome = run(played: recording.samples, reply: nil, replyAtMs: 0, echo: EchoPath(path: path, gainDb: level, seed: UInt64(index + 1)), detect: true, tailMs: 500)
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

switch mode {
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
