// Replays recorded Live Translate runs (tools/live-probe/results/*.json) with their clip's speech times through the
// engine's UtteranceTracker, offline, and prints where every translation piece was placed and each line's final text.
//   sh Modules/LiveInterpreter/tests/swift/tracker/run.sh results/<run>.json clips/<clip>.json [--gap-ms 1000]
//     [--oracle tracker/oracle/<clip>.tsv] [--summary] [--parts] [--readbacks] [--lags]
// Speech starts and ends come from the engine's own voice activity (`VoiceActivity`, 600 ms hangover) run over the clip's
// audio (clips/<clip>.wav) in the engine's 40 ms chunks, as `LiveEngine` reports them; `--parts` uses the clip's parts
// instead (round 5's replay). Transcripts arrive as recorded.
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
let byParts = arguments.contains("--parts")
/// `--lags` (with `--parts` and `--oracle`): prints, per translation piece, how long after its line began it came, whether its
/// session had transcribed that line and the newer lines by then, for measuring which line a piece can translate.
let lagsMode = arguments.contains("--lags")
let run = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: arguments[1]))) as! [String: Any]
let clip = try JSONDecoder().decode(Clip.self, from: Data(contentsOf: URL(fileURLWithPath: arguments[2])))
let chunkMs = run["chunkMs"] as? Double ?? 40

