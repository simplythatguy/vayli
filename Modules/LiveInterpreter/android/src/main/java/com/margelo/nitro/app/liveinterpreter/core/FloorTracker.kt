package com.margelo.nitro.app.liveinterpreter.core

/** Thresholds for telling a reaction from a turn (ReactionSettings in FloorTracker.swift). */
data class ReactionSettings(
  val maxSpeechMs: Double = 1200.0,
  val maxZh: Int = 4,
  val maxEn: Int = 4,
  val gapMs: Double = 2500.0,
  val resumeMs: Double = 1500.0,
  val silenceMs: Double = 700.0,
  val splitGapMs: Double = 2500.0,
  val sourceLagMs: Double = 900.0,
  val msPerWord: Double = 300.0,
  val msPerHan: Double = 220.0,
)

data class ReactionSignals(
  val session: String,
  val utteranceId: String,
  val family: String,
  val text: String,
  val holderFamily: String,
  val startMs: Double,
  val endMs: Double,
  val speechMs: Double,
  val units: Int,
  val isShort: Boolean,
  val overlapsHolder: Boolean,
  val holderResumed: Boolean,
  val afterQuestion: Boolean,
  val decision: Decision,
  /** The run itself asks something (ends in ?/？ or a question particle): a turn, never a reaction. */
  val asksQuestion: Boolean = false,
) {
  /**
   * CANDIDATE: behaviour says reaction, but the line is no reaction by its own form ("her phone died",
   * 外卖到了): never finalised here; its voice plays and the app's core decides it (FloorTracker.swift).
   */
  enum class Decision { PENDING, REACTION, CANDIDATE, TURN, EMBEDDED }
}

/**
 * Reactions by behaviour, never word lists. Same rules as FloorTracker.swift, including the voice
 * boundary: where two utterances have sure, different voices ([voice]), text in one script is two runs;
 * an unsure voice adds no boundary. Runs are rebuilt from the pieces at every call.
 */
class FloorTracker(var settings: ReactionSettings = ReactionSettings()) {
  data class Run(var family: String, var text: String, var units: Int, val startMs: Double, var endMs: Double, val utteranceId: String, var voice: String? = null)

  /** One input piece in one script; `family` empty for text with no script, which joins the run before it. */
  private class Piece(val family: String, val text: String, val units: Int, val atMs: Double, val utteranceId: String)

  private val piecesBySession = LinkedHashMap<String, MutableList<Piece>>()
  /** Sure voices by utterance. */
  private val voices = LinkedHashMap<String, String?>()
  private val finals = HashMap<String, ReactionSignals.Decision>()

  fun source(session: String, text: String, atMs: Double, utteranceId: String) {
    val pieces = piecesBySession.getOrPut(session) { ArrayList() }
    val split = ScriptRuns.split(text)
    if (split.isEmpty()) pieces.add(Piece("", text, 0, atMs, utteranceId))
    for (piece in split) pieces.add(Piece(piece.family, piece.text, piece.units, atMs, utteranceId))
    pieces.removeAll { atMs - it.atMs > KEEP_MS }
    if (finals.size > 256) finals.clear()
  }

  /** The utterance's voice: a sure speaker, or null when unsure (no boundary). */
  fun voice(utteranceId: String, speakerId: String?) {
    voices[utteranceId] = speakerId
    while (voices.size > 200) voices.remove(voices.keys.first())
  }

  /** The runs of each session as known now. */
  val runsBySession: Map<String, List<Run>> get() = piecesBySession.mapValues { runs(it.value) }

  private fun runs(pieces: List<Piece>): List<Run> {
    val runs = ArrayList<Run>()
    for (piece in pieces) {
      if (piece.family.isEmpty()) {
        runs.lastOrNull()?.let { it.text += piece.text }
        continue
      }
      val voice = voices[piece.utteranceId]
      val last = runs.lastOrNull()
      if (last != null && last.family == piece.family && piece.atMs - last.endMs <= settings.splitGapMs &&
        (voice == null || last.voice == null || voice == last.voice)) {
        last.text += piece.text
        last.units += piece.units
        last.endMs = piece.atMs
        if (last.voice == null) last.voice = voice
      } else {
        runs.add(Run(piece.family, piece.text, piece.units, piece.atMs, piece.atMs, piece.utteranceId, voice))
      }
    }
    return runs
  }

