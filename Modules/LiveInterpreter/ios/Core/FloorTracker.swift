import Foundation

/// Tells a short reaction ("yeah", 对对对, "no way") from a real turn, by behaviour and the line's own
/// form, never from a list of reactions (docs/design/calm-transcript.md 11.11, signals S1–S7). The engine
/// finalises a reaction only where the learning core would with no meaning check (a reaction by its form,
/// or an echo question); a short line with content of its own is a `candidate` the core decides.
///
/// The engine has one microphone, so a reaction said over someone else's speech is part of the same
/// voice-activity utterance. What separates the two people is the script of the input transcript:
/// both sessions transcribe everything, each language in its own script (tools/live-probe,
/// ack-* clips). So the unit is a *run*: consecutive transcript text in one script.
///
/// Speaker recognition adds a second boundary: where two utterances have sure, different voices
/// (`voice(utteranceId:speakerId:)`), text in the same script is two runs, so a roommate reacting in
/// English while the owner speaks English, or the owner reacting in Chinese inside a roommate's
/// Chinese, is judged by the same signals. A voice is only known per utterance, at its end, and only
/// from 0.6 s of speech, so this catches a reaction said in a pause of its own, not one said over the
/// speaker. An unsure voice adds no boundary: its words stay with the run they arrived in (never
/// swallowed). Runs are rebuilt from the pieces at every call, so a voice decided late still splits.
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
  /// How long after the words their transcript arrives: a line's last words came 0.52-1.88 s after its speech ended,
  /// median 1.0-1.1 s (`tests/swift/sourcelag`).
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
  /// `candidate`: behaviour says reaction (short, inside the speaker's speech, and they went on), but the line is no
  /// reaction by its own form (`LineForm.reacts`, `echo`): "her phone died", 外卖到了. The engine cannot be sure, so it
  /// never finalises it: the app's core decides it (a meaning check, or a turn when there is none: rule S7 in
  /// src/core/ack.ts), and its voice waits for that answer (`VoiceGuard.resolve`, at most `appCapMs`). Sent to JS as
  /// `reaction`.
  enum Decision: Equatable { case pending, reaction, candidate, turn, embedded }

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
    /// The sure voice of its utterances, when known.
    var voice: String? = nil
  }

  /// One input piece in one script; `family` empty for text with no script (punctuation), which joins the run before it.
  private struct Piece {
    let family: String
    let text: String
    let units: Int
    let atMs: Double
    let utteranceId: String
  }

  static let keepMs = 30_000.0
  var settings: ReactionSettings
  private var piecesBySession: [String: [Piece]] = [:]
  /// Sure voices by utterance (a confirmed speaker matched surely).
  private var voices: [String: String] = [:]
  private var voiceOrder: [String] = []
  /// Reaction and turn are final: later clock or speech never re-decide a run (keyed by session and start).
  private var finals: [String: ReactionSignals.Decision] = [:]

  init(settings: ReactionSettings = .standard) {
    self.settings = settings
  }

  /// One input-transcript piece from one session.
  func source(session: String, text: String, atMs: Double, utteranceId: String) {
    var pieces = piecesBySession[session] ?? []
    let split = ScriptRuns.split(text)
    if split.isEmpty {
      pieces.append(Piece(family: "", text: text, units: 0, atMs: atMs, utteranceId: utteranceId))
    }
    for piece in split {
      pieces.append(Piece(family: piece.family, text: piece.text, units: piece.units, atMs: atMs, utteranceId: utteranceId))
    }
    pieces.removeAll { atMs - $0.atMs > Self.keepMs }
    piecesBySession[session] = pieces
    if finals.count > 256 { finals.removeAll() }
  }

  /// The utterance's voice: a sure speaker, or nil when unsure (no boundary).
  func voice(utteranceId: String, speakerId: String?) {
    if voices[utteranceId] == nil { voiceOrder.append(utteranceId) }
    voices[utteranceId] = speakerId
    if voiceOrder.count > 200 { voices[voiceOrder.removeFirst()] = nil }
  }

  /// The runs of each session as known now.
  var runsBySession: [String: [Run]] {
    piecesBySession.mapValues(runs)
  }

  private func runs(_ pieces: [Piece]) -> [Run] {
    var runs: [Run] = []
    for piece in pieces {
      if piece.family.isEmpty {
        if !runs.isEmpty { runs[runs.count - 1].text += piece.text }
        continue
      }
      let voice = voices[piece.utteranceId]
      if var last = runs.last, last.family == piece.family, piece.atMs - last.endMs <= settings.splitGapMs,
         voice == nil || last.voice == nil || voice == last.voice {
        last.text += piece.text
        last.units += piece.units
        last.endMs = piece.atMs
        last.voice = last.voice ?? voice
        runs[runs.count - 1] = last
      } else {
        runs.append(Run(family: piece.family, text: piece.text, units: piece.units, startMs: piece.atMs, endMs: piece.atMs, utteranceId: piece.utteranceId, voice: voice))
      }
    }
    return runs
  }

  /// Another person than the holder: another script, or another sure voice.
  private static func otherSide(_ holder: Run, _ run: Run) -> Bool {
    if holder.family != run.family { return true }
    guard let a = holder.voice, let b = run.voice else { return false }
    return a != b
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
    let all = runsBySession
    return all.keys.sorted().flatMap { session in
      classify(session: session, runs: all[session] ?? [], nowMs: nowMs, lastSpeechMs: lastSpeechMs, speechKnownSinceMs: speechKnownSinceMs).signals
    }
  }

  private func classify(session: String, runs: [Run], nowMs: Double, lastSpeechMs: Double, speechKnownSinceMs: Double) -> (signals: [ReactionSignals], holder: Run?) {
    var holder: Run?
    var signals: [ReactionSignals] = []
    for (index, run) in runs.enumerated() {
      guard let current = holder, Self.otherSide(current, run) else {
        holder = run
        continue
      }
      // Another sure voice in the same script is another person: never a word inside the holder's sentence.
      let sameScript = current.family == run.family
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
      } else if !sameScript, !Self.endsClause(current.text) {
        decision = .embedded
      } else if form.turn {
        // 多少钱 / "What time?" / "the blue one" in a pause: someone asks for or gives something, and the
        // speaker must hear it, whatever they do next. An echo question ("Really?", 是吗？) is not decided
        // here: the speaker going on makes it a reaction, the speaker stopping makes it a turn.
        decision = .turn
      } else if index + 1 < runs.count {
        resumed = runs[index + 1].startMs - run.endMs <= settings.resumeMs
        // Sure only when its form makes it a reaction, as the core decides with no meaning check (S7).
        decision = !resumed ? .turn : form.reacts || form.echo ? .reaction : .candidate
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
      } else if decision == .reaction || decision == .candidate || decision == .turn {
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

  /// Folds new signals in. A run counts as a turn if any session says so; else a candidate; else a reaction; else embedded.
  func update(_ signals: [ReactionSignals], nowMs: Double) {
    for signal in signals {
      if let index = entries.firstIndex(where: { $0.signals.family == signal.family && abs($0.signals.startMs - signal.startMs) <= Self.matchMs }) {
        var entry = entries[index]
        let merged = Self.merge(entry.signals, signal)
        if merged != entry.signals { entry.signals = merged; entry.changed = true }
        // Reaction and turn are final; an embedded word can still grow into a turn, and a reaction that another
        // session's reading makes a candidate is one (its voice, if not dropped yet, then waits for the app).
        let open = entry.decision == .pending || entry.decision == .embedded || (entry.decision == .reaction && merged.decision == .candidate)
        if open, merged.decision != entry.decision, merged.decision != .pending {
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
      : a.decision == .candidate || b.decision == .candidate ? .candidate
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
  /// Only one in another language than the holder's: a reaction in the holder's own language (told apart by voice)
  /// is translated by the same voice as the holder, in the same stream, so holding or dropping that voice would
  /// take the holder's translation with it. Such a reaction is decided for the screen only.
  func pending(otherThan family: String) -> Entry? {
    entries.last { $0.decision == .pending && $0.signals.family != family && $0.signals.family != $0.signals.holderFamily }
  }

  /// The newest run matching `match` whose translation has not been heard, held or dropped yet, said within `withinMs`
  /// (in another language than the holder's).
  func unvoiced(otherThan family: String, nowMs: Double, withinMs: Double, where match: (Entry) -> Bool) -> Entry? {
    entries.last { $0.voice == .none && $0.signals.family != family && $0.signals.family != $0.signals.holderFamily && nowMs - $0.signals.endMs <= withinMs && match($0) }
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
