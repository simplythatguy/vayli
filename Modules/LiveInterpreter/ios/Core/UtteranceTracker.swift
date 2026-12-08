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
  /// How much later than its connection's known lag a translation may still be on time for an utterance.
  static let lagSlackMs = 4000.0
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
  /// Per session: the connection whose lag is known, and that lag (first translation piece after speech start).
  private var knownLag: [String: (connection: Int, ms: Double)] = [:]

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
  func translation(text raw: String, language: String, sessionTarget: String, atMs: Double, connection: Int = 0) -> [TranscriptUpdate] {
    let text = SpokenLanguage.cleanTranslation(raw)
    guard !text.isEmpty else { return [] }
    var updates: [TranscriptUpdate] = []
    guard let target = translationTarget(sessionTarget: sessionTarget, connection: connection, atMs: atMs, closing: &updates) else {
      lastTranslationUsable = false
      return updates
    }
    // One translation per utterance, into the language not spoken: text in the spoken language is a
    // read-back, and a second session's text would mix two languages into one line.
    let readBack = target.spokenFamily == LanguageFamily.of(sessionTarget)
    let otherStream = !target.translationSession.isEmpty && target.translationSession != sessionTarget
    if readBack || otherStream {
      lastTranslationUsable = false
      return updates
    }
    if target.translation.isEmpty {
      if target.isTranslationFinal, awaiting.remove(target.id) != nil { target.isTranslationFinal = false }
      knownLag[sessionTarget] = (connection, atMs - target.speechStartMs)
      target.translationFirstMs = atMs
    }
    target.translation += text
    target.translationSession = sessionTarget
    target.translationLanguage = sessionTarget
    target.translationLastMs = atMs
    lastTranslationUsable = target.isTranslationUsable
    voicing[sessionTarget] = target.id
    if let made = update(target, role: .translation, isFinal: false, atMs: atMs) { updates.append(made) }
    return updates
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

  /// The utterance a translation piece belongs to, by order: a session translates what it heard in order, so the
  /// oldest open utterance in another language comes first, including one closed after waiting that this session
  /// owes (`awaiting`: a late translation, measured 24 s late on a fresh connection). It is passed over only when it has
  /// its translation (a sentence end, or it ran long) and a newer one has had time to start its own; or, when it has
  /// none, if this session does not owe it, or if this connection's known lag makes the piece far too late for it and
  /// on time for a newer one it owes (the model skipped it). Nil: it belongs to no open utterance.
  private func translationTarget(sessionTarget: String, connection: Int, atMs: Double, closing updates: inout [TranscriptUpdate]) -> Utterance? {
    let targetFamily = LanguageFamily.of(sessionTarget)
    var candidates = utterances.filter {
      (!$0.isTranslationFinal || awaiting.contains($0.id)) && ($0.language.map(LanguageFamily.of) ?? "") != targetFamily
    }
    let lag = knownLag[sessionTarget].flatMap { $0.connection == connection ? $0.ms : nil }
    while candidates.count > 1 {
      let oldest = candidates[0]
      let next = candidates[1]
      let finishedSentence = oldest.translation.last.map { "。！？.!?".contains($0) } ?? false
      // Long past its speech, counted from when its translation began: a late translation runs as long as an on-time one.
      let lateBy = max(0, (oldest.translationFirstMs ?? atMs) - oldest.speechStartMs - Self.minimumModelLatencyMs)
      let ranLong = oldest.speechEndMs.map { atMs - $0 - lateBy > 3500 } ?? false
      let passOver: Bool
      if !oldest.translation.isEmpty {
        passOver = next.speechStartMs <= atMs - Self.translationLagMs && (finishedSentence || ranLong)
      } else if !owes(oldest, session: sessionTarget) {
        passOver = next.speechStartMs <= atMs - Self.translationLagMs
      } else if let lag {
        let tooLate = atMs - oldest.speechStartMs > lag + Self.lagSlackMs
        passOver = tooLate && candidates.dropFirst().contains { owes($0, session: sessionTarget) && atMs - $0.speechStartMs <= lag + Self.lagSlackMs }
      } else {
        passOver = false
      }
      guard passOver else { break }
      awaiting.remove(oldest.id)
      if !oldest.isTranslationFinal { updates.append(contentsOf: closeTranslation(oldest, atMs: atMs)) }
      candidates.removeFirst()
    }
    if let first = candidates.first { return first }
    return utterances.contains { !$0.isTranslationFinal } ? nil : synthetic(atMs: atMs)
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
