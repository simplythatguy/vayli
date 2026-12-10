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
    /** A sentence in the words of a line said before in the session's own language while a line in the other language is
     * owed and on time: that line's translation unless the session goes on to translate the owed line too (a read-back).
     * Held off screen, its voice heard (UtteranceTracker.swift `Lane.saidAgain`). */
    var saidAgain: SaidAgain? = null
    /** The last reply in the same words placed on its line: (the line said before, the line it went on). */
    var replied: Pair<String, String>? = null
    /** A reply in the same words shown at its sentence end before anything else came for its line ([holdReply]): taken back
     * if the session's next sentence is that line's own, different translation (UtteranceTracker.swift `Lane.provisional`). */
    var provisional: Provisional? = null
    /** A translation whose line depends on where this session's held source piece goes ([heldSources]); routed once that
     * piece is placed (UtteranceTracker.swift `Lane.waiting`). */
    var waiting: Waiting? = null
    var lastPieceMs = Double.NEGATIVE_INFINITY
    /** The session's last piece left a sentence open (text after its last sentence end). */
    var midSentence = false
  }
  class Undecided(var text: String, val firstMs: Double, var lastMs: Double, val late: String, val next: String, val onTime: List<String>)
  class Nowhere(val voiced: Boolean, val lastMs: Double)
  /** [owed]: the line in the other language that was owed and on time when it began (the ownership rule decides, by that
   * line's horizon at the latest); null: the rule for a session with nothing owed (UtteranceTracker.swift `Opening`). */
  class Opening(var text: String, val firstMs: Double, var lastMs: Double, val sinceLastMs: Double, val line: String, val owed: String?)
  /** A reply in the same words as [line], taken as [owed]'s translation unless that line gets its own (UtteranceTracker.swift
   * `SaidAgain`). [shown]: the same words again after the reply was placed, run to their sentence end. */
  class SaidAgain(var text: String, val firstMs: Double, var lastMs: Double, val sinceLastMs: Double, val line: String, val owed: String, val shown: Boolean = false)
  class Waiting(var text: String, val firstMs: Double, var lastMs: Double, val sinceLastMs: Double)
  /** [text]: the owed line's translation when the reply was shown. */
  class Provisional(val owed: String, val line: String, val text: String)
  /** [through]: the line the sentence translated if the model skipped the late line, with the lag that reading gives. [text]:
   * the sentence placed on no line, kept for the line the reading gives it (UtteranceTracker.swift `Backlog`). */
  class Backlog(
    val late: String, val lateLagMs: Double, val next: String, val through: String, val throughLagMs: Double,
    var text: String, val firstMs: Double, var lastMs: Double,
  )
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

  /** The id of the utterance the latest source piece (its last part, when it was split) went to. */
  var lastSourceUtteranceId = ""
    private set
  /** Source text placed since the engine last took it ([takeSourcePlacements]), with its session, line and arrival time. */
  class SourcePlacement(val session: String, val utteranceId: String, val text: String, val atMs: Double)
  private val sourcePlacements = ArrayList<SourcePlacement>()
  /** Per session: the utterance its latest source piece (its last part) went to, and when that piece came. */
  private val lastSource = HashMap<String, Pair<String, Double>>()
  /** Per session: the pieces held off screen between a line this session has nothing on and a newer line whose language
   * is not known yet, in arrival order, each with its own time; none is ever dropped (UtteranceTracker.swift `heldSources`). */
  private class HeldSource(val text: String, val language: String, val atMs: Double, val older: String, val newer: String)
  private val heldSources = HashMap<String, ArrayList<HeldSource>>()
  /** Per session: when its latest source piece arrived, wherever it went (or while it is held). */
  private val lastSourceArrivalMs = HashMap<String, Double>()

  /**
   * Places a source piece (UtteranceTracker.swift `source`): by voice activity and the measured lag between speech and its
   * text, then continuation, language, and the older line's sentence ([sourcePlacement]). Returns what changed: one line,
   * two when the piece was split between two lines, and a held piece this one decided.
   */
  fun source(raw: String, language: String, sessionTarget: String, atMs: Double, connection: Int = 0): List<TranscriptUpdate> {
    val text = TranscriptCleaner.clean(raw)
    if (text.isBlank()) return emptyList()
    lastSourceArrivalMs[sessionTarget] = maxOf(lastSourceArrivalMs[sessionTarget] ?: Double.NEGATIVE_INFINITY, atMs)
    val updates = ArrayList<TranscriptUpdate>()
    var next: Triple<String, String, String>? = null
    when (val placement = sourcePlacement(text, sessionTarget, atMs)) {
      is Placed.Held -> heldSources.getOrPut(sessionTarget) { ArrayList() }.add(HeldSource(text, language, atMs, placement.older.id, placement.newer.id))
      is Placed.Parts -> {
        for ((target, part) in placement.parts) updates.addAll(place(part, target, language, sessionTarget, atMs, atMs))
        next = placement.parts.firstOrNull()?.let { Triple(sessionTarget, it.second, it.first.id) }
      }
    }
    // A held piece decided by this one goes in front of it on the same line: only the last text of each line goes out.
    val all = updates + decideHeldSources(atMs, next)
    return all.filterIndexed { index, update -> all.drop(index + 1).none { it.utteranceId == update.utteranceId && it.isSource == update.isSource } }
  }

  /** The source text placed since the last call, in arrival order. */
  fun takeSourcePlacements(): List<SourcePlacement> {
    val taken = sourcePlacements.sortedBy { it.atMs }
    sourcePlacements.clear()
    return taken
  }

  private fun place(text: String, target: Utterance, language: String, session: String, arrivedMs: Double, nowMs: Double): List<TranscriptUpdate> {
    sourcePlacements.add(SourcePlacement(session, target.id, text, arrivedMs))
    if ((lastSource[session]?.second ?: Double.NEGATIVE_INFINITY) <= arrivedMs) {
      lastSource[session] = Pair(target.id, arrivedMs)
      lastSourceUtteranceId = target.id
    }
    return listOfNotNull(appendSource(text, target, language, session, arrivedMs, nowMs))
  }

  /**
   * A held piece is decided by the first of (UtteranceTracker.swift `decideHeldSources`): the session's next piece, when it
   * went to the newer line and is in the held piece's language (with it when it continues the held piece's sentence, to the older line when the held piece
   * ended its sentence or the next begins a new one); language; after [SOURCE_HOLD_MS] from its own arrival, the newer
   * line. A session's held pieces are decided oldest first; one undecided keeps the later ones waiting.
   */
  private fun decideHeldSources(nowMs: Double, nextPiece: Triple<String, String, String>? = null): List<TranscriptUpdate> {
    val updates = ArrayList<TranscriptUpdate>()
    for (session in heldSources.entries.sortedBy { it.value.firstOrNull()?.atMs ?: Double.POSITIVE_INFINITY }.map { it.key }) {
     val pieces = heldSources[session]?.toList() ?: continue
     for ((index, held) in pieces.withIndex()) {
      // Only the newest held piece is followed directly by the session's next piece.
      val next = if (index == pieces.size - 1) nextPiece else null
      val family = familyOf(held.text)
      val older = utterance(held.older)
      val newer = utterance(held.newer)
      val heldEnds = held.text.trim().lastOrNull()?.let { it in SENTENCE_ENDS } == true
      val target: Utterance? = when {
        next != null && next.first == session && next.third == held.newer && older != null && newer != null && familyOf(next.second) == family &&
          (heldEnds || startsSentence(next.second) || startsMidClause(next.second)) ->
          if (startsMidClause(next.second) && !heldEnds) newer else older
        newer?.spokenFamily != null -> if (newer.spokenFamily == family) newer else older ?: newer
        older?.spokenFamily != null && older.spokenFamily != family -> newer ?: older
        nowMs - held.atMs >= SOURCE_HOLD_MS || newer == null -> newer ?: older
        else -> null
      }
      if (target == null) break
      heldSources[session]?.removeAt(0)
      if (heldSources[session]?.isEmpty() == true) heldSources.remove(session)
      val split = if (older != null && newer != null && target === older) split(held.text, newer) else null
      if (split != null && older != null && newer != null) {
        updates.addAll(place(split.first, older, held.language, session, held.atMs, nowMs))
        updates.addAll(place(split.second, newer, held.language, session, held.atMs, nowMs))
      } else {
        updates.addAll(place(held.text, target, held.language, session, held.atMs, nowMs))
      }
     }
      // The session's translation that waited for its held pieces now goes where any would.
      if (session !in heldSources) lanes[session]?.let { lane ->
        lane.waiting?.let { waiting ->
          lane.waiting = null
          updates.addAll(route(waiting.text, session, waiting.firstMs, nowMs, waiting.text.any { it in SENTENCE_ENDS }, waiting.sinceLastMs))
        }
      }
    }
    return updates
  }

  private sealed class Placed {
    class Parts(val parts: List<Pair<Utterance, String>>) : Placed()
    class Held(val older: Utterance, val newer: Utterance) : Placed()
  }

  /**
   * Which line a source piece belongs to (UtteranceTracker.swift `sourcePlacement`): the open lines voice activity and the
   * measured lag allow ([SOURCE_HEAD_MIN_MS], [SOURCE_TAIL_MAX_MS], [SOURCE_PASSED_MS], [MAX_UNITS_PER_SECOND]); between
   * the older and the newer of two, continuation, then language, then the older line's sentence (held when this session
   * has nothing on the older line and the newer line's language is unknown); a piece going to the older line is split at
   * its boundary.
   */
  private fun sourcePlacement(text: String, session: String, atMs: Double): Placed {
    val open = utterances.filter { !it.isSourceFinal }
    val previous = lastSource[session]
    val head = boundary(text)?.let { text.substring(0, it) } ?: text
    val headUnits = units(head).size
    val candidates = open.filter { line ->
      // A line made for text without detected speech has no speech to hold the words, and no end.
      if (line.startSample < 0 || line.speechStartMs > atMs - SOURCE_HEAD_MIN_MS) return@filter false
      val end = line.speechEndMs ?: return@filter true
      if (atMs - end > SOURCE_TAIL_MAX_MS) return@filter false
      if (previous != null && previous.second >= end + SOURCE_PASSED_MS) return@filter false
      val held = units(line.sourceBySession[session] ?: "").size
      held + headUnits <= 1 + MAX_UNITS_PER_SECOND * maxOf(0.0, end - line.speechStartMs) / 1000
    }
    val newer = candidates.lastOrNull()
      ?: return Placed.Parts(listOf(Pair(open.lastOrNull { it.speechStartMs <= atMs - SOURCE_HEAD_MIN_MS } ?: open.lastOrNull() ?: synthetic(atMs), text)))
    val previousLine = previous?.let { p -> candidates.firstOrNull { it.id == p.first } }
    if (candidates.size == 1 || previousLine === newer) return Placed.Parts(listOf(Pair(newer, text)))
    val older = previousLine ?: candidates[candidates.size - 2]
    val olderText = (older.sourceBySession[session] ?: "").trim()
    val olderOpen = olderText.isNotEmpty() && olderText.last() !in SENTENCE_ENDS
    val headFamily = familyOf(head)
    val olderFamily = older.spokenFamily
    val newerFamily = newer.spokenFamily
    val toOlder = when {
      olderOpen && startsMidClause(head) -> true
      olderFamily != null && olderFamily != headFamily && (newerFamily == null || newerFamily == headFamily) -> false
      newerFamily != null && newerFamily != headFamily && (olderFamily == null || olderFamily == headFamily) -> true
      olderText.isEmpty() && newerFamily == null -> return Placed.Held(older, newer)
      else -> olderOpen
    }
    if (!toOlder) return Placed.Parts(listOf(Pair(newer, text)))
    val split = split(text, newer) ?: return Placed.Parts(listOf(Pair(older, text)))
    return Placed.Parts(listOf(Pair(older, split.first), Pair(newer, split.second)))
  }

  /** A piece going to the older of two lines, split at its boundary, unless the newer line is known to be in another
   * language than what follows it. */
  private fun split(text: String, newer: Utterance): Pair<String, String>? {
    val at = boundary(text) ?: return null
    val rest = text.substring(at)
    if (newer.spokenFamily != null && newer.spokenFamily != familyOf(rest)) return null
    return Pair(text.substring(0, at), rest)
  }

  /** Adds a source piece (or part of one) to its utterance, in arrival order; the update to send, if what is shown changed. */
  private fun appendSource(text: String, target: Utterance, language: String, sessionTarget: String, arrivedMs: Double, atMs: Double): TranscriptUpdate? {
    val shownBefore = target.source
    val pieces = target.piecesBySession.getOrPut(sessionTarget) { ArrayList() }
    pieces.add(pieces.indexOfLast { it.second <= arrivedMs } + 1, Pair(text, arrivedMs))
    if (language.isNotEmpty()) target.languageBySession[sessionTarget] = language
    val spoken = target.sourceLanguage
    if (spoken.isNotEmpty()) target.language = spoken
    // A translation taken before the spoken language was known, in that language, was a read-back.
    if (spoken.isNotEmpty() && target.translationSession.isNotEmpty() && LanguageFamily.of(target.translationSession) == LanguageFamily.of(spoken)) {
      target.translation = ""
      target.translationSession = ""
      target.translationLanguage = ""
    }
    target.sourceLastMs = maxOf(target.sourceLastMs, arrivedMs)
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
    lane.waiting?.let { waiting ->
      waiting.text += text
      waiting.lastMs = atMs
      lastTranslationUsable = true
      return emptyList()
    }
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
    val updates = ArrayList<TranscriptUpdate>()
    val family = LanguageFamily.of(sessionTarget)
    val replied = lane.replied
    if (startsSentence && lane.saidAgain == null && replied != null) {
      lane.replied = null
      val words = utterance(replied.first)?.let { units(it.source, family) } ?: emptyList()
      val owed = utterance(replied.second)
      if (owed != null && words.isNotEmpty() && readBackUnits(owed.translation) == words && startsWith(words, readBackUnits(text))) {
        lane.saidAgain = if (ends) null else SaidAgain(text, atMs, atMs, sinceLastMs, replied.first, replied.second, shown = true)
        if (ends) lane.provisional = null
        lastTranslationUsable = true
        return emptyList()
      }
    }
    val shown = lane.provisional
    if (startsSentence && lane.saidAgain == null && shown != null) {
      lane.provisional = null
      // A reply shown early; a new sentence that is neither a newer line's nor the rest of the reply is the owed line's own
      // translation: the reply was the earlier line said back and is taken off the line (UtteranceTracker.swift).
      val owed = utterance(shown.owed)
      val line = utterance(shown.line)
      if (owed != null && line != null && owed.translation == shown.text && !canGoPast(owed, text, sessionTarget, atMs) &&
        !goesOn(owed, line, text, sessionTarget)
      ) {
        takeBack(owed, sessionTarget)
      }
    }
    lane.saidAgain?.let { held ->
      val words = utterance(held.line)?.let { units(it.source, family) } ?: emptyList()
      if (!startsSentence) {
        // The sentence goes on in the line's words: still held (words already shown end with their sentence).
        if (startsWith(words, readBackUnits(held.text + text))) {
          held.text += text
          held.lastMs = atMs
          if (held.shown) {
            if (ends) {
              lane.saidAgain = null
              lane.provisional = null
            }
            lastTranslationUsable = true
            return emptyList()
          }
          return holdReply(held, sessionTarget, atMs)
        }
        // It goes on in other words: the owed line's translation, the reply first when the owed line opens with the earlier
        // line's words and the whole still fits it by length (UtteranceTracker.swift).
        lane.saidAgain = null
        val owed = utterance(held.owed)
        if (held.shown && owed != null) {
          lastTranslationUsable = true
          val provisional = lane.provisional
          lane.provisional = null
          // A reply shown early is replaced by this whole sentence, the line's own translation with its opening.
          if (provisional != null && provisional.owed == owed.id && owed.translation == provisional.text) {
            takeBack(owed, sessionTarget)
            return place(held.text + text, owed, sessionTarget, held.firstMs, atMs, ends)
          }
          return place(text, owed, sessionTarget, atMs, atMs, ends)
        }
        val line = utterance(held.line)
        if (owed != null && line != null && opensWith(owed, line) &&
          lengthUnits(held.text + text) <= MAX_LENGTH_RATIO * lengthUnits(owed.source) + LENGTH_SLACK_UNITS
        ) {
          updates.addAll(placeReply(held, owed, sessionTarget, atMs))
        }
      } else if (words.isNotEmpty() && words == readBackUnits(text)) {
        // The same words again: the first was the line said back, this is the reply. Held in its place, from now.
        return holdReply(SaidAgain(text, atMs, atMs, sinceLastMs, held.line, held.owed), sessionTarget, atMs)
      } else if (words.isNotEmpty() && startsWith(words, readBackUnits(text))) {
        // Their opening: the same words again in pieces, or an answer that opens like the line; decided at its sentence end.
        lane.saidAgain = null
        lane.opening = Opening(text, atMs, atMs, sinceLastMs, held.line, held.owed)
        voicing.remove(sessionTarget)
        lastTranslationUsable = true
        return decideOpening(sessionTarget, atMs, timedOut = false)
      } else if (readBack(text, sessionTarget, atMs, startsSentence = true) == null) {
        // A new sentence that is not a read-back decides it: the reply is the owed line's when this can be a newer line's, or
        // is the rest of the reply (the owed line opens with the earlier line's words); otherwise it was a read-back.
        lane.saidAgain = null
        val owed = utterance(held.owed)
        val line = utterance(held.line)
        if (owed != null && (canGoPast(owed, text, sessionTarget, atMs) || (line != null && goesOn(owed, line, text, sessionTarget)))) {
          updates.addAll(placeReply(held, owed, sessionTarget, atMs))
        }
      }
    }
    val nowhere = lane.nowhere
    if (nowhere != null && sinceLastMs <= CONTINUATION_GAP_MS) {
      lane.nowhere = if (ends) null else Nowhere(nowhere.voiced, atMs)
      // The rest of a sentence the backlog question keeps ([Backlog.text]).
      lane.backlog?.let { if (nowhere.voiced) { it.text += text; it.lastMs = atMs } }
      lastTranslationUsable = nowhere.voiced
      return updates
    }
    lane.nowhere = null
    when (val found = readBack(text, sessionTarget, atMs, startsSentence)) {
      is ReadBack.Line -> {
        lane.readBack = Pair(found.utterance.id, atMs)
        voicing.remove(sessionTarget)
        lastTranslationUsable = false
        lastUnplaced = "read-back of a line said in the session's own language; voice silenced"
        return updates
      }
      is ReadBack.Said -> {
        lane.readBack = null
        voicing.remove(sessionTarget)
        return updates + holdReply(SaidAgain(text, atMs, atMs, sinceLastMs, found.utterance.id, found.owed.id), sessionTarget, atMs)
      }
      is ReadBack.Opening -> {
        lane.readBack = null
        lane.opening = Opening(text, atMs, atMs, sinceLastMs, found.utterance.id, found.owed?.id)
        voicing.remove(sessionTarget)
        lastTranslationUsable = true
        return updates + decideOpening(sessionTarget, atMs, timedOut = false)
      }
      null -> {
        lane.readBack = null
        return updates + route(text, sessionTarget, atMs, atMs, ends, sinceLastMs)
      }
    }
  }

  /** Puts a reply in the same words on its line; nothing is added when the line already shows those words. */
  private fun placeReply(held: SaidAgain, owed: Utterance, sessionTarget: String, atMs: Double): List<TranscriptUpdate> {
    val words = utterance(held.line)?.let { units(it.source, LanguageFamily.of(sessionTarget)) } ?: emptyList()
    lanes[sessionTarget]?.replied = Pair(held.line, owed.id)
    if (owed.translation.isNotEmpty() && readBackUnits(owed.translation) == words) {
      voicing[sessionTarget] = owed.id
      return emptyList()
    }
    return place(held.text, owed, sessionTarget, held.firstMs, atMs, held.text.any { it in SENTENCE_ENDS })
  }

  /** Holds a reply in the same words ([Lane.saidAgain]), or shows it at once when nothing else can own it: its sentence has
   * ended, the owed line's speech and this session's transcript sentence of it have ended, it can be that line's whole
   * translation, and no newer line is owed (UtteranceTracker.swift `holdReply`, council round 8). */
  private fun holdReply(held: SaidAgain, sessionTarget: String, atMs: Double): List<TranscriptUpdate> {
    lastTranslationUsable = true
    val lane = lanes[sessionTarget] ?: return emptyList()
    val owed = utterance(held.owed)
    val transcribed = (owed?.sourceBySession?.get(sessionTarget) ?: "").trim().lastOrNull()?.let { it in SENTENCE_ENDS } ?: false
    if (held.shown || held.text.none { it in SENTENCE_ENDS } || owed == null || owed.translation.isNotEmpty() || !transcribed ||
      !fitsWhole(owed, held.text) ||
      utterances.any { it.speechStartMs > owed.speechStartMs && translates(it, sessionTarget) && owes(it, sessionTarget) && it.translation.isEmpty() }
    ) {
      lane.saidAgain = held
      return emptyList()
    }
    lane.saidAgain = null
    val updates = placeReply(held, owed, sessionTarget, atMs)
    lane.provisional = Provisional(owed.id, held.line, owed.translation)
    return updates
  }

  /** Takes a reply shown early off its line and reopens the line for its own translation (UtteranceTracker.swift). */
  private fun takeBack(owed: Utterance, sessionTarget: String) {
    owed.translation = ""
    owed.translationSession = ""
    owed.translationLanguage = ""
    owed.translationFirstMs = null
    owed.isTranslationFinal = false
    if (voicing[sessionTarget] == owed.id) voicing.remove(sessionTarget)
  }

  /** The owed line opens with the words the earlier line was given in its language (UtteranceTracker.swift `opensWith`). */
  private fun opensWith(owed: Utterance, line: Utterance): Boolean {
    val family = owed.spokenFamily ?: return false
    val heard = units(line.translation, family)
    return heard.isNotEmpty() && startsWith(units(owed.source, family), heard)
  }

  /** A new sentence is the rest of a reply in the earlier line's words: the owed line opens with them, and the sentence does
   * not begin with them again (UtteranceTracker.swift `goesOn`). */
  private fun goesOn(owed: Utterance, line: Utterance, sentence: String, sessionTarget: String): Boolean =
    opensWith(owed, line) && !startsWith(readBackUnits(sentence), units(line.source, LanguageFamily.of(sessionTarget)))

  /** A new sentence can go past [owed] to a newer line it owes, has no translation for, fits, and can have begun. */
  private fun canGoPast(owed: Utterance, text: String, sessionTarget: String, atMs: Double): Boolean = utterances.any {
    it.speechStartMs > owed.speechStartMs && translates(it, sessionTarget) && owes(it, sessionTarget) && it.translation.isEmpty() &&
      canBegin(it, sessionTarget, atMs) && fits(it, text)
  }

  /** A piece at [atMs] can be the first of the line's translation: it began [TRANSLATION_HEAD_MIN_MS] before, and the session
   * has sent source text since the line's first words could be in it (UtteranceTracker.swift `canBegin`). */
  private fun canBegin(line: Utterance, sessionTarget: String, atMs: Double): Boolean =
    atMs - line.speechStartMs >= TRANSLATION_HEAD_MIN_MS &&
      (lastSourceArrivalMs[sessionTarget] ?: Double.NEGATIVE_INFINITY) >= line.speechStartMs + SOURCE_HEAD_MIN_MS

  /** The owed line's horizon: the latest a reply in the same words or a held opening waits. */
  private fun owedDeadline(owed: String?, sessionTarget: String): Double? = owed?.let(::utterance)?.let { it.speechStartMs + horizon(sessionTarget) }

  /** Whether [translation] can be the whole of the line's translation: the line's speech has ended, and by length both
   * ways, whatever its clauses (UtteranceTracker.swift `fitsWhole`). */
  private fun fitsWhole(utterance: Utterance, translation: String): Boolean {
    if (utterance.speechEndMs == null) return false
    val source = lengthUnits(utterance.source)
    val spoken = utterance.spokenFamily ?: return true
    val ratio = MIN_LENGTH_RATIO[if (spoken == "zh") "en" else "zh"] ?: return true
    if (source == 0) return true
    val length = lengthUnits(translation)
    return length <= MAX_LENGTH_RATIO * source + LENGTH_SLACK_UNITS && length >= ratio * source - LENGTH_SLACK_UNITS
  }

  private fun startsWith(words: List<String>, prefix: List<String>) = words.size >= prefix.size && words.subList(0, prefix.size) == prefix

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
          // The held sentence was the late line's own, late: it goes there (a closed line, closed again).
          val late = utterance(backlog.late)
          if (late != null && late.translation.isEmpty() && translates(late, sessionTarget)) {
            updates.addAll(place(backlog.text, late, sessionTarget, backlog.firstMs, atMs, true, learnsLag = false))
            if (late.isTranslationFinal) updates.addAll(closeTranslation(late, atMs))
          }
          return updates + passBefore(next, sessionTarget, atMs) + place(text, next, sessionTarget, firstMs, atMs, ends)
        }
        // Otherwise the skip reading: confirmed by this sentence, the held sentence goes on [through].
        if (skipFits) updates.addAll(placeSkipped(backlog, through, sessionTarget, atMs))
        updates.addAll(passThrough(through, sessionTarget, atMs))
      }
    }
    when (val placement = translationTarget(text, sessionTarget, firstMs, updates)) {
      is Placement.WaitForSource -> {
        lane.waiting = Waiting(text, firstMs, atMs, sinceLastMs)
        voicing.remove(sessionTarget)
        lastTranslationUsable = true
      }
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

  /** The sentence the backlog question kept, on the line the skip reading gives it, when that line still waits for it. */
  private fun placeSkipped(backlog: Backlog, through: Utterance, sessionTarget: String, atMs: Double): List<TranscriptUpdate> {
    if (through.translation.isNotEmpty() || (through.isTranslationFinal && through.id !in awaiting)) return emptyList()
    return place(backlog.text, through, sessionTarget, backlog.firstMs, atMs, backlog.text.any { it in SENTENCE_ENDS }, learnsLag = false)
  }

  /** The backlog question with no next sentence within [BACKLOG_GAP_MS]: the skip reading, at the usual lag and with at most
   * [MAX_SKIPPED_LINES] skipped (UtteranceTracker.swift `settleBacklog`). */
  private fun settleBacklog(sessionTarget: String, nowMs: Double): List<TranscriptUpdate> {
    val lane = lanes[sessionTarget] ?: return emptyList()
    val backlog = lane.backlog ?: return emptyList()
    if (lane.nowhere != null || lane.undecided != null || nowMs - backlog.lastMs <= BACKLOG_GAP_MS) return emptyList()
    lane.backlog = null
    val through = utterance(backlog.through) ?: return emptyList()
    val lateStart = utterance(backlog.late)?.speechStartMs ?: Double.POSITIVE_INFINITY
    val skipped = utterances.count { it.speechStartMs >= lateStart && it.speechStartMs < through.speechStartMs && owes(it, sessionTarget) }
    if (skipped > MAX_SKIPPED_LINES || Math.abs(backlog.throughLagMs - (lane.lagMs ?: backlog.throughLagMs)) > LAG_SLACK_MS / 2) return emptyList()
    return placeSkipped(backlog, through, sessionTarget, nowMs)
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
        lane.backlog = Backlog(late.id, held.firstMs - late.speechStartMs, next.id, through.id, held.firstMs - through.speechStartMs,
          held.text, held.firstMs, held.lastMs)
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
    if (end < 0 && !timedOut && atMs - held.firstMs < UNDECIDED_HOLD_MS && atMs < (owedDeadline(held.owed, sessionTarget) ?: Double.POSITIVE_INFINITY)) return emptyList()
    lane.opening = null
    val sentence = readBackUnits(if (end >= 0) held.text.substring(0, end + 1) else held.text)
    utterance(held.line)?.let { line ->
      val family = LanguageFamily.of(sessionTarget)
      val words = units(line.source, family)
      val whole = sentence == words && agreesOnQuestion(line.source, held.text) != false
      // The whole of a line, while a line is owed that it can be the whole translation of: decided by what comes next.
      val owed = held.owed?.let(::utterance)
      if (whole && owed != null && owed.translation.isEmpty() && agreesOnQuestion(owed.source, held.text) != false) {
        return holdReply(SaidAgain(held.text, held.firstMs, held.lastMs, held.sinceLastMs, line.id, owed.id), sessionTarget, atMs)
      }
      val readBack = if (held.owed != null) {
        whole || (words.size >= sentence.size && words.subList(0, sentence.size) == sentence && atLeast(sentence, 6.0, 8.0))
      } else {
        sentence == words || (sentence.size >= shortestRun(family) && contains(words, sentence)) ||
          (sentence.size >= 3 && inOrder(sentence, words) >= sentence.size - 1)
      }
      if (readBack) {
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

  /** A piece at [atMs] can be the line's first: within [horizon] of its speech, and not before the model could hear it
   * ([TRANSLATION_HEAD_MIN_MS], the earliest first piece measured; R8). */
  private fun isOnTime(utterance: Utterance, sessionTarget: String, atMs: Double): Boolean =
    atMs - utterance.speechStartMs <= horizon(sessionTarget) && atMs - utterance.speechStartMs >= TRANSLATION_HEAD_MIN_MS

  /** The oldest line in another language this session owes with no translation yet, that a piece at [atMs] is on time
   * for and fits by length (UtteranceTracker.swift `owedOnTime`). */
  private fun owedOnTime(text: String, sessionTarget: String, atMs: Double): Utterance? = utterances.firstOrNull {
    translates(it, sessionTarget) && owes(it, sessionTarget) && it.translation.isEmpty() &&
      (!it.isTranslationFinal || it.id in awaiting) && isOnTime(it, sessionTarget, atMs) && fits(it, text)
  }

  private sealed class ReadBack {
    class Line(val utterance: Utterance) : ReadBack()
    /** The piece opens a line said before: decided at its sentence end ([Lane.opening]). [owed]: a line in the other
     * language was owed and on time. */
    class Opening(val utterance: Utterance, val owed: Utterance?) : ReadBack()
    /** The whole of a line said in the session's language while [owed] is owed: its translation unless [owed] gets its own. */
    class Said(val utterance: Utterance, val owed: Utterance) : ReadBack()
  }

  /**
   * The line a piece says back (UtteranceTracker.swift `readBack`): a read-back's sentence continues with any run of its
   * line; a new one is decided by ownership first. While a line in the other language is owed, on time and fits, only the
   * whole of a line said before it (agreeing on the question mark) is a read-back, and a piece that is the opening of one
   * is held to its sentence end; otherwise the whole line, a run of two words or three Han characters, or all but one in order.
   */
  private fun readBack(text: String, sessionTarget: String, atMs: Double, startsSentence: Boolean): ReadBack? {
    val family = LanguageFamily.of(sessionTarget)
    val piece = readBackUnits(text)
    // A piece without letters (" $20.") is in no script: it can only continue a read-back's sentence.
    val lettered = SpokenLanguage.family(text)
    if (piece.isEmpty() || (lettered != null && lettered != family)) return null
    val frontier = utterances.lastOrNull { it.translationSession == sessionTarget && it.translation.isNotEmpty() }?.speechStartMs ?: Double.NEGATIVE_INFINITY
    val horizon = horizon(sessionTarget)
    val said = utterances.filter { it.spokenFamily == family && it.speechStartMs > frontier && it.speechStartMs <= atMs - 300 }
    val lines = said.filter { atMs - it.speechStartMs <= horizon }
    // Long lines said back late (UtteranceTracker.swift `readBackLateMs`).
    val late = said.filter {
      atMs - it.speechStartMs > horizon && atMs - (it.speechEndMs ?: it.sourceLastMs) <= READ_BACK_LATE_MS && atLeast(units(it.source, family), 4.0, 5.0)
    }
    val run = lanes[sessionTarget]?.readBack
    if (!startsSentence && run != null) {
      utterance(run.first)?.let { line -> if (contains(readBackUnits(line.source), piece)) return ReadBack.Line(line) }
    }
    if (!startsSentence || lettered == null) return null
    owedOnTime(text, sessionTarget, atMs)?.let { owed ->
      // Lines said before the owed line, and long lines said after it.
      val earlier = (late + lines).filter { it.speechStartMs < owed.speechStartMs || atLeast(units(it.source, family), 4.0, 5.0) }
      earlier.lastOrNull { units(it.source, family) == piece && agreesOnQuestion(it.source, text) != false }?.let {
        return if (agreesOnQuestion(owed.source, text) != false) ReadBack.Said(it, owed) else ReadBack.Line(it)
      }
      // A late line's opening needs two units: one Han character (我, 你) opens too many lines to hold a translation for.
      return earlier.lastOrNull { line ->
        val words = units(line.source, family)
        words.size > piece.size && words.subList(0, piece.size) == piece && (piece.size >= 2 || lines.any { it === line })
      }?.let { ReadBack.Opening(it, owed = owed) }
    }
    val shortest = shortestRun(family)
    lines.lastOrNull { line ->
      val words = readBackUnits(line.source)
      piece == words || (piece.size >= shortest && contains(words, piece)) || (piece.size >= 3 && inOrder(piece, words) >= piece.size - 1)
    }?.let { return ReadBack.Line(it) }
    late.lastOrNull { line ->
      val words = readBackUnits(line.source)
      piece == words || (piece.size >= LATE_RUN_UNITS && contains(words, piece))
    }?.let { return ReadBack.Line(it) }
    // Too short to tell (two Han characters), but the opening of a recent line: decided at its sentence end.
    return (lines + late).lastOrNull { line ->
      val words = units(line.source, family)
      piece.size >= 2 && words.size > piece.size && words.subList(0, piece.size) == piece
    }?.let { ReadBack.Opening(it, owed = null) }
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
    val updates = ArrayList(decideHeldSources(nowMs))
    for (session in lanes.filterValues { lane -> lane.undecided?.let { nowMs - it.firstMs >= UNDECIDED_HOLD_MS } ?: false }.keys.sorted()) {
      updates.addAll(decideUndecided(session, nowMs, timedOut = true))
    }
    for (session in lanes.filter { (session, lane) ->
      lane.opening?.let { nowMs - it.firstMs >= UNDECIDED_HOLD_MS || nowMs >= (owedDeadline(it.owed, session) ?: Double.POSITIVE_INFINITY) } ?: false
    }.keys.sorted()) {
      updates.addAll(decideOpening(session, nowMs, timedOut = true))
    }
    for (session in lanes.keys.sorted()) updates.addAll(settleBacklog(session, nowMs))
    // A reply in the same words nothing decided by the owed line's horizon is that line's translation, decided once the owed
    // line's speech has ended and shown only if it can be its whole translation (UtteranceTracker.swift).
    for (session in lanes.keys.sorted()) {
      val lane = lanes[session] ?: continue
      val held = lane.saidAgain ?: continue
      if (held.shown) {
        if (nowMs - held.lastMs > CONTINUATION_GAP_MS) lane.saidAgain = null
        continue
      }
      if (nowMs < (owedDeadline(held.owed, session) ?: Double.NEGATIVE_INFINITY)) continue
      val owed = utterance(held.owed)
      if (owed == null) {
        lane.saidAgain = null
        continue
      }
      if (owed.speechEndMs == null) continue
      lane.saidAgain = null
      if (fitsWhole(owed, held.text)) updates.addAll(placeReply(held, owed, session, nowMs))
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
    /** The line is the one this session's held source piece may go to: decided when that piece is placed. */
    object WaitForSource : Placement()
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
        // Handed over once the next line can have begun its translation ([canBegin]).
        oldest.translation.isNotEmpty() -> (finishedSentence || ranLong) && canBegin(next, sessionTarget, atMs)
        !owes(oldest, sessionTarget) && heldSources[sessionTarget]?.any { it.older == oldest.id } == true -> return Placement.WaitForSource
        // A session translates only what it transcribed, in order: once it has transcribed a newer line, it will not come back.
        !owes(oldest, sessionTarget) -> canBegin(next, sessionTarget, atMs) || candidates.drop(1).any { owes(it, sessionTarget) }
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
    /** Source placement, measured on every rebuildable recorded probe run (UtteranceTracker.swift, tests/swift/sourcelag):
     * a line's first words at least 647 ms after its speech began; its last words 0.52-1.88 s after it ended; a piece 700 ms
     * or more after a line's end held its last words or came after the piece that did (651 ms at most); at most 6 units a
     * second of speech in the recordings. */
    const val SOURCE_HEAD_MIN_MS = 600.0
    const val SOURCE_TAIL_MAX_MS = 1900.0
    const val SOURCE_PASSED_MS = 700.0
    const val MAX_UNITS_PER_SECOND = 8.0
    const val SOURCE_HOLD_MS = 1500.0
    /** A long line stays a read-back candidate this long after its end, for a whole-line, opening or 4-unit match. */
    const val READ_BACK_LATE_MS = 8000.0
    const val LATE_RUN_UNITS = 4
    /** The earliest a line's first translation piece came after it began: 885 ms over 59 first pieces of the nine labelled
     * runs (UtteranceTracker.swift `translationHeadMinMs`). */
    const val TRANSLATION_HEAD_MIN_MS = 850.0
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

    fun shortestRun(family: String) = if (family == "zh") 3 else 2

    /** Units with English contractions read in full, for comparing a piece with a line (UtteranceTracker.swift). */
    fun readBackUnits(text: String): List<String> = units(text).flatMap(::expanded)

    private val PRONOUNS = setOf("he", "she", "it", "that", "there", "here", "what", "who", "where", "how")
    private val SUFFIXES = listOf("n't" to "not", "'re" to "are", "'m" to "am", "'ll" to "will", "'ve" to "have", "'d" to "would")
    private fun expanded(unit: String): List<String> {
      when (unit) {
        "can't" -> return listOf("can", "not")
        "won't" -> return listOf("will", "not")
        "let's" -> return listOf("let", "us")
      }
      for ((suffix, word) in SUFFIXES) if (unit.endsWith(suffix) && unit.length > suffix.length) return listOf(unit.dropLast(suffix.length), word)
      if (unit.endsWith("'s") && unit.dropLast(2) in PRONOUNS) return listOf(unit.dropLast(2), "is")
      return listOf(unit)
    }

    /** `zh` or `en`: the piece's language, or the one a mishearing most likely was. */
    fun familyOf(text: String): String = SpokenLanguage.family(text) ?: SpokenLanguage.guess(listOf(text))

    /** After the first sentence end that more words follow, else where the script changes (UtteranceTracker.swift `boundary`). */
    fun boundary(text: String): Int? {
      for (index in text.indices) {
        if (text[index] in SENTENCE_ENDS && units(text.substring(index + 1)).isNotEmpty()) return index + 1
      }
      val runs = ScriptRuns.split(text)
      if (runs.size < 2) return null
      return text.length - runs.drop(1).sumOf { it.text.length }
    }

    /** The first word is English with a capital, and not "I". */
    fun startsSentence(text: String): Boolean {
      val word = text.trim().takeWhile { it.isLetter() || it == '\'' || it == '’' }
      val first = word.firstOrNull() ?: return false
      if (first !in 'A'..'Z') return false
      return !(word == "I" || word.startsWith("I'") || word.startsWith("I’"))
    }

    /** The first word is English in lower case. */
    fun startsMidClause(text: String): Boolean {
      val first = text.codePoints().toArray().firstOrNull { Character.isLetterOrDigit(it) || ScriptRuns.isHan(it) } ?: return false
      return first in 'a'.code..'z'.code
    }

    /** The units of what a line said in one language (UtteranceTracker.swift `units(_:in:)`). */
    fun units(text: String, family: String): List<String> = ScriptRuns.split(text).filter { it.family == family }.flatMap { readBackUnits(it.text) }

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
