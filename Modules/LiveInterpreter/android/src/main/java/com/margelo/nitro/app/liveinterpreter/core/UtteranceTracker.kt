package com.margelo.nitro.app.liveinterpreter.core

/**
 * Splits the continuous translation stream into utterances and assigns transcript pieces and the
 * first translated audio to them. Same rules as ios/Core/UtteranceTracker.swift.
 */
class UtteranceTracker(private val runId: String) {
  private var counter = 0
  val utterances = ArrayList<Utterance>()
  /** Closed after waiting with no translation, still owed by a session that transcribed them (UtteranceTracker.swift). */
  private val awaiting = HashSet<String>()
  /** Per session: the connection whose lag is known, and that lag. */
  private val knownLag = HashMap<String, Pair<Int, Double>>()

  fun utterance(id: String): Utterance? = utterances.firstOrNull { it.id == id }

  fun speechStarted(atMs: Double, sentAtMs: Double, sample: Long): Utterance {
    counter += 1
    val utterance = Utterance("$runId-$counter", atMs, sentAtMs, sample)
    utterances.add(utterance)
    while (utterances.size > RETAINED) utterances.removeAt(0)
    return utterance
  }

  fun speechEnded(atMs: Double, sample: Long) {
    val open = utterances.lastOrNull { it.speechEndMs == null } ?: return
    open.speechEndMs = atMs
    open.endSample = sample
  }

  /** The id of the utterance the latest source piece went to. */
  var lastSourceUtteranceId = ""
    private set

  fun source(raw: String, language: String, sessionTarget: String, atMs: Double, connection: Int = 0): TranscriptUpdate? {
    val text = TranscriptCleaner.clean(raw)
    if (text.isBlank()) return null
    val open = utterances.filter { !it.isSourceFinal }
    val target = open.lastOrNull { it.speechStartMs <= atMs - SOURCE_LAG_MS } ?: open.lastOrNull() ?: synthetic(atMs)
    lastSourceUtteranceId = target.id
    val shownBefore = target.source
    target.piecesBySession.getOrPut(sessionTarget) { ArrayList() }.add(Pair(text, atMs))
    if (language.isNotEmpty()) target.languageBySession[sessionTarget] = language
    val spoken = target.sourceLanguage
    if (spoken.isNotEmpty()) target.language = spoken
    // A translation taken before the spoken language was known, in that language, was a read-back.
    if (spoken.isNotEmpty() && target.translationSession.isNotEmpty() && LanguageFamily.of(target.translationSession) == LanguageFamily.of(spoken)) {
      target.translation = ""
      target.translationSession = ""
      target.translationLanguage = ""
    }
    target.sourceLastMs = atMs
    if (target.source == shownBefore) return null
    return update(target, isSource = true, isFinal = false, atMs = atMs)
  }

  /** Whether the latest translation piece was kept and its translation is usable (UtteranceTracker.swift). */
  var lastTranslationUsable = true
    private set
  private val voicing = HashMap<String, String>()

  /** The utterance a session's audio belongs to now and how much of its translation text had arrived. */
  fun voicedText(sessionTarget: String): Pair<String, Int>? {
    val utterance = voicing[sessionTarget]?.let(::utterance) ?: return null
    if (!utterance.isTranslationUsable) return null
    return Pair(utterance.id, utterance.translation.trim().length)
  }

  /** A piece that belongs to no open utterance is placed nowhere: not usable, its voice not heard (UtteranceTracker.swift). */
  fun translation(raw: String, language: String, sessionTarget: String, atMs: Double, connection: Int = 0): List<TranscriptUpdate> {
    val text = SpokenLanguage.cleanTranslation(raw)
    if (text.isEmpty()) return emptyList()
    val updates = ArrayList<TranscriptUpdate>()
    val target = translationTarget(sessionTarget, connection, atMs, updates)
    if (target == null) {
      lastTranslationUsable = false
      return updates
    }
    val readBack = target.spokenFamily == LanguageFamily.of(sessionTarget)
    val otherStream = target.translationSession.isNotEmpty() && target.translationSession != sessionTarget
    if (readBack || otherStream) {
      lastTranslationUsable = false
      return updates
    }
    if (target.translation.isEmpty()) {
      if (target.isTranslationFinal && awaiting.remove(target.id)) target.isTranslationFinal = false
      knownLag[sessionTarget] = Pair(connection, atMs - target.speechStartMs)
      target.translationFirstMs = atMs
    }
    target.translation += text
    target.translationSession = sessionTarget
    target.translationLanguage = sessionTarget
    target.translationLastMs = atMs
    lastTranslationUsable = target.isTranslationUsable
    voicing[sessionTarget] = target.id
    update(target, isSource = false, isFinal = false, atMs = atMs)?.let(updates::add)
    return updates
  }

  fun translationAudio(sessionTarget: String, receivedMs: Double, playedMs: Double): TimingRecord? {
    val targetFamily = LanguageFamily.of(sessionTarget)
    val utterance = utterances.firstOrNull {
      it.translationReceivedMs == null && !it.isTranslationFinal &&
        it.speechStartMs <= receivedMs - MINIMUM_MODEL_LATENCY_MS &&
        (it.language?.let(LanguageFamily::of) ?: "") != targetFamily
    } ?: return null
    utterance.translationReceivedMs = receivedMs
    return TimingRecord(utterance.id, utterance.language ?: "", utterance.speechStartMs, utterance.firstAudioSentMs, receivedMs, playedMs)
  }

