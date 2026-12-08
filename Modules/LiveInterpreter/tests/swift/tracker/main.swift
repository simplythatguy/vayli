// Replays recorded Live Translate runs (tools/live-probe/results/*.json) with their clip's speech times through the
// engine's UtteranceTracker, offline, and prints where every translation piece was placed and each line's final text.
//   sh Modules/LiveInterpreter/tests/swift/tracker/run.sh results/<run>.json clips/<clip>.json [--gap-ms 1000]
// Speech starts and ends are the clip's parts (what voice activity would report); transcripts arrive as recorded.
import Foundation

struct Part: Decodable { let who: String; let language: String; let text: String; let startMs: Double; let endMs: Double; let kind: String }
struct Clip: Decodable { let parts: [Part] }

let arguments = CommandLine.arguments
guard arguments.count >= 3 else {
  print("usage: tracker <run.json> <clip.json> [--gap-ms 1000]")
  exit(2)
}
let gapMs = arguments.firstIndex(of: "--gap-ms").map { Double(arguments[$0 + 1]) ?? 1000 } ?? 1000
let run = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: arguments[1]))) as! [String: Any]
let clip = try JSONDecoder().decode(Clip.self, from: Data(contentsOf: URL(fileURLWithPath: arguments[2])))
let chunkMs = run["chunkMs"] as? Double ?? 40

enum Item { case start, end, input(String, String, String), output(String, String, String) }
var items: [(at: Double, item: Item)] = []
for part in clip.parts {
  items.append((part.startMs, .start))
  items.append((part.endMs, .end))
}
for session in run["events"] as! [[String: Any]] {
  let target = session["target"] as! String
  for event in session["events"] as! [[String: Any]] where event["type"] as? String == "transcript" {
    let at = (event["t"] as! Double) - gapMs + chunkMs
    let text = event["text"] as? String ?? ""
    let language = event["languageCode"] as? String ?? ""
    if event["kind"] as? String == "input" { items.append((at, .input(target, text, language))) }
    if event["kind"] as? String == "output" { items.append((at, .output(target, text, language))) }
  }
}
items.sort { $0.at < $1.at }

let tracker = UtteranceTracker(runId: "r")
var order: [String] = []
var clock = (items.first?.at ?? 0) - 100
func tick(until at: Double) {
  while clock + 100 <= at {
    clock += 100
    _ = tracker.tick(nowMs: clock)
  }
}
func index(_ id: String) -> String { order.firstIndex(of: id).map { "U\($0 + 1)" } ?? id }
for (at, item) in items {
  tick(until: at)
  switch item {
  case .start: order.append(tracker.speechStarted(atMs: at, sentAtMs: at + 40, sample: Int64(at * 16)).id)
  case .end: tracker.speechEnded(atMs: at, sample: Int64(at * 16))
  case .input(let session, let text, let language): _ = tracker.source(text: text, language: language, sessionTarget: session, atMs: at)
  case .output(let session, let text, let language):
    let before = Dictionary(uniqueKeysWithValues: tracker.utterances.map { ($0.id, $0.translation) })
    _ = tracker.translation(text: text, language: language, sessionTarget: session, atMs: at)
    let grew = tracker.utterances.filter { $0.translation != (before[$0.id] ?? "") }.map { index($0.id) }
    print(String(format: "%7.0f %@ %@ -> %@", at, session, text.debugDescription, grew.isEmpty ? "-" : grew.joined(separator: ",")))
  }
}
tick(until: clock + 60_000)
for utterance in tracker.utterances {
  print("\(index(utterance.id)) source: \(utterance.source.debugDescription)\n   translation: \(utterance.translation.debugDescription)")
}
