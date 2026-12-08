import Foundation

/// Splits the continuous translation stream into utterances and assigns each transcript piece
/// and the first translated audio to the right one.
///
/// Live Translate sends no turn boundaries (measured: no turnComplete events), so utterances come
/// from microphone voice activity. Both sessions transcribe the speech; each one's text is kept and
/// `Utterance.sourceSession` picks which to show. Source text arrives about 1 s after the words,
/// translation text 1.5–2.5 s after. All times are monotonic milliseconds.
final class UtteranceTracker {
  static let sourceLagMs = 900.0
  static let translationLagMs = 1500.0
  static let sourceSettleMs = 1500.0
  static let translationSettleMs = 2500.0
  static let emptyDiscardMs = 4000.0
  /// Captions arrive about once a second while someone talks. With none for this long the
  /// utterance has ended, even if voice activity could not say so (it is frozen while the
  /// loudspeaker plays).
  static let captionSilenceEndMs = 3000.0
  static let retainedCount = 200
  /// The latest a session's first translation piece of a line came after its speech began: 6.8 s at most, p95 2.7 s,
  /// over 161 probe clips. Later than this, a line still waiting for its translation is overdue.
  static let firstTranslationMaxMs = 7000.0
  /// A translation is at most this many units (words, Han characters) per unit of its source, plus `lengthSlackUnits`:
  /// it held for every line and sentence pair of the probe runs (360) except a source misheard as Japanese kana, which
  /// has no units and is not judged by length.
  static let maxLengthRatio = 2.6
  static let lengthSlackUnits = 1.0
  /// A translation whose line the evidence does not yet decide waits for its first sentence end at most this long.
  static let undecidedHoldMs = 4000.0
  /// An utterance closed without a translation waits this long after its speech for a late one at most (measured: 24.3 s).
  static let lateTranslationMs = 45_000.0
  /// The earliest a translation of new speech has been measured to arrive (probe: ≥ 1.6 s).
  /// Voiced audio sooner than this after an utterance starts is still translating earlier words.
  static let minimumModelLatencyMs = 1200.0

  private let runId: String
  private var counter = 0
  private(set) var utterances: [Utterance] = []
  /// Utterances closed after waiting with no translation that a session still owes (it transcribed them in a
  /// language it translates): a late translation from that session still goes to them, in order.
  private var awaiting: Set<String> = []
  /// Per session: a translation whose line is not decided yet (a skipped line or a stalled connection), its text so far,
  /// and the lines it may belong to, oldest first.
  private var undecided: [String: (text: String, firstMs: Double, candidates: [String])] = [:]

  init(runId: String) {
    self.runId = runId
  }

  func utterance(id: String) -> Utterance? {
    utterances.first { $0.id == id }
  }

  @discardableResult
  func speechStarted(atMs: Double, sentAtMs: Double, sample: Int64) -> Utterance {
    counter += 1
    let utterance = Utterance(id: "\(runId)-\(counter)", speechStartMs: atMs, firstAudioSentMs: sentAtMs, startSample: sample)
    utterances.append(utterance)
    if utterances.count > Self.retainedCount { utterances.removeFirst(utterances.count - Self.retainedCount) }
    return utterance
  }

  func speechEnded(atMs: Double, sample: Int64) {
    guard let open = utterances.last(where: { $0.speechEndMs == nil }) else { return }
    open.speechEndMs = atMs
    open.endSample = sample
  }

  /// The id of the utterance the latest source piece went to.
  private(set) var lastSourceUtteranceId = ""

