// Attacks source placement with two lines in a row, built the way the service transcribes (council round 6 follow-up,
// R6B-SOURCE): line A then line B after a gap; each session sends a piece on a 1 s tick holding the words that ended at
// least `delay` before it (the recordings: pieces about once a second, a line's last words 0.52-1.88 s after it ended).
//   sh Modules/LiveInterpreter/tests/swift/sourceattack/run.sh [--verbose] [--stall]
// Varied: the gap (200, 300, 600, 1000, 1500 ms; voice activity joins lines under 600 ms, so the first two exist only
// when lines are made another way), the languages of A and B, whether A's sentence ended, A and B short (a reaction) or
// long, A heard by no session (an untranscribed reaction), B's first word written in lower case as if it continued A
// (the transcriber does this: " One," then " he says"), the tick's phase and the delay. A word is misplaced when it ends
// on the other line. Prints, per family of cases, how many cases put every word right, and the words misplaced.
import Foundation

let verbose = CommandLine.arguments.contains("--verbose")
struct Word { let text: String; let endMs: Double; let line: Int }
struct Case { let name: String; let family: String; let aStart: Double; let aEnd: Double; let bStart: Double; let bEnd: Double; let words: [Word]; let aHeard: Bool }

func words(_ language: String, count: Int, from start: Double, to end: Double, line: Int, ended: Bool, lowerFirst: Bool) -> [Word] {
  let english = ["Can", "you", "pass", "the", "salt", "please", "we", "should", "call", "him", "tomorrow", "morning"]
  let chinese = Array("我们明天早上一起去超市买菜")
  let step = (end - start) / Double(count)
  return (0..<count).map { k in
    var text: String
    if language == "en" {
      text = " " + english[(k + line * 5) % english.count].lowercased()
      if k == 0 && !lowerFirst { text = " " + english[(k + line * 5) % english.count].capitalized }
      if k == count - 1 && ended { text += "." }
    } else {
      text = String(chinese[(k + line * 5) % chinese.count])
      if k == count - 1 && ended { text += "。" }
    }
    return Word(text: text, endMs: start + step * Double(k + 1), line: line)
  }
}

var cases: [Case] = []
for gap in [200.0, 300, 600, 1000, 1500] {
  for (aLanguage, bLanguage) in [("en", "en"), ("en", "zh"), ("zh", "en"), ("zh", "zh")] {
    for aEnded in [true, false] {
      for (aLength, bLength) in [(1, 6), (6, 1), (6, 6), (1, 1)] {
        for aHeard in [true, false] where aHeard || aLength == 1 {
          for lowerFirst in [false, true] where !lowerFirst || (bLanguage == "en" && !aEnded) {
            let aStart = 1000.0
            let aEnd = aStart + Double(aLength) * (aLanguage == "en" ? 330 : 250) + 120
            let bStart = aEnd + gap
            let bEnd = bStart + Double(bLength) * (bLanguage == "en" ? 330 : 250) + 120
            let a = aHeard ? words(aLanguage, count: aLength, from: aStart, to: aEnd, line: 0, ended: aEnded, lowerFirst: false) : []
            let b = words(bLanguage, count: bLength, from: bStart, to: bEnd, line: 1, ended: true, lowerFirst: lowerFirst)
            let family = "gap \(Int(gap)) ms"
            let name = "\(family), \(aLanguage)\(aLength)\(aEnded ? "." : "")\(aHeard ? "" : " unheard") then \(bLanguage)\(bLength)\(lowerFirst ? " lower" : "")"
            cases.append(Case(name: name, family: family, aStart: aStart, aEnd: aEnd, bStart: bStart, bEnd: bEnd, words: a + b, aHeard: aHeard))
          }
        }
      }
    }
  }
}

