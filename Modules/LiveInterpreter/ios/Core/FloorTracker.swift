import Foundation

/// Tells a short reaction ("yeah", 对对对, "no way") from a real turn, by behaviour only, never from
/// a list of words (docs/design/calm-transcript.md 11.11, signals S1–S5).
///
/// The engine has one microphone, so a reaction said over someone else's speech is part of the same
/// voice-activity utterance. What separates the two people is the script of the input transcript:
/// both sessions transcribe everything, each language in its own script (tools/live-probe,
/// ack-* clips). So the unit is a *run*: consecutive transcript text in one script.
///
/// Every time is when the text arrived (transcripts come about once a second, 0.8–1.6 s after the
/// words), except `lastSpeechMs`, which is microphone voice activity. Thresholds are in
/// `ReactionSettings`; they are on the arrival clock, so `gapMs` and `resumeMs` include the ~1 s
/// cadence of transcript batches.
struct ReactionSettings: Equatable {
  /// S2: at most this long (estimated from text and arrival span) …
  var maxSpeechMs = 1200.0
  /// … and at most this many Han characters (Chinese) or words (English).
  var maxZh = 4
  var maxEn = 4
  /// S3: it started at most this long after the turn-holder's last words arrived. Measured: a
  /// "hundred percent" said 150 ms after the speaker's sentence arrived 2.05 s after that sentence's
  /// last piece (batches are about a second apart and uneven).
  var gapMs = 2500.0
  /// S4: the turn-holder's next words arrived at most this long after it.
  var resumeMs = 1500.0
  /// A real turn sooner: the microphone has been silent this long since the run ended (nobody went on).
  var silenceMs = 700.0
  /// Text in one script with a pause this long inside it is two runs (a new turn).
  var splitGapMs = 2500.0
  /// How long after the words their transcript arrives (UtteranceTracker.sourceLagMs).
  var sourceLagMs = 900.0
  /// Rough speaking time per unit, to estimate a run's length when its text arrived in one batch.
  var msPerWord = 300.0
  var msPerHan = 220.0

  static let standard = ReactionSettings()
}

/// The behaviour signals of one run said by the side not holding the turn, and the decision.
struct ReactionSignals: Equatable {
  /// `embedded`: a word or name inside the speaker's own sentence ("明天去Costco", "pass the 酱油"):
  /// it came mid-clause, with no punctuation before it, so it is theirs, not the listener's.
  enum Decision: Equatable { case pending, reaction, turn, embedded }

  let session: String
  let utteranceId: String
  let family: String
  let text: String
  let holderFamily: String
  let startMs: Double
  let endMs: Double
  let speechMs: Double
  let units: Int
  let isShort: Bool
  let overlapsHolder: Bool
  let holderResumed: Bool
  let afterQuestion: Bool
  let decision: Decision
  /// The run itself asks for something (a question word, a choice, a yes/no question with content of its own:
  /// `LineForm.asks`). An echo question ("Really?", 是吗？) does not: it is decided by behaviour.
  var asksQuestion = false
}

final class FloorTracker {
  struct Run: Equatable {
    var family: String
    var text: String
    var units: Int
    var startMs: Double
    var endMs: Double
    var utteranceId: String
  }

  static let keepMs = 30_000.0
  var settings: ReactionSettings
  private(set) var runsBySession: [String: [Run]] = [:]
  /// Reaction and turn are final: later clock or speech never re-decide a run (keyed by session and start).
  private var finals: [String: ReactionSignals.Decision] = [:]

  init(settings: ReactionSettings = .standard) {
    self.settings = settings
  }

  /// One input-transcript piece from one session.
  func source(session: String, text: String, atMs: Double, utteranceId: String) {
    var runs = runsBySession[session] ?? []
    let pieces = ScriptRuns.split(text)
    if pieces.isEmpty, !runs.isEmpty {
      runs[runs.count - 1].text += text
    }
    for piece in pieces {
      if var last = runs.last, last.family == piece.family, atMs - last.endMs <= settings.splitGapMs {
        last.text += piece.text
        last.units += piece.units
        last.endMs = atMs
        runs[runs.count - 1] = last
      } else {
        runs.append(Run(family: piece.family, text: piece.text, units: piece.units, startMs: atMs, endMs: atMs, utteranceId: utteranceId))
      }
    }
    runs.removeAll { atMs - $0.endMs > Self.keepMs }
    runsBySession[session] = runs
    if finals.count > 256 { finals.removeAll() }
  }