  /// `connection`: which of the session's connections transcribed it (they change at a rotation).
  func source(text raw: String, language: String, sessionTarget: String, atMs: Double, connection: Int = 0) -> TranscriptUpdate? {
    let text = TranscriptCleaner.clean(raw)
    guard !text.trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
    let open = utterances.filter { !$0.isSourceFinal }
    let target = open.last(where: { $0.speechStartMs <= atMs - Self.sourceLagMs }) ?? open.last ?? synthetic(atMs: atMs)
    lastSourceUtteranceId = target.id
    let shownBefore = target.source
    target.piecesBySession[sessionTarget, default: []].append((text, atMs))
    if !language.isEmpty { target.languageBySession[sessionTarget] = language }
    // The spoken language (`en`, `zh`, `zh-Hans`, `zh-Hant`), never a misheard language's label.
    let spoken = target.sourceLanguage
    if !spoken.isEmpty { target.language = spoken }
    // A translation taken before the spoken language was known, in that language, was a read-back.
    if !spoken.isEmpty, !target.translationSession.isEmpty, LanguageFamily.of(target.translationSession) == LanguageFamily.of(spoken) {
      target.translation = ""
      target.translationSession = ""
      target.translationLanguage = ""
    }
    target.sourceLastMs = atMs
    if target.source == shownBefore { return nil }
    return update(target, role: .source, isFinal: false, atMs: atMs)
  }

  /// Whether the latest translation piece was kept and its utterance's translation is usable (says
  /// something in the target's script). False: the piece was the session reading back the spoken
  /// language, the utterance already has the other session's translation, or the text so far is not in
  /// the target's script (a lone phonetic symbol). Its voice should not be heard.
  private(set) var lastTranslationUsable = true
  /// Translations placed on no line, and why the last piece was not placed (nil when it was): the engine logs both.
  private(set) var unplacedTranslations = 0
  private(set) var lastUnplaced: String?

  /// Per session: the utterance whose translation it is speaking (the last one it sent kept text for).
  private var voicing: [String: String] = [:]

  /// The utterance a session's audio belongs to now and how much of its translation text (UTF-16
  /// units of the trimmed text, as in the event) had arrived; nil before any kept text.
  func voicedText(sessionTarget: String) -> (utteranceId: String, textLength: Int)? {
    guard let id = voicing[sessionTarget], let utterance = utterance(id: id), utterance.isTranslationUsable else { return nil }
    let text = utterance.translation.trimmingCharacters(in: .whitespacesAndNewlines)
    return (id, text.utf16.count)
  }

  /// `connection`: which of the session's connections sent it. A piece that belongs to no open utterance (all closed,
  /// or only lines in the target's own language are open) is placed nowhere: it is not usable, and its voice is not heard.
  /// A piece whose line the evidence does not decide yet is held off screen (its voice is heard) until it does, or is
  /// placed nowhere (`translationTarget`).
  func translation(text raw: String, language: String, sessionTarget: String, atMs: Double, connection: Int = 0) -> [TranscriptUpdate] {
    let text = SpokenLanguage.cleanTranslation(raw)
    guard !text.isEmpty else { return [] }
    lastUnplaced = nil
    var updates: [TranscriptUpdate] = []
    if var held = undecided[sessionTarget] {
      held.text += text
      undecided[sessionTarget] = held
      lastTranslationUsable = true
      updates += decideUndecided(sessionTarget: sessionTarget, atMs: atMs, timedOut: false)
      return updates
    }
    switch translationTarget(text: text, sessionTarget: sessionTarget, atMs: atMs, closing: &updates) {
    case .none:
      lastTranslationUsable = false
      unplacedTranslations += 1
      lastUnplaced = "no open line in another language; voice silenced"
      return updates
    case .undecided(let candidates):
      undecided[sessionTarget] = (text, atMs, candidates.map(\.id))
      voicing[sessionTarget] = nil
      lastTranslationUsable = true
      updates += decideUndecided(sessionTarget: sessionTarget, atMs: atMs, timedOut: false)
      return updates
    case .line(let target):
      updates += place(text, on: target, sessionTarget: sessionTarget, firstMs: atMs, atMs: atMs)
      return updates
    }
  }

