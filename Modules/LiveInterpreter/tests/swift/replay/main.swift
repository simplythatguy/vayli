// Replays recorded Live Translate sessions (tools/live-probe/results/*.json) through the engine's
// VoiceGuard, offline, to show what it would hold, drop and release on real model output.
//   sh Modules/LiveInterpreter/tests/swift/replay/run.sh results/<run>.json clips/<clip>.json [--gap-ms 1000] [--no-hold] [--no-repeats]
//     [--app silent|nocheck|check:<ms>]
// `--app` models the app's answer for a run the engine cannot finalise (`resolveReaction`): `silent` never answers
// (the voice plays at the 1.2 s cap); `nocheck` answers as the core does with no meaning check (rule S7: a candidate is
// no reaction by its form, so a turn) when the engine reports the candidate; `check:<ms>` sends the meaning check at
// the run's first report and answers `<ms>` later with what the clip says the line is (parts whose kind starts with
// `ack` are reactions, the rest turns), and not before the engine has reported the candidate.
import Foundation

struct Part: Decodable { let who: String; let language: String; let text: String; let startMs: Double; let endMs: Double; let kind: String }
enum AppModel { case none, silent, nocheck, check(Double) }
struct Clip: Decodable { let parts: [Part] }

let arguments = CommandLine.arguments
guard arguments.count >= 3 else {
  print("usage: replay <run.json> <clip.json> [--gap-ms 1000] [--no-hold] [--no-repeats]")
  exit(2)
}
let gapMs = arguments.firstIndex(of: "--gap-ms").map { Double(arguments[$0 + 1]) ?? 1000 } ?? 1000
let run = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: arguments[1]))) as! [String: Any]
let clip = try JSONDecoder().decode(Clip.self, from: Data(contentsOf: URL(fileURLWithPath: arguments[2])))
let chunkMs = run["chunkMs"] as? Double ?? 40
let app: AppModel = {
  guard let at = arguments.firstIndex(of: "--app"), at + 1 < arguments.count else { return .none }
  let value = arguments[at + 1]
  if value == "silent" { return .silent }
  if value == "nocheck" { return .nocheck }
  if value.hasPrefix("check:"), let ms = Double(value.dropFirst(6)) { return .check(ms) }
  print("unknown --app \(value)")
  exit(2)
}()

/// Letters and Han characters only, lowercased: to find the clip part a run's text came from.
func letters(_ text: String) -> String { String(text.lowercased().unicodeScalars.filter { CharacterSet.letters.contains($0) || CharacterSet.decimalDigits.contains($0) }.map(Character.init)) }
/// The clip part a run's text came from (by its letters; nil when none matches, such as 100% for "hundred percent").
func part(_ text: String) -> Part? {
  let key = letters(text)
  guard !key.isEmpty else { return nil }
  return clip.parts.first { let p = letters($0.text); return !p.isEmpty && (p.hasPrefix(key) || key.hasPrefix(p)) }
}
/// What the clip says a run is: a reaction (`ack-*` parts) or a turn. An unmatched run is answered as a turn.
func expectedReaction(_ text: String) -> Bool { part(text)?.kind.hasPrefix("ack") ?? false }
func label(_ text: String) -> String { part(text).map { $0.kind.hasPrefix("ack") ? "reaction" : "turn" } ?? "unmatched" }

/// The microphone's view: the latest moment anyone was speaking, up to `now` (clip clock).
func lastSpeech(_ now: Double) -> Double {
  clip.parts.filter { $0.startMs <= now }.map { min($0.endMs, now) }.max() ?? -1e9
}

enum Item { case input(String, String), output(String, String), audio(String, Double, Bool) }
var items: [(at: Double, item: Item)] = []
for session in run["events"] as! [[String: Any]] {
  let target = session["target"] as! String
  for event in session["events"] as! [[String: Any]] {
    let at = (event["t"] as! Double) - gapMs + chunkMs
    switch event["type"] as? String {
    case "transcript":
      let text = event["text"] as? String ?? ""
      if event["kind"] as? String == "input" { items.append((at, .input(target, text))) }
      if event["kind"] as? String == "output" { items.append((at, .output(target, text))) }
    case "audio":
      items.append((at, .audio(target, event["ms"] as? Double ?? 250, !(event["voiced"] is NSNull) && event["voiced"] != nil)))
    default: break
    }
  }
}
items.sort { $0.at < $1.at }