  /// The language of whoever holds the turn now (the latest run that is not a reaction), if known.
  func holderFamily(nowMs: Double, lastSpeechMs: Double, speechKnownSinceMs: Double) -> String? {
    var newest: (Double, String)?
    for (session, runs) in runsBySession {
      if let holder = classify(session: session, runs: runs, nowMs: nowMs, lastSpeechMs: lastSpeechMs, speechKnownSinceMs: speechKnownSinceMs).holder,
         newest == nil || holder.endMs > newest!.0 {
        newest = (holder.endMs, holder.family)
      }
    }
    return newest?.1
  }

  /// Signals for every run said by the side not holding the turn, per session.
  /// `speechKnownSinceMs`: voice activity is trustworthy after this time (it is frozen while the
  /// loudspeaker plays); the silence rule only applies to runs that ended after it.
  func signals(nowMs: Double, lastSpeechMs: Double, speechKnownSinceMs: Double) -> [ReactionSignals] {
    runsBySession.keys.sorted().flatMap { session in
      classify(session: session, runs: runsBySession[session] ?? [], nowMs: nowMs, lastSpeechMs: lastSpeechMs, speechKnownSinceMs: speechKnownSinceMs).signals
    }
  }

  private func classify(session: String, runs: [Run], nowMs: Double, lastSpeechMs: Double, speechKnownSinceMs: Double) -> (signals: [ReactionSignals], holder: Run?) {
    var holder: Run?
    var signals: [ReactionSignals] = []
    for (index, run) in runs.enumerated() {
      guard let current = holder, current.family != run.family else {
        holder = run
        continue
      }
      let perUnit = run.family == "zh" ? settings.msPerHan : settings.msPerWord
      let speechMs = max(run.endMs - run.startMs, Double(run.units) * perUnit)
      let limit = run.family == "zh" ? settings.maxZh : settings.maxEn
      let isShort = run.units <= limit && speechMs <= settings.maxSpeechMs
      let overlaps = run.startMs - current.endMs <= settings.gapMs
      let afterQuestion = Self.isQuestion(current.text)
      // The line's own form, the same rule as the learning core's (LineForm): asks for or gives something → a turn.
      let form = LineForm(run.text, family: run.family)
      let asksQuestion = form.asks
      var resumed = false
      var decision: ReactionSignals.Decision
      let key = "\(session)|\(run.family)|\(Int(run.startMs))"
      if !isShort || !overlaps || afterQuestion {
        decision = .turn
      } else if !Self.endsClause(current.text) {
        decision = .embedded
      } else if form.turn {
        // 多少钱 / "What time?" / "the blue one" in a pause: someone asks for or gives something, and the
        // speaker must hear it, whatever they do next. An echo question ("Really?", 是吗？) is not decided
        // here: the speaker going on makes it a reaction, the speaker stopping makes it a turn.
        decision = .turn
      } else if index + 1 < runs.count {
        resumed = runs[index + 1].startMs - run.endMs <= settings.resumeMs
        decision = resumed ? .reaction : .turn
      } else if nowMs - run.endMs > settings.resumeMs {
        decision = .turn
      } else {
        // Nobody went on after it: the words ended about `sourceLagMs` before they arrived.
        let saidEnd = run.endMs - settings.sourceLagMs
        let quietSince = max(lastSpeechMs, saidEnd)
        let silent = saidEnd >= speechKnownSinceMs && lastSpeechMs <= saidEnd + 300 && nowMs - quietSince >= settings.silenceMs
        decision = silent ? .turn : .pending
      }
      if index + 1 < runs.count { resumed = runs[index + 1].startMs - run.endMs <= settings.resumeMs }
      if let final = finals[key] {
        decision = final
      } else if decision == .reaction || decision == .turn {
        finals[key] = decision
      }
      signals.append(ReactionSignals(
        session: session, utteranceId: run.utteranceId, family: run.family, text: run.text.trimmingCharacters(in: .whitespaces),
        holderFamily: current.family, startMs: run.startMs, endMs: run.endMs, speechMs: speechMs, units: run.units,
        isShort: isShort, overlapsHolder: overlaps, holderResumed: resumed, afterQuestion: afterQuestion, decision: decision,
        asksQuestion: asksQuestion))
      if decision == .turn { holder = run }
    }
    return (signals, holder)
  }

  /// The turn-holder's words before it end a clause or sentence (punctuation is the transcript's
  /// own pause marking). A reaction comes at such a pause; an embedded word comes mid-clause.
  static func endsClause(_ text: String) -> Bool {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let last = trimmed.last else { return true }
    return "。.!！?？，,;；:：…、".contains(last)
  }