  /// Appends translation text to its utterance. One translation per utterance, into the language not spoken: text in the
  /// spoken language is a read-back, and a second session's text would mix two languages into one line.
  private func place(_ text: String, on target: Utterance, sessionTarget: String, firstMs: Double, atMs: Double) -> [TranscriptUpdate] {
    let readBack = target.spokenFamily == LanguageFamily.of(sessionTarget)
    let otherStream = !target.translationSession.isEmpty && target.translationSession != sessionTarget
    if readBack || otherStream {
      lastTranslationUsable = false
      return []
    }
    if target.translation.isEmpty {
      if target.isTranslationFinal, awaiting.remove(target.id) != nil { target.isTranslationFinal = false }
      target.translationFirstMs = firstMs
    }
    target.translation += text
    target.translationSession = sessionTarget
    target.translationLanguage = sessionTarget
    target.translationLastMs = atMs
    lastTranslationUsable = target.isTranslationUsable
    voicing[sessionTarget] = target.id
    return update(target, role: .translation, isFinal: false, atMs: atMs).map { [$0] } ?? []
  }

  /// Decides a held translation once its first sentence is complete (or it waited `undecidedHoldMs`): the one candidate
  /// its length and question marks fit gets it, and the older candidates are passed over; otherwise it is placed on no
  /// line (its voice was heard; the lines show no translation for it).
  private func decideUndecided(sessionTarget: String, atMs: Double, timedOut: Bool) -> [TranscriptUpdate] {
    guard let held = undecided[sessionTarget] else { return [] }
    let complete = held.text.contains { Self.sentenceEnds.contains($0) }
    guard complete || timedOut || atMs - held.firstMs >= Self.undecidedHoldMs else { return [] }
    undecided[sessionTarget] = nil
    let candidates = held.candidates.compactMap { utterance(id: $0) }.filter { $0.translation.isEmpty }
    var fitting = candidates.filter { fits($0, translation: held.text) }
    if Self.firstSentenceAsks(held.text) {
      let asking = fitting.filter { $0.source.contains { "?？".contains($0) } }
      if asking.count == 1 { fitting = asking }
    }
    guard fitting.count == 1, let target = fitting.first else {
      unplacedTranslations += 1
      lastUnplaced = "\(candidates.count) lines fit equally (a skipped line or a stalled connection); placed on none, voice heard"
      return []
    }
    var updates: [TranscriptUpdate] = []
    for earlier in candidates.prefix(while: { $0 !== target }) {
      awaiting.remove(earlier.id)
      if !earlier.isTranslationFinal { updates += closeTranslation(earlier, atMs: atMs) }
    }
    return updates + place(held.text, on: target, sessionTarget: sessionTarget, firstMs: held.firstMs, atMs: atMs)
  }

  static let sentenceEnds: Set<Character> = ["。", "！", "？", ".", "!", "?"]

  /// The translation's first sentence ends with a question mark.
  static func firstSentenceAsks(_ text: String) -> Bool {
    guard let end = text.firstIndex(where: { sentenceEnds.contains($0) }) else { return false }
    return "?？".contains(text[end])
  }

  /// Words and Han characters.
  static func lengthUnits(_ text: String) -> Double {
    Double(RotationRepeatRule.units(text).count)
  }

  /// Whether `translation` can be (the start of) the utterance's translation by length. A source still being transcribed
  /// can grow, so only a final one rules a line out.
  private func fits(_ utterance: Utterance, translation: String) -> Bool {
    let source = Self.lengthUnits(utterance.source)
    guard utterance.isSourceFinal, source > 0 else { return true }
    return Self.lengthUnits(translation) <= Self.maxLengthRatio * source + Self.lengthSlackUnits
  }

  /// Records the first voiced translated audio of the utterance it belongs to.
  func translationAudio(sessionTarget: String, receivedMs: Double, playedMs: Double) -> TimingRecord? {
    let targetFamily = LanguageFamily.of(sessionTarget)
    guard let utterance = utterances.first(where: {
      $0.translationReceivedMs == nil && !$0.isTranslationFinal
        && $0.speechStartMs <= receivedMs - Self.minimumModelLatencyMs
        && ($0.language.map(LanguageFamily.of) ?? "") != targetFamily
    }) else { return nil }
    utterance.translationReceivedMs = receivedMs
    return TimingRecord(
      utteranceId: utterance.id, sourceLanguage: utterance.language ?? "",
      speechStartMs: utterance.speechStartMs, firstAudioSentMs: utterance.firstAudioSentMs,
      firstTranslationReceivedMs: receivedMs, firstTranslationPlayedMs: playedMs)
  }

