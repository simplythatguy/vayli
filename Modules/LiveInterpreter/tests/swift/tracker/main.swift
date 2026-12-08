// Replays recorded Live Translate runs (tools/live-probe/results/*.json) with their clip's speech times through the
// engine's UtteranceTracker, offline, and prints where every translation piece was placed and each line's final text.
//   sh Modules/LiveInterpreter/tests/swift/tracker/run.sh results/<run>.json clips/<clip>.json [--gap-ms 1000]
//     [--oracle tracker/oracle/<clip>.tsv] [--summary]
// Speech starts and ends are the clip's parts (what voice activity would report); transcripts arrive as recorded.
// `--oracle` scores the result against hand labels, one row per translation piece: `<ms>\t<session>\t<label>`, where the
// label lists the lines (parts, 1-based) the piece may go on. `a|b`: the lines are one sentence split by language (they
// count as one unit); `a/b`: the piece straddles two lines' translations (either is right); `R`: the piece translates no
// line (a read-back in the target's own language), so no line is also right. Each unit that is owed a translation is
// then own (every piece of it on it, nothing else), partial (some of its pieces, nothing else), none, or wrong (it shows a
// piece that belongs elsewhere); `late` is the longest a piece of the run waited off screen before it was placed.
import Foundation

struct Part: Decodable { let who: String; let language: String; let text: String; let startMs: Double; let endMs: Double; let kind: String }
struct Clip: Decodable { let parts: [Part] }

let arguments = CommandLine.arguments
guard arguments.count >= 3 else {
  print("usage: tracker <run.json> <clip.json> [--gap-ms 1000]")
  exit(2)
}
let gapMs = arguments.firstIndex(of: "--gap-ms").map { Double(arguments[$0 + 1]) ?? 1000 } ?? 1000
let oraclePath = arguments.firstIndex(of: "--oracle").map { arguments[$0 + 1] }
let summaryOnly = arguments.contains("--summary")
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
/// Every output piece in arrival order, and the line it ended up on (attributed from each line's translation growth).
var pieces: [(at: Double, session: String, text: String, placedOn: String?, placedAt: Double?)] = []
func say(_ line: String) { if !summaryOnly { print(line) } }
/// Attributes what each line's translation gained to the earliest run of unplaced pieces of that session that spells it.
func attribute(since before: [String: String], atMs: Double) {
  for utterance in tracker.utterances {
    let old = before[utterance.id] ?? ""
    guard utterance.translation != old else { continue }
    guard utterance.translation.hasPrefix(old) else {
      for i in pieces.indices where pieces[i].placedOn == utterance.id { pieces[i].placedOn = nil; pieces[i].placedAt = nil }
      continue
    }
    let gained = String(utterance.translation.dropFirst(old.count))
    // What a line gains is the session's latest piece, or a held sentence ending with it: spell it backwards from there.
    let open = pieces.indices.filter { pieces[$0].session == utterance.translationSession && pieces[$0].placedOn == nil }
    var spelled = ""
    for (n, k) in open.enumerated().reversed() {
      spelled = SpokenLanguage.cleanTranslation(pieces[k].text) + spelled
      if spelled == gained {
        for j in open[n...] { pieces[j].placedOn = utterance.id; pieces[j].placedAt = atMs }
        break
      }
      if !gained.hasSuffix(spelled) { break }
    }
  }
}
func snapshot() -> [String: String] { Dictionary(uniqueKeysWithValues: tracker.utterances.map { ($0.id, $0.translation) }) }
func tick(until at: Double) {
  while clock + 100 <= at {
    clock += 100
    let before = snapshot()
    _ = tracker.tick(nowMs: clock)
    attribute(since: before, atMs: clock)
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
    let before = snapshot()
    pieces.append((at, session, text, nil, nil))
    _ = tracker.translation(text: text, language: language, sessionTarget: session, atMs: at)
    attribute(since: before, atMs: at)
    let grew = tracker.utterances.filter { $0.translation != (before[$0.id] ?? "") }.map { index($0.id) }
    say(String(format: "%7.0f %@ %@ -> %@", at, session, text.debugDescription, grew.isEmpty ? "-" : grew.joined(separator: ",")))
  }
}
tick(until: clock + 60_000)
for utterance in tracker.utterances {
  say("\(index(utterance.id)) source: \(utterance.source.debugDescription)\n   translation: \(utterance.translation.debugDescription)")
}

if let oraclePath {
  struct Label { let lines: Set<Int>; let readBack: Bool; let joined: Bool }
  var labels: [String: Label] = [:]
  for row in try String(contentsOfFile: oraclePath, encoding: .utf8).split(separator: "\n") where !row.hasPrefix("#") {
    let cells = row.split(separator: "\t").map(String.init)
    guard cells.count >= 3 else { continue }
    let options = cells[2].split(whereSeparator: { $0 == "|" || $0 == "/" }).map(String.init)
    labels["\(cells[0]) \(cells[1])"] = Label(lines: Set(options.compactMap(Int.init)), readBack: options.contains("R"), joined: cells[2].contains("|"))
  }
  func label(_ piece: (at: Double, session: String, text: String, placedOn: String?, placedAt: Double?)) -> Label {
    guard let found = labels[String(format: "%.0f %@", piece.at, piece.session)] else {
      print("no label for \(String(format: "%.0f %@", piece.at, piece.session)) \(piece.text.debugDescription)")
      exit(1)
    }
    return found
  }
  // Units: lines joined by `|` labels (one sentence said in two languages).
  var unit = Array(0...order.count)
  func root(_ line: Int) -> Int { unit[line] == line ? line : root(unit[line]) }
  for found in labels.values where found.joined {
    let lines = found.lines.sorted()
    for line in lines.dropFirst() where line <= order.count && lines[0] <= order.count { unit[root(line)] = root(lines[0]) }
  }
  let line = { (id: String?) in id.flatMap { order.firstIndex(of: $0) }.map { $0 + 1 } }
  var own = 0, partial = 0, none = 0, wrong = 0
  var late = 0.0
  var rows: [String] = []
  for head in 1...order.count where root(head) == head {
    let members = Set((1...order.count).filter { root($0) == head })
    let mine = pieces.filter { line($0.placedOn).map(members.contains) ?? false }
    let foreign = mine.filter { !label($0).lines.contains(line($0.placedOn)!) }
    let owed = pieces.filter { let found = label($0); return !found.readBack && found.lines.isSubset(of: members) }
    let placedOwed = owed.filter { line($0.placedOn).map(members.contains) ?? false }
    let verdict: String
    if !foreign.isEmpty { wrong += 1; verdict = "wrong" }
    else if owed.isEmpty { verdict = mine.isEmpty ? "nothing owed" : "own (optional)" }
    else if placedOwed.count == owed.count { own += 1; verdict = "own" }
    else if !mine.isEmpty { partial += 1; verdict = "partial" }
    else { none += 1; verdict = "none" }
    rows.append("  \(members.sorted().map { "U\($0)" }.joined(separator: "+")): \(verdict)")
  }
  for piece in pieces { if let placedAt = piece.placedAt { late = max(late, placedAt - piece.at) } }
  if !summaryOnly { rows.forEach { print($0) } }
  print("score: own \(own), partial \(partial), none \(none), wrong \(wrong); longest wait off screen \(Int(late)) ms")
}
