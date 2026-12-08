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
  /**
   * What one session's translation stream is doing (UtteranceTracker.swift `Lane`). Everything that can leave a line owed
   * is here, and each ends by itself, so one odd event cannot leave an owed line that decides the lines after it.
   */
  class Lane {
    var connection = 0
    /** This connection's lag from a line's speech to its first translation piece; null on a new connection until known. */
    var lagMs: Double? = null
    var undecided: Undecided? = null
    /** The sentence being sent went on no line; its next pieces follow it until it ends. */
    var nowhere: Nowhere? = null
    var backlog: Backlog? = null
    /** A read-back in progress: the line whose words the session is saying back, and when its last piece came. */
    var readBack: Pair<String, Double>? = null
    /** A sentence that began with the opening of a line said in the session's own language while a line in the other
     * language was owed: a read-back or that line's translation, decided at its sentence end (UtteranceTracker.swift). */
    var opening: Opening? = null
    var lastPieceMs = Double.NEGATIVE_INFINITY
    /** The session's last piece left a sentence open (text after its last sentence end). */
    var midSentence = false
  }
  class Undecided(var text: String, val firstMs: Double, var lastMs: Double, val late: String, val next: String, val onTime: List<String>)
  class Nowhere(val voiced: Boolean, val lastMs: Double)
  class Opening(var text: String, val firstMs: Double, var lastMs: Double, val sinceLastMs: Double, val line: String)
  /** [through]: the line the sentence translated if the model skipped the late line, with the lag that reading gives. */
  class Backlog(val late: String, val lateLagMs: Double, val next: String, val through: String, val throughLagMs: Double)
  val lanes = HashMap<String, Lane>()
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
   * In order (UtteranceTracker.swift): a piece of a held sentence or a held opening joins it, a piece of a sentence on no
   * line goes there too; a read-back of a line said in the session's own language goes nowhere with its voice silenced, a
   * piece that only opens like one while a line in the other language is owed is held to its sentence end; the first
   * sentence after an undecided one placed on no line is the late line's backlog or not; otherwise [translationTarget].
   */
  fun translation(raw: String, language: String, sessionTarget: String, atMs: Double, connection: Int = 0): List<TranscriptUpdate> {
    val text = SpokenLanguage.cleanTranslation(raw)
    if (text.isEmpty()) return emptyList()
    lastUnplaced = null
    val lane = lanes.getOrPut(sessionTarget) { Lane() }
    if (lane.connection != connection) {
      lane.connection = connection
      lane.lagMs = null
    }
    val sinceLastMs = atMs - lane.lastPieceMs
    val startsSentence = !lane.midSentence || sinceLastMs > CONTINUATION_GAP_MS
    lane.lastPieceMs = atMs
    lane.midSentence = text.lastOrNull()?.let { it !in SENTENCE_ENDS } ?: false
    val ends = text.any { it in SENTENCE_ENDS }
    lane.undecided?.let { held ->
      held.text += text
      held.lastMs = atMs
      lastTranslationUsable = true
      return decideUndecided(sessionTarget, atMs, timedOut = false)
    }
    lane.opening?.let { held ->
      held.text += text
      held.lastMs = atMs
      lastTranslationUsable = true
      return decideOpening(sessionTarget, atMs, timedOut = false)
    }
    val nowhere = lane.nowhere
    if (nowhere != null && sinceLastMs <= CONTINUATION_GAP_MS) {
      lane.nowhere = if (ends) null else Nowhere(nowhere.voiced, atMs)
      lastTranslationUsable = nowhere.voiced
      return emptyList()
    }
    lane.nowhere = null
    when (val found = readBack(text, sessionTarget, atMs, startsSentence)) {
      is ReadBack.Line -> {
        lane.readBack = Pair(found.utterance.id, atMs)
        voicing.remove(sessionTarget)
        lastTranslationUsable = false
        lastUnplaced = "read-back of a line said in the session's own language; voice silenced"
        return emptyList()
      }
      is ReadBack.Opening -> {
        lane.readBack = null
        lane.opening = Opening(text, atMs, atMs, sinceLastMs, found.utterance.id)
        voicing.remove(sessionTarget)
        lastTranslationUsable = true
        return decideOpening(sessionTarget, atMs, timedOut = false)
      }
      null -> {
        lane.readBack = null
        return route(text, sessionTarget, atMs, atMs, ends, sinceLastMs)
      }
    }
  }

  /** Where a sentence that is not a read-back goes: the backlog question, then [translationTarget]. [firstMs]: when its
   * first piece came (UtteranceTracker.swift `route`). */
  private fun route(text: String, sessionTarget: String, firstMs: Double, atMs: Double, ends: Boolean, sinceLastMs: Double): List<TranscriptUpdate> {
    val updates = ArrayList<TranscriptUpdate>()
    val lane = lanes.getOrPut(sessionTarget) { Lane() }
    lane.backlog?.let { backlog ->
      lane.backlog = null
      val next = utterance(backlog.next)
      val through = utterance(backlog.through)
      if (next != null && through != null) {
        // The skip reading: this sentence is the next owed line after [through], at the lag that reading gave, and the model
        // skipped at most [MAX_SKIPPED_LINES] lines in a row (UtteranceTracker.swift).
        val afterThrough = utterances.firstOrNull { it.speechStartMs > through.speechStartMs && it.translation.isEmpty() && owes(it, sessionTarget) }
        val lateStart = utterance(backlog.late)?.speechStartMs ?: Double.POSITIVE_INFINITY
        val skipped = utterances.count { it.speechStartMs >= lateStart && it.speechStartMs < through.speechStartMs && owes(it, sessionTarget) }
        // Both lags of that reading must be the connection's usual one (its known lag, else the first of them).
        val usual = lane.lagMs ?: backlog.throughLagMs
        val skipFits = skipped <= MAX_SKIPPED_LINES && Math.abs(backlog.throughLagMs - usual) <= LAG_SLACK_MS / 2 && afterThrough != null &&
          firstMs - afterThrough.speechStartMs >= MINIMUM_MODEL_LATENCY_MS &&
          Math.abs((firstMs - afterThrough.speechStartMs) - usual) <= LAG_SLACK_MS / 2 && fits(afterThrough, text)
        // The stall reading: the output runs ahead of the speech, which only a stalled connection catching up does.
        if (!skipFits && next.translation.isEmpty() && (!next.isTranslationFinal || next.id in awaiting) &&
          sinceLastMs <= BACKLOG_GAP_MS && firstMs - next.speechStartMs < backlog.lateLagMs - 1000 && fits(next, text)
        ) {
          return passBefore(next, sessionTarget, atMs) + place(text, next, sessionTarget, firstMs, atMs, ends)
        }
        updates.addAll(passThrough(through, sessionTarget, atMs))
      }
    }
    when (val placement = translationTarget(text, sessionTarget, firstMs, updates)) {
      is Placement.None -> {
        lastTranslationUsable = false
        unplacedTranslations += 1
        lastUnplaced = "no open line in another language; voice silenced"
        if (!ends) lane.nowhere = Nowhere(false, atMs)
      }
      is Placement.Held -> {
        lane.undecided = Undecided(text, firstMs, atMs, placement.late.id, placement.next.id, placement.onTime.map { it.id })
        voicing.remove(sessionTarget)
        lastTranslationUsable = true
        updates.addAll(decideUndecided(sessionTarget, atMs, timedOut = false))
      }
      is Placement.Line -> {
        val target = placement.utterance
        // A first piece placed by order while a newer owed line was on time too says nothing sure about the lag.
        val sure = target.translation.isNotEmpty() || utterances.none {
          it.speechStartMs > target.speechStartMs && it.translation.isEmpty() && owes(it, sessionTarget) && isOnTime(it, sessionTarget, firstMs)
        }
        updates.addAll(place(text, target, sessionTarget, firstMs, atMs, ends, learnsLag = sure))
      }
    }
    return updates
  }

  /** One translation per utterance, into the language not spoken; the first piece of a line sets the lag (UtteranceTracker.swift). */
  private fun place(
    text: String, target: Utterance, sessionTarget: String, firstMs: Double, atMs: Double, ends: Boolean, learnsLag: Boolean = true,
  ): List<TranscriptUpdate> {
    val readBack = target.spokenFamily == LanguageFamily.of(sessionTarget)
    val otherStream = target.translationSession.isNotEmpty() && target.translationSession != sessionTarget
    if (readBack || otherStream) {
      lastTranslationUsable = false
      if (!ends) lanes[sessionTarget]?.nowhere = Nowhere(false, atMs)
      return emptyList()
    }
    if (target.translation.isEmpty()) {
      if (target.isTranslationFinal && awaiting.remove(target.id)) target.isTranslationFinal = false
      target.translationFirstMs = firstMs
      if (learnsLag) lanes[sessionTarget]?.lagMs = firstMs - target.speechStartMs
    }
    target.translation += text
    target.translationSession = sessionTarget
    target.translationLanguage = sessionTarget
    target.translationLastMs = atMs
    lastTranslationUsable = target.isTranslationUsable
    voicing[sessionTarget] = target.id
    return listOfNotNull(update(target, isSource = false, isFinal = false, atMs = atMs))
  }

  /** Lines the session no longer owes: every line it translates older than [line], or up to and including it. Closed and
   * no longer awaited. A line in the session's own target language is the other session's (council round 6, Sol 1). */
  private fun passBefore(line: Utterance, session: String, atMs: Double) = pass(session, atMs) { it.speechStartMs < line.speechStartMs && it !== line }
  private fun passThrough(line: Utterance, session: String, atMs: Double) = pass(session, atMs) { it.speechStartMs <= line.speechStartMs }
  private fun pass(session: String, atMs: Double, older: (Utterance) -> Boolean): List<TranscriptUpdate> {
    val updates = ArrayList<TranscriptUpdate>()
    for (utterance in utterances) {
      if (!older(utterance) || !translates(utterance, session) || utterance.translation.isNotEmpty() || (utterance.isTranslationFinal && utterance.id !in awaiting)) continue
      awaiting.remove(utterance.id)
      if (!utterance.isTranslationFinal) updates.addAll(closeTranslation(utterance, atMs))
    }
    return updates
  }

  /**
   * Decides a held translation at its first sentence end or after [UNDECIDED_HOLD_MS]: the one candidate its length and
   * question mark fit gets it and the owed lines before it are passed; otherwise it goes on no line, the late line is
   * passed, and the next sentence settles the rest (UtteranceTracker.swift).
   */
  private fun decideUndecided(sessionTarget: String, atMs: Double, timedOut: Boolean): List<TranscriptUpdate> {
    val lane = lanes[sessionTarget] ?: return emptyList()
    val held = lane.undecided ?: return emptyList()
    val ends = held.text.any { it in SENTENCE_ENDS }
    if (!ends && !timedOut && atMs - held.firstMs < UNDECIDED_HOLD_MS) return emptyList()
    lane.undecided = null
    val candidates = (listOf(held.late) + held.onTime).mapNotNull(::utterance).filter { it.translation.isEmpty() }
    var fitting = candidates.filter { fits(it, held.text) }
    val agreeing = fitting.filter { agreesOnQuestion(it.source, held.text) != false }
    if (agreeing.size == 1) fitting = agreeing
    fitting.singleOrNull()?.let { target ->
      return passBefore(target, sessionTarget, atMs) + place(held.text, target, sessionTarget, held.firstMs, atMs, true)
    }
    unplacedTranslations += 1
    lastUnplaced = "${candidates.size} lines fit equally (a skipped line or a stalled connection); placed on none, voice heard"
    if (!ends) lane.nowhere = Nowhere(true, held.lastMs)
    val updates = ArrayList<TranscriptUpdate>()
    utterance(held.late)?.let { late ->
      updates.addAll(passThrough(late, sessionTarget, atMs))
      val next = utterance(held.next)
      val through = held.onTime.firstOrNull()?.let(::utterance)
      if (next != null && through != null) {
        lane.backlog = Backlog(late.id, held.firstMs - late.speechStartMs, next.id, through.id, held.firstMs - through.speechStartMs)
      }
    }
    return updates
  }

  /**
   * Decides a held opening at its first sentence end or after [UNDECIDED_HOLD_MS]: a read-back if the sentence is the whole
   * of the line it began like (and asks if the line asked), or its opening of at least six words or eight Han characters;
   * otherwise it goes where any sentence goes (UtteranceTracker.swift `decideOpening`).
   */
  private fun decideOpening(sessionTarget: String, atMs: Double, timedOut: Boolean): List<TranscriptUpdate> {
    val lane = lanes[sessionTarget] ?: return emptyList()
    val held = lane.opening ?: return emptyList()
    val end = held.text.indexOfFirst { it in SENTENCE_ENDS }
    if (end < 0 && !timedOut && atMs - held.firstMs < UNDECIDED_HOLD_MS) return emptyList()
    lane.opening = null
    val sentence = units(if (end >= 0) held.text.substring(0, end + 1) else held.text)
    utterance(held.line)?.let { line ->
      val words = units(line.source, LanguageFamily.of(sessionTarget))
      val whole = sentence == words && agreesOnQuestion(line.source, held.text) != false
      if (whole || (words.size >= sentence.size && words.subList(0, sentence.size) == sentence && atLeast(sentence, 6.0, 8.0))) {
        if (end < 0) lane.readBack = Pair(line.id, atMs)
        lastTranslationUsable = false
        lastUnplaced = "read-back of a line said in the session's own language (decided at its sentence end)"
        return emptyList()
      }
    }
    lastTranslationUsable = true
    return route(held.text, sessionTarget, held.firstMs, atMs, end >= 0, held.sinceLastMs)
  }

  /**
   * By length: not too long for a final line, and for a final line of one clause, a complete first sentence not too short
   * to be its whole translation (UtteranceTracker.swift).
   */
  private fun fits(utterance: Utterance, translation: String): Boolean {
    val source = lengthUnits(utterance.source)
    if (!utterance.isSourceFinal || source == 0) return true
    if (lengthUnits(translation) > MAX_LENGTH_RATIO * source + LENGTH_SLACK_UNITS) return false
    val clause = utterance.source.trim().trim { it in CLAUSE_MARKS }
    val end = translation.indexOfFirst { it in SENTENCE_ENDS }
    val spoken = utterance.spokenFamily
    if (clause.any { it in CLAUSE_MARKS } || end < 0 || spoken == null) return true
    val ratio = MIN_LENGTH_RATIO[if (spoken == "zh") "en" else "zh"] ?: return true
    return lengthUnits(translation.substring(0, end + 1)) >= ratio * source - LENGTH_SLACK_UNITS
  }

  /** How long after a line's speech a piece can still be its first: [ON_TIME_MS], or the known lag plus [LAG_SLACK_MS]. */
  private fun horizon(sessionTarget: String): Double = lanes[sessionTarget]?.lagMs?.let { maxOf(ON_TIME_MS, it + LAG_SLACK_MS) } ?: ON_TIME_MS

  /** A piece at [atMs] can be the line's first: within [horizon] of its speech, and not before the model could hear it. */
  private fun isOnTime(utterance: Utterance, sessionTarget: String, atMs: Double): Boolean =
    atMs - utterance.speechStartMs <= horizon(sessionTarget) && atMs - utterance.speechStartMs >= MINIMUM_MODEL_LATENCY_MS

  /** The oldest line in another language this session owes with no translation yet, that a piece at [atMs] is on time
   * for and fits by length (UtteranceTracker.swift `owedOnTime`). */
  private fun owedOnTime(text: String, sessionTarget: String, atMs: Double): Utterance? = utterances.firstOrNull {
    translates(it, sessionTarget) && owes(it, sessionTarget) && it.translation.isEmpty() &&
      (!it.isTranslationFinal || it.id in awaiting) && isOnTime(it, sessionTarget, atMs) && fits(it, text)
  }

  private sealed class ReadBack {
    class Line(val utterance: Utterance) : ReadBack()
    /** The piece opens a line said before the owed one: decided at its sentence end ([Lane.opening]). */
    class Opening(val utterance: Utterance) : ReadBack()
  }

  /**
   * The line a piece says back (UtteranceTracker.swift `readBack`): a read-back's sentence continues with any run of its
   * line; a new one is decided by ownership first. While a line in the other language is owed, on time and fits, only the
   * whole of a line said before it (agreeing on the question mark) is a read-back, and a piece that is the opening of one
   * is held to its sentence end; otherwise the whole line, a run of two words or three Han characters, or all but one in order.
   */
  private fun readBack(text: String, sessionTarget: String, atMs: Double, startsSentence: Boolean): ReadBack? {
    val family = LanguageFamily.of(sessionTarget)
    val piece = units(text)
    if (piece.isEmpty() || SpokenLanguage.family(text) != family) return null
    val frontier = utterances.lastOrNull { it.translationSession == sessionTarget && it.translation.isNotEmpty() }?.speechStartMs ?: Double.NEGATIVE_INFINITY
    val horizon = horizon(sessionTarget)
    val lines = utterances.filter {
      it.spokenFamily == family && it.speechStartMs > frontier && it.speechStartMs <= atMs - 300 && atMs - it.speechStartMs <= horizon
    }
    val run = lanes[sessionTarget]?.readBack
    if (!startsSentence && run != null) {
      utterance(run.first)?.let { line -> if (contains(units(line.source), piece)) return ReadBack.Line(line) }
    }
    if (!startsSentence) return null
    owedOnTime(text, sessionTarget, atMs)?.let { owed ->
      val earlier = lines.filter { it.speechStartMs < owed.speechStartMs }
      earlier.lastOrNull { units(it.source, family) == piece && agreesOnQuestion(it.source, text) != false }?.let { return ReadBack.Line(it) }
      return earlier.lastOrNull { val words = units(it.source, family); words.size > piece.size && words.subList(0, piece.size) == piece }?.let { ReadBack.Opening(it) }
    }
    val shortest = if (family == "zh") 3 else 2
    return lines.lastOrNull { line ->
      val words = units(line.source)
      piece == words || (piece.size >= shortest && contains(words, piece)) || (piece.size >= 3 && inOrder(piece, words) >= piece.size - 1)
    }?.let { ReadBack.Line(it) }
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
    for (session in lanes.filterValues { lane -> lane.undecided?.let { nowMs - it.firstMs >= UNDECIDED_HOLD_MS } ?: false }.keys) {
      updates.addAll(decideUndecided(session, nowMs, timedOut = true))
    }
    for (session in lanes.filterValues { lane -> lane.opening?.let { nowMs - it.firstMs >= UNDECIDED_HOLD_MS } ?: false }.keys) {
      updates.addAll(decideOpening(session, nowMs, timedOut = true))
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

  /** The line is in a language the session translates (not its target's): its candidate, as in [translationTarget]. */
  private fun translates(utterance: Utterance, session: String) = (utterance.language?.let(LanguageFamily::of) ?: "") != LanguageFamily.of(session)

  /** The session transcribed it in a language it translates: it heard it and owes its translation, in order. */
  private fun owes(utterance: Utterance, session: String): Boolean {
    val heard = SpokenLanguage.family(utterance.sourceBySession[session] ?: "") ?: return false
    return heard != LanguageFamily.of(session) && utterance.spokenFamily != LanguageFamily.of(session)
  }

  private sealed class Placement {
    class Line(val utterance: Utterance) : Placement()
    /** More than one line is consistent with everything known: held until its text decides (UtteranceTracker.swift). */
    class Held(val late: Utterance, val next: Utterance, val onTime: List<Utterance>) : Placement()
    object None : Placement()
  }

  /**
   * By order, the session's own transcripts, length, and timing last, as translationTarget in UtteranceTracker.swift.
   * [Placement.None]: it belongs to no open utterance.
   */
  private fun translationTarget(text: String, sessionTarget: String, atMs: Double, updates: MutableList<TranscriptUpdate>): Placement {
    val candidates = utterances.filter { (!it.isTranslationFinal || it.id in awaiting) && translates(it, sessionTarget) }.toMutableList()
    fun onTime(utterance: Utterance) = isOnTime(utterance, sessionTarget, atMs)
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
          val owed = candidates.drop(1).filter { owes(it, sessionTarget) && it.translation.isEmpty() }
          val newer = owed.filter { fits(it, text) && onTime(it) }
          val next = owed.firstOrNull()
          if (next != null && !onTime(oldest) && newer.isNotEmpty()) return Placement.Held(oldest, next, newer)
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
    /** On time while the lag is unknown: first translation text p95 3.2 s, at most 6.8 s, over 147 probe clips (UtteranceTracker.swift). */
    const val ON_TIME_MS = 4000.0
    const val LAG_SLACK_MS = 2500.0
    /** At most 2.6 units of translation per unit of source, plus 1: every probe line and sentence pair (360). */
    const val MAX_LENGTH_RATIO = 2.6
    const val LENGTH_SLACK_UNITS = 1.0
    /** At least this per unit of a one-clause line, less 1, for a complete first sentence (tools/live-probe/length-pairs.ts). */
    val MIN_LENGTH_RATIO = mapOf("zh" to 0.5, "en" to 0.25)
    const val UNDECIDED_HOLD_MS = 4000.0
    const val CONTINUATION_GAP_MS = 3000.0
    const val BACKLOG_GAP_MS = 3000.0
    const val MAX_SKIPPED_LINES = 2
    const val SENTENCE_ENDS = "。！？.!?"
    const val CLAUSE_MARKS = "。！？.!?,，;；"

    /** Whether both first sentences ask or both state; null when either has not ended (UtteranceTracker.swift). */
    fun agreesOnQuestion(source: String, translation: String): Boolean? {
      val sourceEnd = source.indexOfFirst { it in SENTENCE_ENDS }
      val translationEnd = translation.indexOfFirst { it in SENTENCE_ENDS }
      if (sourceEnd < 0 || translationEnd < 0) return null
      return (source[sourceEnd] in "?？") == (translation[translationEnd] in "?？")
    }

    fun contains(words: List<String>, run: List<String>): Boolean {
      if (run.isEmpty() || run.size > words.size) return false
      return (0..(words.size - run.size)).any { words.subList(it, it + run.size) == run }
    }

    /** How many of [piece]'s units appear in [words] in order. */
    fun inOrder(piece: List<String>, words: List<String>): Int {
      var found = 0
      var at = 0
      for (unit in piece) {
        val index = (at until words.size).firstOrNull { words[it] == unit } ?: continue
        found += 1
        at = index + 1
      }
      return found
    }

    /** Words (letters, digits, apostrophes) and single Han characters, as RotationRepeat's units. */
    fun units(text: String): List<String> {
      val units = ArrayList<String>()
      val word = StringBuilder()
      text.lowercase().codePoints().forEach { point ->
        when {
          ScriptRuns.isHan(point) -> {
            if (word.isNotEmpty()) { units.add(word.toString()); word.clear() }
            units.add(String(Character.toChars(point)))
          }
          Character.isLetterOrDigit(point) || point == '\''.code || point == '’'.code ->
            word.appendCodePoint(if (point == '’'.code) '\''.code else point)
          word.isNotEmpty() -> { units.add(word.toString()); word.clear() }
        }
      }
      if (word.isNotEmpty()) units.add(word.toString())
      return units
    }

    fun lengthUnits(text: String): Int = units(text).size

    /** The units of what a line said in one language (UtteranceTracker.swift `units(_:in:)`). */
    fun units(text: String, family: String): List<String> = ScriptRuns.split(text).filter { it.family == family }.flatMap { units(it.text) }

    /** At least [words] words or [han] Han characters, or the same share of a mix (RotationRepeat.atLeast). */
    fun atLeast(units: List<String>, words: Double, han: Double): Boolean {
      val count = units.count { it.codePointCount(0, it.length) == 1 && ScriptRuns.isHan(it.codePointAt(0)) }
      return (units.size - count) / words + count / han >= 1
    }
    const val LATE_TRANSLATION_MS = 45_000.0
    const val CAPTION_SILENCE_END_MS = 3000.0
    const val RETAINED = 200
  }
}
