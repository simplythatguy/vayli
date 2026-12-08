import Foundation

/// Replays the constructed conversations of tests/fixtures/conversations.tsv (written by tests/conversations.ts)
/// through the UtteranceTracker and judges every line (council round 5, A-1): a line outside the event's `touched`
/// lines must end with exactly its own translation (none for a line the model skipped); a touched line may end with
/// its own translation, part of it, or none, never another line's text.
struct ConversationResult {
  let name: String
  /// Per line: what it should show, what it shows, and whether that is allowed.
  let lines: [(expected: String, shown: String, ok: Bool, touched: Bool)]
  var failed: [Int] { lines.indices.filter { !lines[$0].ok } }
}

func replayConversations(path: String) throws -> [ConversationResult] {
  var conversations: [(name: String, touched: Set<Int>, skipped: Set<Int>, lines: [String], steps: [[String]])] = []
  for row in try String(contentsOfFile: path, encoding: .utf8).split(separator: "\n", omittingEmptySubsequences: true) {
    let cells = row.split(separator: "\t", omittingEmptySubsequences: false).map(String.init)
    let numbers = { (cell: String) in Set(cell.split(separator: ",").compactMap { Int($0) }) }
    switch cells[0] {
    case "conversation": conversations.append((cells[1], numbers(cells[2]), numbers(cells[3]), [], []))
    case "line": conversations[conversations.count - 1].lines.append(cells[2])
    default: conversations[conversations.count - 1].steps.append(Array(cells.dropFirst()))
    }
  }
  return conversations.map { conversation in
    let tracker = UtteranceTracker(runId: "c")
    var ids: [Int: String] = [:]
    var clock = -100.0
    func tick(until at: Double) {
      while clock + 100 <= at { clock += 100; _ = tracker.tick(nowMs: clock) }
    }
    for step in conversation.steps {
      let at = Double(step[0])!, kind = step[1], session = step[2], language = step[3], connection = Int(step[4])!, text = step[6]
      tick(until: at)
      switch kind {
      case "start": ids[Int(step[5])!] = tracker.speechStarted(atMs: at, sentAtMs: at + 40, sample: Int64(at * 16)).id
      case "end": tracker.speechEnded(atMs: at, sample: Int64(at * 16))
      case "source": _ = tracker.source(text: text, language: language, sessionTarget: session, atMs: at, connection: connection)
      default: _ = tracker.translation(text: text, language: session, sessionTarget: session, atMs: at, connection: connection)
      }
    }
    tick(until: clock + 60_000)
    let lines = conversation.lines.enumerated().map { index, translation -> (String, String, Bool, Bool) in
      let own = conversation.skipped.contains(index) ? "" : translation
      let shown = ids[index].flatMap { tracker.utterance(id: $0)?.translation } ?? ""
      let touched = conversation.touched.contains(index)
      let ok = touched ? (shown.isEmpty || (!own.isEmpty && own.contains(shown))) : shown == own
      return (own, shown, ok, touched)
    }
    return ConversationResult(name: conversation.name, lines: lines)
  }
}