  /// Finalizes settled text and drops utterances that never produced any.
  func tick(nowMs: Double) -> [TranscriptUpdate] {
    var updates: [TranscriptUpdate] = []
    for (session, held) in undecided where nowMs - held.firstMs >= Self.undecidedHoldMs {
      updates += decideUndecided(sessionTarget: session, atMs: nowMs, timedOut: true)
    }
    var discarded: Set<String> = []
    for utterance in utterances {
      // Source pieces that were heard as another language count as heard (nothing is shown for them).
      let heard = !utterance.piecesBySession.isEmpty
      if utterance.speechEndMs == nil, heard, nowMs - utterance.sourceLastMs >= Self.captionSilenceEndMs {
        utterance.speechEndMs = utterance.sourceLastMs
      }
      if !utterance.isSourceFinal, let end = utterance.speechEndMs {
        if heard, nowMs - max(end, utterance.sourceLastMs) >= Self.sourceSettleMs {
          utterance.isSourceFinal = true
          if let made = update(utterance, role: .source, isFinal: true, atMs: nowMs) { updates.append(made) }
        } else if !heard, utterance.translation.isEmpty, nowMs - end >= Self.emptyDiscardMs {
          discarded.insert(utterance.id)
        }
      }
      if utterance.isSourceFinal, !utterance.isTranslationFinal {
        let quietSince = max(utterance.translationLastMs, utterance.sourceLastMs)
        if !utterance.translation.isEmpty, nowMs - utterance.translationLastMs >= Self.translationSettleMs {
          updates.append(contentsOf: closeTranslation(utterance, atMs: nowMs))
        } else if utterance.translation.isEmpty, nowMs - quietSince >= 8000 {
          utterance.isTranslationFinal = true
          if !utterance.piecesBySession.keys.filter({ owes(utterance, session: $0) }).isEmpty { awaiting.insert(utterance.id) }
        }
      }
    }
    utterances.removeAll { discarded.contains($0.id) }
    awaiting = awaiting.filter { id in utterance(id: id).map { nowMs - ($0.speechEndMs ?? $0.sourceLastMs) < Self.lateTranslationMs } ?? false }
    return updates
  }

  /// The session transcribed the utterance in a language it translates (not its target's): it heard it and owes its
  /// translation. Live Translate translates what a connection heard in order.
  private func owes(_ utterance: Utterance, session: String) -> Bool {
    guard let heard = SpokenLanguage.family(of: utterance.sourceBySession[session] ?? "") else { return false }
    return heard != LanguageFamily.of(session) && utterance.spokenFamily != LanguageFamily.of(session)
  }

  enum Placement {
    case line(Utterance)
    /// More than one line is consistent with everything known: held until its text decides.
    case undecided([Utterance])
    case none
  }

