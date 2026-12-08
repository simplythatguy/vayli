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
  /** Per session: a translation whose line is not decided yet, its text so far, when it began, and its candidate lines. */
  private class Undecided(var text: String, val firstMs: Double, val candidates: List<String>)
  private val undecided = HashMap<String, Undecided>()
  /** Translations placed on no line, and why the last one was not (null when it was): the engine logs both. */
  var unplacedTranslations = 0
    private set
  var lastUnplaced: String? = null
    private set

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

  /**
   * A piece that belongs to no open utterance is placed nowhere: not usable, its voice not heard. A piece whose line the
   * evidence does not decide yet is held off screen (its voice heard) until it does, or is placed nowhere (UtteranceTracker.swift).
   */
  fun translation(raw: String, language: String, sessionTarget: String, atMs: Double, connection: Int = 0): List<TranscriptUpdate> {
    val text = SpokenLanguage.cleanTranslation(raw)
    if (text.isEmpty()) return emptyList()
    lastUnplaced = null
    val updates = ArrayList<TranscriptUpdate>()
    undecided[sessionTarget]?.let { held ->
      held.text += text
      lastTranslationUsable = true
      updates.addAll(decideUndecided(sessionTarget, atMs, timedOut = false))
      return updates
    }
    when (val placement = translationTarget(text, sessionTarget, atMs, updates)) {
      is Placement.None -> {
        lastTranslationUsable = false
        unplacedTranslations += 1
        lastUnplaced = "no open line in another language; voice silenced"
      }
      is Placement.Held -> {
        undecided[sessionTarget] = Undecided(text, atMs, placement.candidates.map { it.id })
        voicing.remove(sessionTarget)
        lastTranslationUsable = true
        updates.addAll(decideUndecided(sessionTarget, atMs, timedOut = false))
      }
      is Placement.Line -> updates.addAll(place(text, placement.utterance, sessionTarget, atMs, atMs))
    }
    return updates
  }

  /** One translation per utterance, into the language not spoken (UtteranceTracker.swift). */
  private fun place(text: String, target: Utterance, sessionTarget: String, firstMs: Double, atMs: Double): List<TranscriptUpdate> {
    val readBack = target.spokenFamily == LanguageFamily.of(sessionTarget)
    val otherStream = target.translationSession.isNotEmpty() && target.translationSession != sessionTarget
    if (readBack || otherStream) {
      lastTranslationUsable = false
      return emptyList()
    }
    if (target.translation.isEmpty()) {
      if (target.isTranslationFinal && awaiting.remove(target.id)) target.isTranslationFinal = false
      target.translationFirstMs = firstMs
    }
    target.translation += text
    target.translationSession = sessionTarget
    target.translationLanguage = sessionTarget
    target.translationLastMs = atMs
    lastTranslationUsable = target.isTranslationUsable
    voicing[sessionTarget] = target.id
    return listOfNotNull(update(target, isSource = false, isFinal = false, atMs = atMs))
  }

  /** Decides a held translation at its first sentence end or after [UNDECIDED_HOLD_MS] (UtteranceTracker.swift). */
  private fun decideUndecided(sessionTarget: String, atMs: Double, timedOut: Boolean): List<TranscriptUpdate> {
    val held = undecided[sessionTarget] ?: return emptyList()
    val complete = held.text.any { it in SENTENCE_ENDS }
    if (!complete && !timedOut && atMs - held.firstMs < UNDECIDED_HOLD_MS) return emptyList()
    undecided.remove(sessionTarget)
    val candidates = held.candidates.mapNotNull(::utterance).filter { it.translation.isEmpty() }
    var fitting = candidates.filter { fits(it, held.text) }
    if (firstSentenceAsks(held.text)) {
      val asking = fitting.filter { candidate -> candidate.source.any { it == '?' || it == '？' } }
      if (asking.size == 1) fitting = asking
    }
    val target = fitting.singleOrNull()
    if (target == null) {
      unplacedTranslations += 1
      lastUnplaced = "${candidates.size} lines fit equally (a skipped line or a stalled connection); placed on none, voice heard"
      return emptyList()
    }
    val updates = ArrayList<TranscriptUpdate>()
    for (earlier in candidates.takeWhile { it !== target }) {
      awaiting.remove(earlier.id)
      if (!earlier.isTranslationFinal) updates.addAll(closeTranslation(earlier, atMs))
    }
    return updates + place(held.text, target, sessionTarget, held.firstMs, atMs)
  }

  /** Whether [translation] can be (the start of) the utterance's translation by length; only a final source rules a line out. */
  private fun fits(utterance: Utterance, translation: String): Boolean {
    val source = lengthUnits(utterance.source)
    if (!utterance.isSourceFinal || source == 0) return true
    return lengthUnits(translation) <= MAX_LENGTH_RATIO * source + LENGTH_SLACK_UNITS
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
    for (session in undecided.filterValues { nowMs - it.firstMs >= UNDECIDED_HOLD_MS }.keys) {
      updates.addAll(decideUndecided(session, nowMs, timedOut = true))
    }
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

  private sealed class Placement {
    class Line(val utterance: Utterance) : Placement()
    /** More than one line is consistent with everything known: held until its text decides. */
    class Held(val candidates: List<Utterance>) : Placement()
    object None : Placement()
  }

  /**
   * By order, the session's own transcripts, length, and timing last, as translationTarget in UtteranceTracker.swift.
   * [Placement.None]: it belongs to no open utterance.
   */
  private fun translationTarget(text: String, sessionTarget: String, atMs: Double, updates: MutableList<TranscriptUpdate>): Placement {
    val targetFamily = LanguageFamily.of(sessionTarget)
    val candidates = utterances.filter {
      (!it.isTranslationFinal || it.id in awaiting) && (it.language?.let(LanguageFamily::of) ?: "") != targetFamily
    }.toMutableList()
    fun onTime(utterance: Utterance) =
      atMs - utterance.speechStartMs <= FIRST_TRANSLATION_MAX_MS && atMs - utterance.speechStartMs >= MINIMUM_MODEL_LATENCY_MS
    while (candidates.size > 1) {
      val oldest = candidates[0]
      val next = candidates[1]
      val finishedSentence = oldest.translation.lastOrNull()?.let { it in SENTENCE_ENDS } ?: false
      val lateBy = maxOf(0.0, (oldest.translationFirstMs ?: atMs) - oldest.speechStartMs - MINIMUM_MODEL_LATENCY_MS)
      val ranLong = oldest.speechEndMs?.let { atMs - it - lateBy > 3500 } ?: false
      val passOver = when {
        oldest.translation.isNotEmpty() -> next.speechStartMs <= atMs - TRANSLATION_LAG_MS && (finishedSentence || ranLong)
        !owes(oldest, sessionTarget) -> next.speechStartMs <= atMs - TRANSLATION_LAG_MS
        // This session already translates a newer line: it translates in order, so it has moved past this one.
        candidates.drop(1).any { it.translationSession == sessionTarget && it.translation.isNotEmpty() } -> true
        !fits(oldest, text) -> true
        else -> {
          val later = candidates.drop(1).filter { owes(it, sessionTarget) && it.translation.isEmpty() && fits(it, text) }
          val newer = later.filter(::onTime)
          if (later.isNotEmpty() && !onTime(oldest) && newer.isNotEmpty()) return Placement.Held(listOf(oldest) + newer)
          false
        }
      }
      if (!passOver) break
      awaiting.remove(oldest.id)
      if (!oldest.isTranslationFinal) updates.addAll(closeTranslation(oldest, atMs))
      candidates.removeAt(0)
    }
    candidates.firstOrNull()?.let { return Placement.Line(it) }
    return if (utterances.any { !it.isTranslationFinal }) Placement.None else Placement.Line(synthetic(atMs))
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
    /** The latest a first translation piece came after its line's speech began: 6.8 s over 161 probe clips. */
    const val FIRST_TRANSLATION_MAX_MS = 7000.0
    /** At most 2.6 units of translation per unit of source, plus 1: every probe line and sentence pair (360). */
    const val MAX_LENGTH_RATIO = 2.6
    const val LENGTH_SLACK_UNITS = 1.0
    const val UNDECIDED_HOLD_MS = 4000.0
    const val SENTENCE_ENDS = "。！？.!?"

    /** The translation's first sentence ends with a question mark. */
    fun firstSentenceAsks(text: String): Boolean {
      val end = text.indexOfFirst { it in SENTENCE_ENDS }
      return end >= 0 && (text[end] == '?' || text[end] == '？')
    }

    /** Words of letters and digits, and Han characters (RotationRepeat units). */
    fun lengthUnits(text: String): Int {
      var count = 0
      var inWord = false
      text.codePoints().forEach { point ->
        when {
          ScriptRuns.isHan(point) -> { count += 1; inWord = false }
          Character.isLetterOrDigit(point) || point == '\''.code || point == '’'.code -> { if (!inWord) count += 1; inWord = true }
          else -> inWord = false
        }
      }
      return count
    }
    const val LATE_TRANSLATION_MS = 45_000.0
    const val CAPTION_SILENCE_END_MS = 3000.0
    const val RETAINED = 200
  }
}