  fun holderFamily(nowMs: Double, lastSpeechMs: Double, speechKnownSinceMs: Double): String? {
    val all = runsBySession
    return all.keys.mapNotNull { classify(it, all[it].orEmpty(), nowMs, lastSpeechMs, speechKnownSinceMs).second }.maxByOrNull { it.endMs }?.family
  }

  fun signals(nowMs: Double, lastSpeechMs: Double, speechKnownSinceMs: Double): List<ReactionSignals> {
    val all = runsBySession
    return all.keys.sorted().flatMap { classify(it, all[it].orEmpty(), nowMs, lastSpeechMs, speechKnownSinceMs).first }
  }

  private fun classify(session: String, runs: List<Run>, nowMs: Double, lastSpeechMs: Double, speechKnownSinceMs: Double): Pair<List<ReactionSignals>, Run?> {
    var holder: Run? = null
    val signals = ArrayList<ReactionSignals>()
    for ((index, run) in runs.withIndex()) {
      val current = holder
      if (current == null || !otherSide(current, run)) {
        holder = run
        continue
      }
      // Another sure voice in the same script is another person: never a word inside the holder's sentence.
      val sameScript = current.family == run.family
      val perUnit = if (run.family == "zh") settings.msPerHan else settings.msPerWord
      val speechMs = maxOf(run.endMs - run.startMs, run.units * perUnit)
      val limit = if (run.family == "zh") settings.maxZh else settings.maxEn
      val isShort = run.units <= limit && speechMs <= settings.maxSpeechMs
      val overlaps = run.startMs - current.endMs <= settings.gapMs
      val afterQuestion = isQuestion(current.text)
      // The line's own form, the same rule as the learning core's (LineForm): asks for or gives something → a turn.
      val form = LineForm(run.text, run.family)
      val asksQuestion = form.asks
      val next = runs.getOrNull(index + 1)
      val resumed = next != null && next.startMs - run.endMs <= settings.resumeMs
      val key = "$session|${run.family}|${run.startMs.toLong()}"
      var decision = when {
        !isShort || !overlaps || afterQuestion -> ReactionSignals.Decision.TURN
        !sameScript && !endsClause(current.text) -> ReactionSignals.Decision.EMBEDDED
        // 多少钱 / "What time?" / "the blue one": someone asks for or gives something; an echo question waits for behaviour.
        form.turn -> ReactionSignals.Decision.TURN
        // Sure only when its form makes it a reaction, as the core decides with no meaning check (S7).
        next != null -> when {
          !resumed -> ReactionSignals.Decision.TURN
          form.reacts || form.echo -> ReactionSignals.Decision.REACTION
          else -> ReactionSignals.Decision.CANDIDATE
        }
        nowMs - run.endMs > settings.resumeMs -> ReactionSignals.Decision.TURN
        else -> {
          val saidEnd = run.endMs - settings.sourceLagMs
          val quietSince = maxOf(lastSpeechMs, saidEnd)
          val silent = saidEnd >= speechKnownSinceMs && lastSpeechMs <= saidEnd + 300 && nowMs - quietSince >= settings.silenceMs
          if (silent) ReactionSignals.Decision.TURN else ReactionSignals.Decision.PENDING
        }
      }
      val final = finals[key]
      if (final != null) {
        decision = final
      } else if (decision == ReactionSignals.Decision.REACTION || decision == ReactionSignals.Decision.CANDIDATE || decision == ReactionSignals.Decision.TURN) {
        finals[key] = decision
      }
      signals.add(ReactionSignals(session, run.utteranceId, run.family, run.text.trim(), current.family, run.startMs, run.endMs,
        speechMs, run.units, isShort, overlaps, resumed, afterQuestion, decision, asksQuestion))
      if (decision == ReactionSignals.Decision.TURN) holder = run
    }
    return Pair(signals, holder)
  }

  companion object {
    const val KEEP_MS = 30_000.0

    /** Another person than the holder: another script, or another sure voice. */
    private fun otherSide(holder: Run, run: Run): Boolean {
      if (holder.family != run.family) return true
      val a = holder.voice ?: return false
      val b = run.voice ?: return false
      return a != b
    }

    fun endsClause(text: String): Boolean {
      val last = text.trim().lastOrNull() ?: return true
      return last in "。.!！?？，,;；:：…、"
    }

    fun isQuestion(text: String): Boolean {
      val trimmed = text.trim().trim('"', '\'', '”', '’', '」')
      val last = trimmed.lastOrNull() ?: return false
      if (last == '?' || last == '？') return true
      val withoutStop = trimmed.trimEnd('。', '.', '，', ',', '！', '!')
      return withoutStop.endsWith("吗") || withoutStop.endsWith("呢")
    }
  }
}