let guardian = VoiceGuard(holdsReactions: !arguments.contains("--no-hold"), dropsRepeats: !arguments.contains("--no-repeats"), prefix: "replay")
var played: [String: Double] = [:]
var released: [String: Double] = [:]
var addedDelays: [Double] = []
var log: [String] = []
var nextTick = 0.0
/// Per run: when the app first heard of it, when the engine reported it a candidate, and when the app answered.
var firstReport: [String: Double] = [:]
var candidateAt: [String: Double] = [:]
var answered: Set<String> = []
/// The app's answers due now (the engine applies one at once: `resolveReaction` re-runs the guard). True if any.
func answerApp(_ now: Double) -> Bool {
  var any = false
  for entry in guardian.book.entries where !answered.contains(entry.id) {
    let form = LineForm(entry.signals.text, family: entry.signals.family)
    if firstReport[entry.id] == nil { firstReport[entry.id] = now }
    if entry.decision == .candidate, candidateAt[entry.id] == nil { candidateAt[entry.id] = now }
    guard let reported = candidateAt[entry.id], !form.turn else { continue }
    let reaction = expectedReaction(entry.signals.text)
    switch app {
    case .none, .silent: continue
    case .nocheck:
      guardian.resolve(reactionId: entry.id, .turn)
    case .check(let ms):
      guard now >= max(reported, firstReport[entry.id]! + ms) else { continue }
      guardian.resolve(reactionId: entry.id, reaction ? .reaction : .turn)
    }
    answered.insert(entry.id)
    any = true
    if case .nocheck = app {
      log.append(String(format: "%6.0f  app answers turn (no check) for %@ \"%@\"", now, entry.id, entry.signals.text))
    } else {
      log.append(String(format: "%6.0f  app answers %@ for %@ \"%@\"", now, reaction ? "reaction" : "turn", entry.id, entry.signals.text))
    }
  }
  return any
}
func release(_ releases: [VoiceGuard.Release], _ now: Double) {
  for release in releases {
    let ms = release.chunks.reduce(0.0) { $0 + Double($1.pcm.count) / 24 }
    released[release.target, default: 0] += ms
    if let first = release.chunks.first(where: \.voiced) {
      addedDelays.append(now - first.receivedMs)
      log.append(String(format: "%6.0f  release %@ %.0f ms of audio (%@), waited %.0f ms", now, release.target, ms, release.reactionId, now - first.receivedMs))
    }
  }
}
func tick(_ now: Double) {
  release(guardian.update(nowMs: now, lastSpeechMs: lastSpeech(now), speechKnownSinceMs: -1e9), now)
  if answerApp(now) { release(guardian.update(nowMs: now, lastSpeechMs: lastSpeech(now), speechKnownSinceMs: -1e9), now) }
  for entry in guardian.book.takeChanged() where entry.decision != .pending || entry.voice != .none {
    let s = entry.signals
    log.append(String(format: "%6.0f  %@ \"%@\" (%@ inside %@) %@ voice %@ held %.0f; units %d, %.0f ms, overlaps %@, resumed %@, after question %@",
                      now, entry.id, s.text, s.family, s.holderFamily, "\(entry.decision)", "\(entry.voice)", entry.heldMs, s.units, s.speechMs,
                      s.overlapsHolder ? "yes" : "no", s.holderResumed ? "yes" : "no", s.afterQuestion ? "yes" : "no"))
  }
}
for (at, item) in items {
  while nextTick <= at { tick(nextTick); nextTick += 100 }
  switch item {
  case .input(let session, let text): guardian.input(session: session, text: text, atMs: at, utteranceId: "u")
  case .output(let target, let text): guardian.output(target: target, text: text, atMs: at)
  case .audio(let target, let ms, let voiced):
    let action = guardian.audio(target: target, pcm: [Int16](repeating: 0, count: Int(ms * 24)), voiced: voiced, receivedMs: at)
    if action == .play, voiced { played[target, default: 0] += ms }
    if voiced, action != .play { log.append(String(format: "%6.0f  %@ %@ chunk %@", at, "\(action)", target, action == .drop ? guardian.lastReason : "")) }
  }
}
for _ in 0..<60 { tick(nextTick); nextTick += 100 }
for line in log where !line.contains(" chunk") || arguments.contains("--chunks") { print(line) }
for target in Set(played.keys).union(released.keys).sorted() {
  print(String(format: "%@: played at once %.0f ms, held then released %.0f ms, dropped as reaction %.0f ms, dropped as repeat %.0f ms",
               target, played[target] ?? 0, released[target] ?? 0, guardian.reactionDroppedMs[target] ?? 0, guardian.repeatDroppedMs[target] ?? 0))
}
if !addedDelays.isEmpty { print("added delay per release: \(addedDelays.map { Int($0) })") }
// Every run that is not a turn from the start, as it ended: what the clip says it is, and what its voice did.
for entry in guardian.book.entries where entry.decision != .turn || entry.voice != .none {
  print(String(format: "run %@ \"%@\" (clip: %@): %@, voice %@, held %.0f ms", entry.id, entry.signals.text,
               label(entry.signals.text), "\(entry.decision)", "\(entry.voice)", entry.heldMs))
}
