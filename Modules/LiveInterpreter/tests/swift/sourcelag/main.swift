// Measures how long after speech its source text (each session's input transcript) arrives, on every recorded probe run
// whose audio can be rebuilt (runs.tsv), with the engine's own voice activity marking the lines.
//   sh Modules/LiveInterpreter/tests/swift/sourcelag/run.sh [--verbose]
// For each run the stream the probe sent is rebuilt (gap, clip, gap, clip, …, gap; tools/live-probe/probe.ts) and
// `VoiceActivity` runs over it in 40 ms chunks, as the engine does. Each clip (or each part of a clip with a .json of
// parts) is a known text. For a voice-activity line that begins where a part begins, the head lag is when the piece
// holding the part's first two units (words, Han characters) arrived, less the line's start; for a line that ends where a
// part ends, the tail lag is when the piece holding the part's last two units arrived, less the line's end (its last
// voiced frame). Pieces are found by text in each session's input stream, from the line's start on, Traditional
// characters read as Simplified; a part whose units are not found (misheard as another language, numbers said as
// digits) is counted as unmatched. Prints the distribution per spoken language and session.
import Foundation

let here = URL(fileURLWithPath: CommandLine.arguments[1])
let probe = here.appendingPathComponent("../../../../../tools/live-probe").standardized
let verbose = CommandLine.arguments.contains("--verbose")

struct Part { let text: String; let language: String; let startMs: Double; let endMs: Double }
struct ClipParts: Decodable { struct P: Decodable { let language: String; let text: String; let startMs: Double; let endMs: Double }; let parts: [P] }

var texts: [String: String] = [:]
for row in try String(contentsOf: here.appendingPathComponent("texts.tsv"), encoding: .utf8).split(separator: "\n") where !row.hasPrefix("#") {
  let cells = row.split(separator: "\t", maxSplits: 1).map(String.init)
  if cells.count == 2 { texts[cells[0]] = cells[1] }
}

func simplified(_ text: String) -> String {
  text.applyingTransform(StringTransform(rawValue: "Hant-Hans"), reverse: false) ?? text
}
func units(_ text: String) -> [String] { RotationRepeatRule.units(simplified(text)) }

/// Rebuilds the stream and its parts (times in ms from the stream's start).
func build(gapMs: Double, clips: String) throws -> (samples: [Int16], parts: [Part]) {
  var samples = [Int16](repeating: 0, count: Int(gapMs * 16))
  var parts: [Part] = []
  func append(_ name: String, gapAfter: Double) throws {
    let wav = try WavDecoder.decode(Data(contentsOf: probe.appendingPathComponent("clips/\(name).wav")))
    let offset = Double(samples.count) / 16
    let json = probe.appendingPathComponent("clips/\(name).json")
    if let data = try? Data(contentsOf: json), let clip = try? JSONDecoder().decode(ClipParts.self, from: data), !clip.parts.isEmpty {
      parts += clip.parts.map { Part(text: $0.text, language: $0.language, startMs: offset + $0.startMs, endMs: offset + $0.endMs) }
    } else {
      guard let text = texts[name] else { throw NSError(domain: "no text for \(name)", code: 1) }
      // The clip's speech: its first and last voiced frames.
      let vad = VoiceActivity()
      var first: Double?, last = 0.0
      var at = 0
      while at < wav.samples.count {
        let chunk = Array(wav.samples[at..<min(at + 640, wav.samples.count)])
        for event in vad.process(chunk, startSample: Int64(at)) {
          if case .onset(let sample) = event, first == nil { first = Double(sample) / 16 }
        }
        at += 640
      }
      last = Double(vad.lastVoicedEnd) / 16
      parts.append(Part(text: text, language: name.hasPrefix("zh") || name.hasPrefix("short-zh") ? "zh" : "en",
                        startMs: offset + (first ?? 0), endMs: offset + last))
    }
    samples += wav.samples
    samples += [Int16](repeating: 0, count: Int(gapAfter * 16))
  }
  for item in clips.split(separator: ",").map(String.init) {
    if let at = item.firstIndex(of: "@") {
      let inner = Double(item[item.index(after: at)...]) ?? 0
      for name in item[..<at].split(separator: "+") { try append(String(name), gapAfter: inner) }
      samples += [Int16](repeating: 0, count: Int(gapMs * 16))
    } else {
      try append(item, gapAfter: gapMs)
    }
  }
  return (samples, parts)
}

/// Voice-activity lines: (start, end) in ms, as the engine stamps them.
func lines(_ samples: [Int16]) -> [(start: Double, end: Double)] {
  let vad = VoiceActivity()
  var out: [(Double, Double)] = []
  var start: Double?
  var at = 0
  while at < samples.count {
    let chunk = Array(samples[at..<min(at + 640, samples.count)])
    for event in vad.process(chunk, startSample: Int64(at)) {
      switch event {
      case .onset(let sample): start = Double(sample) / 16
      case .offset(let sample): if let s = start { out.append((s, Double(sample) / 16)); start = nil }
      }
    }
    at += 640
  }
  if let s = start { out.append((s, Double(vad.lastVoicedEnd) / 16)) }
  return out
}