/// `start` and `end` carry the speech time the engine stamps them with (they are processed at the item's own time).
enum Item { case start(Double), end(Double), input(String, String, String), output(String, String, String) }
var items: [(at: Double, item: Item)] = []
if byParts {
  for part in clip.parts {
    items.append((part.startMs, .start(part.startMs)))
    items.append((part.endMs, .end(part.endMs)))
  }
} else {
  let wav = URL(fileURLWithPath: arguments[2]).deletingPathExtension().appendingPathExtension("wav")
  let audio = try WavDecoder.decode(Data(contentsOf: wav))
  let vad = VoiceActivity()
  let rate = Double(audio.sampleRate)
  var at = 0
  while at < audio.samples.count {
    let chunk = Array(audio.samples[at..<min(at + 640, audio.samples.count)])
    for event in vad.process(chunk, startSample: Int64(at)) {
      switch event {
      // The engine learns of a start after `onsetFrames` voiced frames and of an end when the hangover has run; it stamps
      // each with its sample's time (the first voiced frame, the end of the last).
      case .onset(let sample): items.append((Double(sample) * 1000 / rate + Double(VoiceActivity.onsetFrames) * 10, .start(Double(sample) * 1000 / rate)))
      case .offset(let sample): items.append((Double(sample) * 1000 / rate + Double(VoiceActivity.hangoverFrames) * 10, .end(Double(sample) * 1000 / rate)))
      }
    }
    at += 640
  }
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
/// Per piece (same index as `pieces`): each line's index and start, and when its session's first source piece on it came.
var heardAt: [String: Double] = [:]
/// Per session: when each of its input pieces arrived.
var inputArrivals: [String: [Double]] = [:]
var pieceState: [[(line: Int, startMs: Double, heardMs: Double?)]] = []
/// Per piece (same index as `pieces`): whether its voice was let through (`lastTranslationUsable` right after it).
var pieceVoiced: [Bool] = []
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
  case .start(let ms): order.append(tracker.speechStarted(atMs: ms, sentAtMs: ms + 40, sample: Int64(ms * 16)).id)
  case .end(let ms): tracker.speechEnded(atMs: ms, sample: Int64(ms * 16))
  case .input(let session, let text, let language):
    // A source piece can decide a translation that waited for it.
    let before = snapshot()
    tracker.source(text: text, language: language, sessionTarget: session, atMs: at)
    attribute(since: before, atMs: at)
    inputArrivals[session, default: []].append(at)
    let placements = tracker.takeSourcePlacements()
    for placement in placements where heardAt["\(placement.session) \(placement.utteranceId)"] == nil {
      heardAt["\(placement.session) \(placement.utteranceId)"] = at
    }
    let placed = placements.map { "\($0.session == session ? "" : "held \($0.session) ")\(index($0.utteranceId)) \($0.text.debugDescription)" }.joined(separator: " + ")
    say(String(format: "%7.0f   source %@ %@ => %@", at, session, text.debugDescription, placed.isEmpty ? "held" : placed))
  case .output(let session, let text, let language):
    let before = snapshot()
    pieces.append((at, session, text, nil, nil))
    pieceState.append(order.enumerated().compactMap { index, id in
      tracker.utterance(id: id).map { (index + 1, $0.speechStartMs, heardAt["\(session) \(id)"]) }
    })
    _ = tracker.translation(text: text, language: language, sessionTarget: session, atMs: at)
    pieceVoiced.append(tracker.lastTranslationUsable)
    attribute(since: before, atMs: at)
    let grew = tracker.utterances.filter { $0.translation != (before[$0.id] ?? "") }.map { index($0.id) }
    say(String(format: "%7.0f %@ %@ -> %@", at, session, text.debugDescription, grew.isEmpty ? "-" : grew.joined(separator: ",")))
  }
}
tick(until: clock + 60_000)
for utterance in tracker.utterances {
  say("\(index(utterance.id)) \(Int(utterance.speechStartMs))-\(utterance.speechEndMs.map { String(Int($0)) } ?? "?") source: \(utterance.source.debugDescription)\n   translation: \(utterance.translation.debugDescription)")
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
  if arguments.contains("--readbacks") {
    // Where every piece labelled as a possible read-back ended up: on no line (silenced or dropped), or on which line; and
    // whether its voice was heard.
    for (k, piece) in pieces.enumerated() where label(piece).readBack {
      print(String(format: "readback %@ %@ %.0f %@ -> %@ voice %@", URL(fileURLWithPath: arguments[2]).deletingPathExtension().lastPathComponent,
                   piece.session, piece.at, piece.text.debugDescription, piece.placedOn.map(index) ?? "none", pieceVoiced[k] ? "heard" : "silenced"))
    }
  }
  if lagsMode {
    // One row per piece labelled for lines (not a read-back): its lines; for the first of them whether it is that line's
    // first piece of the session, the lag from the line's start and from the session's own first source piece on it; and
    // for the newest later line in a language the session translates that had begun: how long before, and whether the
    // session had transcribed it. Tab-separated, for `lags.ts`.
    var first: Set<String> = []
    let family = { (language: String) in language.hasPrefix("zh") ? "zh" : "en" }
    for (index, piece) in pieces.enumerated() {
      let found = label(piece)
      let state = pieceState[index]
      guard !found.readBack, let line = found.lines.min(), let own = state.first(where: { $0.line == line }) else { continue }
      let isFirst = first.insert("\(piece.session) \(line)").inserted
      let previous = pieces[..<index].last { $0.session == piece.session }
      let afterEnd = previous.map { UtteranceTracker.sentenceEnds.contains($0.text.trimmingCharacters(in: .whitespaces).last ?? " ") } ?? true
      let newer = state.filter { $0.line > found.lines.max()! && $0.startMs < piece.at && $0.line <= clip.parts.count
        && family(clip.parts[$0.line - 1].language) != family(piece.session) }.last
      print(["lag", URL(fileURLWithPath: arguments[2]).deletingPathExtension().lastPathComponent, piece.session,
             String(format: "%.0f", piece.at), found.lines.sorted().map(String.init).joined(separator: "/"), isFirst ? "first" : "more",
             String(format: "%.0f", piece.at - own.startMs), own.heardMs.map { String(format: "%.0f", piece.at - $0) } ?? "-",
             newer.map { String(format: "%.0f", piece.at - $0.startMs) } ?? "-", newer.map { $0.heardMs.map { _ in "heard" } ?? "unheard" } ?? "-",
             piece.text.debugDescription, afterEnd ? "after-end" : "mid", previous.map { String(format: "%.0f", piece.at - $0.at) } ?? "-",
             // The session's first input piece that can hold the line's first words (600 ms after it began, the measured
             // minimum is 647): how long before this piece it came (negative: the output came first).
             (inputArrivals[piece.session] ?? []).first { $0 >= own.startMs + UtteranceTracker.sourceHeadMinMs }.map { String(format: "%.0f", piece.at - $0) } ?? "none"].joined(separator: "\t"))
    }
  }
  // The clip parts each line covers: its own part when lines are the parts; else the parts its speech overlaps (voice
  // activity joins parts closer than its hangover), or the nearest part for a line made for text with no speech.
  let utterances = order.compactMap { tracker.utterance(id: $0) }
  var partsOf: [String: Set<Int>] = [:]
  for utterance in utterances {
    // A line discarded for having no text leaves its part with no line, not the next line on it.
    if byParts, let index = order.firstIndex(of: utterance.id) { partsOf[utterance.id] = [index + 1]; continue }
    let end = utterance.speechEndMs ?? max(utterance.speechStartMs + 300, utterance.sourceLastMs - 1000)
    let overlapping = clip.parts.indices.filter { clip.parts[$0].startMs < end && clip.parts[$0].endMs > utterance.speechStartMs }
    let nearest = clip.parts.indices.min { abs(clip.parts[$0].startMs - utterance.speechStartMs) < abs(clip.parts[$1].startMs - utterance.speechStartMs) }
    partsOf[utterance.id] = Set((overlapping.isEmpty ? nearest.map { [$0] } ?? [] : overlapping).map { $0 + 1 })
  }
  // Units: parts said in one line, and parts joined by `|` labels (one sentence said in two languages).
  let count = clip.parts.count
  var unit = Array(0...count)
  func root(_ part: Int) -> Int { unit[part] == part ? part : root(unit[part]) }
  func join(_ parts: [Int]) {
    let inRange = parts.filter { $0 >= 1 && $0 <= count }
    for part in inRange.dropFirst() where root(part) != root(inRange[0]) { unit[root(part)] = root(inRange[0]) }
  }
  for parts in partsOf.values { join(parts.sorted()) }
  for found in labels.values where found.joined { join(found.lines.sorted()) }
  let partsOfPiece = { (id: String?) -> Set<Int> in id.flatMap { partsOf[$0] } ?? [] }
  var own = 0, partial = 0, none = 0, wrong = 0
  var late = 0.0
  var rows: [String] = []
  for head in 1...count where root(head) == head {
    let members = Set((1...count).filter { root($0) == head })
    let lines = utterances.filter { !(partsOf[$0.id] ?? []).isDisjoint(with: members) }
    let mine = pieces.filter { !partsOfPiece($0.placedOn).isDisjoint(with: members) }
    let foreign = mine.filter { label($0).lines.isDisjoint(with: partsOfPiece($0.placedOn)) }
    let owed = pieces.filter { let found = label($0); return !found.readBack && !found.lines.isEmpty && found.lines.isSubset(of: members) }
    let placedOwed = owed.filter { !partsOfPiece($0.placedOn).isDisjoint(with: members) }
    let verdict: String
    if !foreign.isEmpty { wrong += 1; verdict = "wrong (\(foreign.map { $0.text.debugDescription }.joined(separator: " ")))" }
    else if owed.isEmpty { verdict = mine.isEmpty ? "nothing owed" : "own (optional)" }
    else if placedOwed.count == owed.count { own += 1; verdict = "own" }
    else if !mine.isEmpty { partial += 1; verdict = "partial (missing \(owed.filter { partsOfPiece($0.placedOn).isDisjoint(with: members) }.map { $0.text.debugDescription }.joined(separator: " ")))" }
    else { none += 1; verdict = "none" }
    rows.append("  parts \(members.sorted().map(String.init).joined(separator: "+")) on \(lines.map { index($0.id) }.joined(separator: ",")): \(verdict)")
  }
  for piece in pieces { if let placedAt = piece.placedAt { late = max(late, placedAt - piece.at) } }
  if !summaryOnly { rows.forEach { print($0) } }
  print("score: own \(own), partial \(partial), none \(none), wrong \(wrong); longest wait off screen \(Int(late)) ms")
}