  fun tick(nowMs: Double): List<TranscriptUpdate> {
    val updates = ArrayList<TranscriptUpdate>()
    val discarded = HashSet<String>()
    for (utterance in utterances) {
      // No caption for 3 s: the utterance ended, even if voice activity was frozen (UtteranceTracker.swift).
      val heard = utterance.piecesBySession.isNotEmpty()
      if (utterance.speechEndMs == null && heard && nowMs - utterance.sourceLastMs >= CAPTION_SILENCE_END_MS) {
        utterance.speechEndMs = utterance.sourceLastMs
      }
      val end = utterance.speechEndMs
      if (!utterance.isSourceFinal && end != null) {
        if (heard && nowMs - maxOf(end, utterance.sourceLastMs) >= SOURCE_SETTLE_MS) {
          utterance.isSourceFinal = true
          update(utterance, isSource = true, isFinal = true, atMs = nowMs)?.let(updates::add)
        } else if (!heard && utterance.translation.isEmpty() && nowMs - end >= EMPTY_DISCARD_MS) {
          discarded.add(utterance.id)
        }
      }
      if (utterance.isSourceFinal && !utterance.isTranslationFinal) {
        val quietSince = maxOf(utterance.translationLastMs, utterance.sourceLastMs)
        if (utterance.translation.isNotEmpty() && nowMs - utterance.translationLastMs >= TRANSLATION_SETTLE_MS) {
          updates.addAll(closeTranslation(utterance, nowMs))
        } else if (utterance.translation.isEmpty() && nowMs - quietSince >= 8000) {
          utterance.isTranslationFinal = true
          if (utterance.piecesBySession.keys.any { owes(utterance, it) }) awaiting.add(utterance.id)
        }
      }
    }
    utterances.removeAll { it.id in discarded }
    awaiting.retainAll { id -> utterance(id)?.let { nowMs - (it.speechEndMs ?: it.sourceLastMs) < LATE_TRANSLATION_MS } ?: false }
    return updates
  }

  /** The session transcribed it in a language it translates: it heard it and owes its translation, in order. */
  private fun owes(utterance: Utterance, session: String): Boolean {
    val heard = SpokenLanguage.family(utterance.sourceBySession[session] ?: "") ?: return false
    return heard != LanguageFamily.of(session) && utterance.spokenFamily != LanguageFamily.of(session)
  }

  /** By order and connection, as translationTarget in UtteranceTracker.swift. Null: it belongs to no open utterance. */
  private fun translationTarget(sessionTarget: String, connection: Int, atMs: Double, updates: MutableList<TranscriptUpdate>): Utterance? {
    val targetFamily = LanguageFamily.of(sessionTarget)
    val candidates = utterances.filter {
      (!it.isTranslationFinal || it.id in awaiting) && (it.language?.let(LanguageFamily::of) ?: "") != targetFamily
    }.toMutableList()
    val lag = knownLag[sessionTarget]?.takeIf { it.first == connection }?.second
    while (candidates.size > 1) {
      val oldest = candidates[0]
      val next = candidates[1]
      val finishedSentence = oldest.translation.lastOrNull()?.let { it in "。！？.!?" } ?: false
      val lateBy = maxOf(0.0, (oldest.translationFirstMs ?: atMs) - oldest.speechStartMs - MINIMUM_MODEL_LATENCY_MS)
      val ranLong = oldest.speechEndMs?.let { atMs - it - lateBy > 3500 } ?: false
      val passOver = when {
        oldest.translation.isNotEmpty() -> next.speechStartMs <= atMs - TRANSLATION_LAG_MS && (finishedSentence || ranLong)
        !owes(oldest, sessionTarget) -> next.speechStartMs <= atMs - TRANSLATION_LAG_MS
        lag != null -> atMs - oldest.speechStartMs > lag + LAG_SLACK_MS &&
          candidates.drop(1).any { owes(it, sessionTarget) && atMs - it.speechStartMs <= lag + LAG_SLACK_MS }
        else -> false
      }
      if (!passOver) break
      awaiting.remove(oldest.id)
      if (!oldest.isTranslationFinal) updates.addAll(closeTranslation(oldest, atMs))
      candidates.removeAt(0)
    }
    candidates.firstOrNull()?.let { return it }
    return if (utterances.any { !it.isTranslationFinal }) null else synthetic(atMs)
  }

  private fun closeTranslation(utterance: Utterance, atMs: Double): List<TranscriptUpdate> {
    utterance.isTranslationFinal = true
    return listOfNotNull(update(utterance, isSource = false, isFinal = true, atMs = atMs))
  }

  private fun synthetic(atMs: Double) = speechStarted(atMs - 1400, atMs - 1400, -1)

  private fun update(utterance: Utterance, isSource: Boolean, isFinal: Boolean, atMs: Double): TranscriptUpdate? {
    val text = (if (isSource) utterance.source else utterance.translation).trim()
    if (text.isEmpty()) return null
    if (!isSource && !utterance.isTranslationUsable) return null
    return TranscriptUpdate(
      utterance.id, isSource,
      if (isSource) utterance.sourceSession else utterance.translationSession,
      if (isSource) utterance.sourceLanguage else utterance.translationLanguage,
      text, isFinal, atMs, utterance.speechStartMs,
      if (isSource) utterance.segments else emptyList(),
    )
  }

  private companion object {
    const val SOURCE_LAG_MS = 900.0
    const val TRANSLATION_LAG_MS = 1500.0
    const val SOURCE_SETTLE_MS = 1500.0
    const val TRANSLATION_SETTLE_MS = 2500.0
    const val EMPTY_DISCARD_MS = 4000.0
    const val MINIMUM_MODEL_LATENCY_MS = 1200.0
    const val LAG_SLACK_MS = 4000.0
    const val LATE_TRANSLATION_MS = 45_000.0
    const val CAPTION_SILENCE_END_MS = 3000.0
    const val RETAINED = 200
  }
}