  /// The utterance a translation piece belongs to. What is known, in order of use:
  /// 1. A session translates what it heard in order, so the oldest open utterance in another language comes first,
  ///    including one closed after waiting that this session owes (`awaiting`: measured 24 s late on a fresh connection).
  /// 2. A session's translation of a line came after its own transcript of that line in all 221 translation starts of the
  ///    probe runs, so a line this session has not transcribed is not a candidate.
  /// 3. Length: the piece cannot be longer than any translation of a finished line could be (`fits`).
  ///    And order again: a line older than one this session already translates has been passed.
  /// 4. Timing, last: a line with no translation that the piece reaches within `firstTranslationMaxMs` of its speech is
  ///    on time. When the oldest owed line is overdue and a newer one it owes is on time, the model may have skipped
  ///    the oldest or the connection may have stalled; timing cannot tell which, so the piece is `undecided`.
  /// The oldest is passed over when it has its translation (a sentence end, or it ran long) and a newer one has had time
  /// to start its own; when it has none and this session does not owe it; or when the piece cannot fit it by length.
  private func translationTarget(text: String, sessionTarget: String, atMs: Double, closing updates: inout [TranscriptUpdate]) -> Placement {
    let targetFamily = LanguageFamily.of(sessionTarget)
    var candidates = utterances.filter {
      (!$0.isTranslationFinal || awaiting.contains($0.id)) && ($0.language.map(LanguageFamily.of) ?? "") != targetFamily
    }
    while candidates.count > 1 {
      let oldest = candidates[0]
      let next = candidates[1]
      let finishedSentence = oldest.translation.last.map { Self.sentenceEnds.contains($0) } ?? false
      // Long past its speech, counted from when its translation began: a late translation runs as long as an on-time one.
      let lateBy = max(0, (oldest.translationFirstMs ?? atMs) - oldest.speechStartMs - Self.minimumModelLatencyMs)
      let ranLong = oldest.speechEndMs.map { atMs - $0 - lateBy > 3500 } ?? false
      let passOver: Bool
      if !oldest.translation.isEmpty {
        passOver = next.speechStartMs <= atMs - Self.translationLagMs && (finishedSentence || ranLong)
      } else if !owes(oldest, session: sessionTarget) {
        passOver = next.speechStartMs <= atMs - Self.translationLagMs
      } else if candidates.dropFirst().contains(where: { $0.translationSession == sessionTarget && !$0.translation.isEmpty }) {
        // This session already translates a newer line: it translates in order, so it has moved past this one.
        passOver = true
      } else if !fits(oldest, translation: text) {
        passOver = true
      } else {
        let later = candidates.dropFirst().filter { owes($0, session: sessionTarget) && $0.translation.isEmpty && fits($0, translation: text) }
        let onTime = { (utterance: Utterance) in
          atMs - utterance.speechStartMs <= Self.firstTranslationMaxMs && atMs - utterance.speechStartMs >= Self.minimumModelLatencyMs
        }
        if !later.isEmpty, !onTime(oldest), case let newer = later.filter(onTime), !newer.isEmpty {
          return .undecided([oldest] + newer)
        }
        passOver = false
      }
      guard passOver else { break }
      awaiting.remove(oldest.id)
      if !oldest.isTranslationFinal { updates.append(contentsOf: closeTranslation(oldest, atMs: atMs)) }
      candidates.removeFirst()
    }
    if let first = candidates.first { return .line(first) }
    return utterances.contains { !$0.isTranslationFinal } ? .none : .line(synthetic(atMs: atMs))
  }

  private func closeTranslation(_ utterance: Utterance, atMs: Double) -> [TranscriptUpdate] {
    utterance.isTranslationFinal = true
    guard let made = update(utterance, role: .translation, isFinal: true, atMs: atMs) else { return [] }
    return [made]
  }

  /// An utterance for text that arrived without detected speech (e.g. quiet voice).
  private func synthetic(atMs: Double) -> Utterance {
    speechStarted(atMs: atMs - 1400, sentAtMs: atMs - 1400, sample: -1)
  }

  private func update(_ utterance: Utterance, role: TranscriptUpdate.Role, isFinal: Bool, atMs: Double) -> TranscriptUpdate? {
    let raw = role == .source ? utterance.source : utterance.translation
    let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty { return nil }
    if role == .translation && !utterance.isTranslationUsable { return nil }
    return TranscriptUpdate(
      utteranceId: utterance.id, role: role,
      sessionTarget: role == .source ? utterance.sourceSession : utterance.translationSession,
      language: role == .source ? utterance.sourceLanguage : utterance.translationLanguage,
      text: text, isFinal: isFinal, atMs: atMs, speechStartMs: utterance.speechStartMs,
      segments: role == .source ? utterance.segments : [])
  }
}