  /// S5: the turn-holder's words end in a question mark, or in the question particle 吗 or 呢
  /// (grammar, not a list of reactions).
  static func isQuestion(_ text: String) -> Bool {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines.union(CharacterSet(charactersIn: "\"'”’」")))
    guard let last = trimmed.last else { return false }
    if last == "?" || last == "？" { return true }
    let withoutStop = trimmed.trimmingCharacters(in: CharacterSet(charactersIn: "。.，,！!"))
    return withoutStop.hasSuffix("吗") || withoutStop.hasSuffix("呢") || withoutStop.hasSuffix("吧？")
  }
}

/// One reaction across both sessions: both transcribe the same speech, and either may miss it
/// (measured: one session dropped 对对对, the other dropped 饺子). Ids stay stable, and the first
/// final decision sticks, so the voice and the screen never see it change.
final class ReactionBook {
  struct Entry: Equatable {
    let id: String
    var signals: ReactionSignals
    var decision: ReactionSignals.Decision
    var voice: Voice
    var heldMs: Double
    var changed: Bool
  }

  enum Voice: Equatable { case none, held, dropped, released }

  static let matchMs = 1200.0
  static let keepMs = 60_000.0
  private var counter = 0
  private let prefix: String
  private(set) var entries: [Entry] = []

  init(prefix: String) {
    self.prefix = prefix
  }

  /// Folds new signals in. A run counts as a turn if any session says so; else a reaction; else embedded.
  func update(_ signals: [ReactionSignals], nowMs: Double) {
    for signal in signals {
      if let index = entries.firstIndex(where: { $0.signals.family == signal.family && abs($0.signals.startMs - signal.startMs) <= Self.matchMs }) {
        var entry = entries[index]
        let merged = Self.merge(entry.signals, signal)
        if merged != entry.signals { entry.signals = merged; entry.changed = true }
        // Reaction and turn are final; an embedded word can still grow into a turn.
        if entry.decision == .pending || entry.decision == .embedded, merged.decision != entry.decision, merged.decision != .pending {
          entry.decision = merged.decision
          entry.changed = true
        }
        entries[index] = entry
      } else {
        counter += 1
        entries.append(Entry(id: "\(prefix)-r\(counter)", signals: signal, decision: signal.decision, voice: .none, heldMs: 0, changed: true))
      }
    }
    entries.removeAll { nowMs - $0.signals.endMs > Self.keepMs }
  }

  private static func merge(_ a: ReactionSignals, _ b: ReactionSignals) -> ReactionSignals {
    let decision: ReactionSignals.Decision = a.decision == .turn || b.decision == .turn ? .turn
      : a.decision == .reaction || b.decision == .reaction ? .reaction
      : a.decision == .embedded || b.decision == .embedded ? .embedded : .pending
    let richer = b.units > a.units || (b.units == a.units && b.endMs > a.endMs) ? b : a
    return ReactionSignals(
      session: richer.session, utteranceId: a.utteranceId.isEmpty ? b.utteranceId : a.utteranceId, family: a.family,
      text: richer.text, holderFamily: richer.holderFamily, startMs: min(a.startMs, b.startMs), endMs: max(a.endMs, b.endMs),
      speechMs: max(a.speechMs, b.speechMs), units: max(a.units, b.units), isShort: a.isShort && b.isShort,
      overlapsHolder: a.overlapsHolder || b.overlapsHolder, holderResumed: a.holderResumed || b.holderResumed,
      afterQuestion: a.afterQuestion || b.afterQuestion, decision: decision, asksQuestion: a.asksQuestion || b.asksQuestion)
  }

  func entry(id: String) -> Entry? {
    entries.first { $0.id == id }
  }

  func setVoice(id: String, _ voice: Voice, heldMs: Double) {
    guard let index = entries.firstIndex(where: { $0.id == id }) else { return }
    entries[index].voice = voice
    entries[index].heldMs = heldMs
    entries[index].changed = true
  }

  /// A pending reaction in another language than `family`, the one a voice of that language would be translating.
  func pending(otherThan family: String) -> Entry? {
    entries.last { $0.decision == .pending && $0.signals.family != family }
  }

  /// A reaction whose translation has not been heard or dropped yet, said within `withinMs`.
  func unvoicedReaction(otherThan family: String, nowMs: Double, withinMs: Double) -> Entry? {
    entries.last { $0.decision == .reaction && $0.voice == .none && $0.signals.family != family && nowMs - $0.signals.endMs <= withinMs }
  }

  /// Entries changed since the last call.
  func takeChanged() -> [Entry] {
    var changed: [Entry] = []
    for index in entries.indices where entries[index].changed {
      changed.append(entries[index])
      entries[index].changed = false
    }
    return changed
  }
}