/** One reaction across both sessions, with a stable id and a sticky decision (ReactionBook in FloorTracker.swift). */
class ReactionBook(private val prefix: String) {
  enum class Voice { NONE, HELD, DROPPED, RELEASED }

  data class Entry(val id: String, var signals: ReactionSignals, var decision: ReactionSignals.Decision, var voice: Voice, var heldMs: Double, var changed: Boolean)

  private var counter = 0
  val entries = ArrayList<Entry>()

  fun update(signals: List<ReactionSignals>, nowMs: Double) {
    for (signal in signals) {
      val entry = entries.firstOrNull { it.signals.family == signal.family && Math.abs(it.signals.startMs - signal.startMs) <= MATCH_MS }
      if (entry == null) {
        counter++
        entries.add(Entry("$prefix-r$counter", signal, signal.decision, Voice.NONE, 0.0, true))
        continue
      }
      val merged = merge(entry.signals, signal)
      if (merged != entry.signals) { entry.signals = merged; entry.changed = true }
      // A reaction that another session's reading makes a candidate is one (its voice, if not dropped yet, then waits for the app).
      val open = entry.decision == ReactionSignals.Decision.PENDING || entry.decision == ReactionSignals.Decision.EMBEDDED ||
        (entry.decision == ReactionSignals.Decision.REACTION && merged.decision == ReactionSignals.Decision.CANDIDATE)
      if (open && merged.decision != entry.decision && merged.decision != ReactionSignals.Decision.PENDING) {
        entry.decision = merged.decision
        entry.changed = true
      }
    }
    entries.removeAll { nowMs - it.signals.endMs > KEEP_MS }
  }

  private fun merge(a: ReactionSignals, b: ReactionSignals): ReactionSignals {
    val decisions = setOf(a.decision, b.decision)
    val decision = when {
      ReactionSignals.Decision.TURN in decisions -> ReactionSignals.Decision.TURN
      ReactionSignals.Decision.CANDIDATE in decisions -> ReactionSignals.Decision.CANDIDATE
      ReactionSignals.Decision.REACTION in decisions -> ReactionSignals.Decision.REACTION
      ReactionSignals.Decision.EMBEDDED in decisions -> ReactionSignals.Decision.EMBEDDED
      else -> ReactionSignals.Decision.PENDING
    }
    val richer = if (b.units > a.units || (b.units == a.units && b.endMs > a.endMs)) b else a
    return richer.copy(
      utteranceId = a.utteranceId.ifEmpty { b.utteranceId }, family = a.family, startMs = minOf(a.startMs, b.startMs),
      endMs = maxOf(a.endMs, b.endMs), speechMs = maxOf(a.speechMs, b.speechMs), units = maxOf(a.units, b.units),
      isShort = a.isShort && b.isShort, overlapsHolder = a.overlapsHolder || b.overlapsHolder,
      holderResumed = a.holderResumed || b.holderResumed, afterQuestion = a.afterQuestion || b.afterQuestion, decision = decision, asksQuestion = a.asksQuestion || b.asksQuestion,
    )
  }

  fun entry(id: String): Entry? = entries.firstOrNull { it.id == id }

  fun setVoice(id: String, voice: Voice, heldMs: Double) {
    entry(id)?.let { it.voice = voice; it.heldMs = heldMs; it.changed = true }
  }

  /** Only a reaction in another language than the holder's: one in the holder's own language shares the holder's voice (FloorTracker.swift). */
  fun pending(otherThan: String): Entry? =
    entries.lastOrNull { it.decision == ReactionSignals.Decision.PENDING && it.signals.family != otherThan && it.signals.family != it.signals.holderFamily }

  /** The newest run matching `match` whose translation has not been heard, held or dropped yet (FloorTracker.swift). */
  fun unvoiced(otherThan: String, nowMs: Double, withinMs: Double, match: (Entry) -> Boolean): Entry? = entries.lastOrNull {
    it.voice == Voice.NONE && it.signals.family != otherThan && it.signals.family != it.signals.holderFamily &&
      nowMs - it.signals.endMs <= withinMs && match(it)
  }

  fun takeChanged(): List<Entry> {
    val changed = entries.filter { it.changed }.map { it.copy() }
    entries.forEach { it.changed = false }
    return changed
  }

  private companion object {
    const val MATCH_MS = 1200.0
    const val KEEP_MS = 60_000.0
  }
}
