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
  /// The earliest a translation of new speech has been measured to arrive (probe: ≥ 1.6 s).
  /// Voiced audio sooner than this after an utterance starts is still translating earlier words.
  static let minimumModelLatencyMs = 1200.0

  private let runId: String
  private var counter = 0
  private(set) var utterances: [Utterance] = []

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

  func source(text raw: String, language: String, sessionTarget: String, atMs: Double) -> TranscriptUpdate? {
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

  func translation(text raw: String, language: String, sessionTarget: String, atMs: Double) -> [TranscriptUpdate] {
    let text = SpokenLanguage.cleanTranslation(raw)
    guard !text.isEmpty else { return [] }
    var updates: [TranscriptUpdate] = []
    let target = translationTarget(sessionTarget: sessionTarget, atMs: atMs, closing: &updates)
    // One translation per utterance, into the language not spoken: text in the spoken language is a
    // read-back, and a second session's text would mix two languages into one line.
    let readBack = target.spokenFamily == LanguageFamily.of(sessionTarget)
    let otherStream = !target.translationSession.isEmpty && target.translationSession != sessionTarget
    if readBack || otherStream {
      lastTranslationUsable = false
      return updates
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
        }
      }
    }
    utterances.removeAll { discarded.contains($0.id) }
    return updates
  }

  private func translationTarget(sessionTarget: String, atMs: Double, closing updates: inout [TranscriptUpdate]) -> Utterance {
    let targetFamily = LanguageFamily.of(sessionTarget)
    var candidates = utterances.filter {
      !$0.isTranslationFinal && ($0.language.map(LanguageFamily.of) ?? "") != targetFamily
    }
    // Move on from an older utterance once its translation reached a sentence end (or ran long)
    // and a newer utterance has had time to produce translation of its own.
    while candidates.count > 1 {
      let oldest = candidates[0]
      let next = candidates[1]
      let finishedSentence = oldest.translation.last.map { "。！？.!?".contains($0) } ?? false
      let ranLong = oldest.speechEndMs.map { atMs - $0 > 3500 } ?? false
      guard next.speechStartMs <= atMs - Self.translationLagMs, finishedSentence || ranLong || oldest.translation.isEmpty else { break }
      updates.append(contentsOf: closeTranslation(oldest, atMs: atMs))
      candidates.removeFirst()
    }
    return candidates.first ?? utterances.last(where: { !$0.isTranslationFinal }) ?? synthetic(atMs: atMs)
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