// The delay from a word's end to the first tick that can carry it. With ticks 1 s apart a line's last words then arrive
// delay to delay + 1 s after it ends: 520-900 ms matches the recordings (0.52-1.88 s); `--stall` adds 1400 ms (up to 2.4 s,
// beyond every recording but the stalled one).
let delays: [Double] = CommandLine.arguments.contains("--stall") ? [1400] : [520, 700, 900]
var byFamily: [String: (cases: Int, right: Int, misplaced: Int, words: Int)] = [:]
var worst: [String] = []
for scenario in cases {
  for phase in stride(from: 0.0, to: 1000, by: 100) {
    for delay in delays {
      let tracker = UtteranceTracker(runId: "a")
      var events: [(at: Double, kind: Int, text: String)] = [] // 0 start A, 1 end A, 2 start B, 3 end B, 4 piece
      events.append((scenario.aStart + 30, 0, ""))
      // Voice activity reports an end 600 ms after the last voiced frame; lines closer than that are made another way, with
      // the first line's end known before the next one starts.
      events.append((scenario.aEnd + min(600, scenario.bStart - scenario.aEnd - 10), 1, ""))
      events.append((scenario.bStart + 30, 2, ""))
      events.append((scenario.bEnd + 600, 3, ""))
      var sent = 0
      var tick = phase
      var pieces: [(at: Double, words: [Word])] = []
      while sent < scenario.words.count {
        let ready = scenario.words[sent...].prefix { $0.endMs <= tick - delay }
        if !ready.isEmpty { pieces.append((tick, Array(ready))); sent += ready.count }
        tick += 1000
      }
      for piece in pieces { events.append((piece.at, 4, piece.words.map(\.text).joined())) }
      events.sort { $0.at < $1.at || ($0.at == $1.at && $0.kind < $1.kind) }
      var ids: [String] = []
      var clock = 0.0
      for event in events {
        while clock + 100 <= event.at { clock += 100; _ = tracker.tick(nowMs: clock) }
        switch event.kind {
        case 0: ids.append(tracker.speechStarted(atMs: scenario.aStart, sentAtMs: scenario.aStart + 40, sample: Int64(scenario.aStart * 16)).id)
        case 1: tracker.speechEnded(atMs: scenario.aEnd, sample: Int64(scenario.aEnd * 16))
        case 2: ids.append(tracker.speechStarted(atMs: scenario.bStart, sentAtMs: scenario.bStart + 40, sample: Int64(scenario.bStart * 16)).id)
        case 3: tracker.speechEnded(atMs: scenario.bEnd, sample: Int64(scenario.bEnd * 16))
        default:
          let language = SpokenLanguage.family(of: event.text) == "zh" ? "zh-Hans" : "en"
          _ = tracker.source(text: event.text, language: language, sessionTarget: "en", atMs: event.at)
          _ = tracker.source(text: event.text, language: language, sessionTarget: "zh-Hans", atMs: event.at + 25)
        }
      }
      for _ in 0..<80 { clock += 100; _ = tracker.tick(nowMs: clock) }
      // Each word's line: the line whose `en` transcript holds it, in order.
      let texts = ids.map { id in tracker.utterance(id: id)?.sourceBySession["en"] ?? "" }
      var misplaced = 0
      var cursor = [0, 0]
      for word in scenario.words {
        let trimmed = word.text.trimmingCharacters(in: .whitespaces)
        let own = texts.indices.contains(word.line) ? texts[word.line] : ""
        if let range = own.range(of: trimmed, range: own.index(own.startIndex, offsetBy: min(cursor[word.line], own.count))..<own.endIndex) {
          cursor[word.line] = own.distance(from: own.startIndex, to: range.upperBound)
        } else {
          misplaced += 1
        }
      }
      var tally = byFamily[scenario.family] ?? (0, 0, 0, 0)
      tally.cases += 1
      tally.right += misplaced == 0 ? 1 : 0
      tally.misplaced += misplaced
      tally.words += scenario.words.count
      byFamily[scenario.family] = tally
      if misplaced > 0 && verbose {
        worst.append("\(scenario.name), phase \(Int(phase)), delay \(Int(delay)): \(misplaced) misplaced; A \(texts.first.debugDescription) B \(texts.last.debugDescription)")
      }
    }
  }
}
var total = (cases: 0, right: 0, misplaced: 0, words: 0)
for family in byFamily.keys.sorted(by: { Int($0.split(separator: " ")[1])! < Int($1.split(separator: " ")[1])! }) {
  let tally = byFamily[family]!
  total = (total.cases + tally.cases, total.right + tally.right, total.misplaced + tally.misplaced, total.words + tally.words)
  print("\(family): \(tally.right) of \(tally.cases) cases every word right; \(tally.misplaced) of \(tally.words) words misplaced")
}
print("all: \(total.right) of \(total.cases) cases every word right; \(total.misplaced) of \(total.words) words misplaced")
if verbose { worst.forEach { print("  \($0)") } }