struct Piece { let at: Double; let units: [String]; let text: String }
/// Where `wanted` first occurs as a run in the session's units, counted from the first piece arriving at or after `from`
/// (a run may span two pieces): the piece holding its first unit (`first`) or its last.
func find(_ wanted: [String], in pieces: [Piece], from: Double, through: Double, first: Bool = false) -> Piece? {
  let window = pieces.filter { $0.at >= from && $0.at <= through }
  var stream: [(unit: String, piece: Int)] = []
  for (index, piece) in window.enumerated() { stream += piece.units.map { ($0, index) } }
  guard !wanted.isEmpty, stream.count >= wanted.count else { return nil }
  for start in 0...(stream.count - wanted.count) where (0..<wanted.count).allSatisfy({ stream[start + $0].unit == wanted[$0] }) {
    return window[stream[first ? start : start + wanted.count - 1].piece]
  }
  return nil
}

struct Sample { let run: String; let kind: String; let language: String; let session: String; let lagMs: Double; let text: String }
var samples: [Sample] = []
var unmatched: [String] = []
var skipped = 0
for row in try String(contentsOf: here.appendingPathComponent("runs.tsv"), encoding: .utf8).split(separator: "\n") where !row.hasPrefix("#") {
  let cells = row.split(separator: "\t").map(String.init)
  let runFile = probe.appendingPathComponent("results/\(cells[0]).json")
  let run = try JSONSerialization.jsonObject(with: Data(contentsOf: runFile)) as! [String: Any]
  let chunkMs = run["chunkMs"] as? Double ?? 40
  let (audio, parts) = try build(gapMs: Double(cells[1])!, clips: cells[2])
  let found = lines(audio)
  if verbose { print("\(cells[0]) (\(cells[2])): \(found.count) lines, \(parts.count) parts") }
  for session in run["events"] as! [[String: Any]] {
    let target = session["target"] as! String
    let pieces = (session["events"] as! [[String: Any]]).filter { $0["type"] as? String == "transcript" && $0["kind"] as? String == "input" }
      .map { Piece(at: ($0["t"] as! Double) + chunkMs, units: units($0["text"] as? String ?? ""), text: $0["text"] as? String ?? "") }
    for (index, part) in parts.enumerated() {
      let wanted = units(part.text)
      guard !wanted.isEmpty else { continue }
      // The line that begins with this part, and the line that ends with it (voice activity can join parts).
      let next = index + 1 < parts.count ? parts[index + 1].startMs : .infinity
      let begins = found.first { abs($0.start - part.startMs) < 250 }
      let ends = found.first { $0.end > part.startMs && $0.end < next && abs($0.end - part.endMs) < 400 }
      if begins == nil && ends == nil { skipped += 1 }
      // Speech rate: a line that is exactly this part (units per second of voice activity), once per clip and part.
      if let line = begins, line.start == ends?.start, target == "en" {
        let rate = Double(wanted.count) / max(0.1, (line.end - line.start) / 1000)
        samples.append(Sample(run: cells[0], kind: "rate", language: part.language, session: "*", lagMs: rate, text: part.text))
        if verbose { print(String(format: "  rate %@ %5.0f ms %3d units %4.1f/s %@", part.language, line.end - line.start, wanted.count, rate, part.text)) }
      }
      if let line = begins {
        let head = Array(wanted.prefix(2))
        if let piece = find(head, in: pieces, from: line.start, through: line.start + 8000, first: true) {
          samples.append(Sample(run: cells[0], kind: "head", language: part.language, session: target, lagMs: piece.at - line.start, text: piece.text))
          if verbose { print(String(format: "  head %@ %@ %6.0f +%5.0f %@ <- %@", part.language, target, line.start, piece.at - line.start, piece.text.debugDescription, part.text)) }
        } else { unmatched.append("head \(target) \(part.text)") }
      }
      if let line = ends {
        let tail = Array(wanted.suffix(2))
        if let piece = find(tail, in: pieces, from: line.start, through: line.end + 8000) {
          samples.append(Sample(run: cells[0], kind: "tail", language: part.language, session: target, lagMs: piece.at - line.end, text: piece.text))
          // The session's pieces that came after the line's end but before the one holding its last words.
          if let before = pieces.last(where: { $0.at < piece.at }), before.at > line.end {
            samples.append(Sample(run: cells[0], kind: "early", language: part.language, session: target, lagMs: before.at - line.end, text: before.text))
            if verbose { print(String(format: "  early %@ %@ %6.0f +%5.0f %@ then %@", part.language, target, line.end, before.at - line.end, before.text.debugDescription, piece.text.debugDescription)) }
          }
          if verbose { print(String(format: "  tail %@ %@ %6.0f +%5.0f %@ <- %@", part.language, target, line.end, piece.at - line.end, piece.text.debugDescription, part.text)) }
        } else { unmatched.append("tail \(target) \(part.text)") }
      }
    }
  }
}

func percentile(_ values: [Double], _ p: Double) -> Double {
  let sorted = values.sorted()
  return sorted[min(sorted.count - 1, Int((Double(sorted.count - 1) * p).rounded()))]
}
print("kind  spoken session   n    min    p5   p50   p95    max   (ms; rate: units per second)")
for kind in ["head", "tail", "early", "rate"] {
  for language in ["en", "zh"] {
    for session in ["en", "zh-Hans", "*"] {
      let values = samples.filter { $0.kind == kind && $0.language == language && (session == "*" || $0.session == session) }.map(\.lagMs)
      guard !values.isEmpty else { continue }
      print(String(format: "%@  %@     %-8@ %3d %6.0f %5.0f %5.0f %5.0f %6.0f", kind, language, session, values.count,
                   values.min()!, percentile(values, 0.05), percentile(values, 0.5), percentile(values, 0.95), values.max()!))
    }
  }
}
print("unmatched: \(unmatched.count) (misheard or said as digits); parts not at a line's edge: \(skipped)")
if verbose { unmatched.forEach { print("  \($0)") } }
