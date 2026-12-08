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
  enum class Decision { PENDING, REACTION, TURN, EMBEDDED }
}

/** Reactions by behaviour, never word lists. Same rules as FloorTracker.swift. */
class FloorTracker(var settings: ReactionSettings = ReactionSettings()) {
  data class Run(var family: String, var text: String, var units: Int, val startMs: Double, var endMs: Double, val utteranceId: String)

  val runsBySession = LinkedHashMap<String, MutableList<Run>>()
  private val finals = HashMap<String, ReactionSignals.Decision>()

  fun source(session: String, text: String, atMs: Double, utteranceId: String) {
    val runs = runsBySession.getOrPut(session) { ArrayList() }
    val pieces = ScriptRuns.split(text)
    if (pieces.isEmpty()) runs.lastOrNull()?.let { it.text += text }
    for (piece in pieces) {
      val last = runs.lastOrNull()
      if (last != null && last.family == piece.family && atMs - last.endMs <= settings.splitGapMs) {
        last.text += piece.text
        last.units += piece.units
        last.endMs = atMs
      } else {
        runs.add(Run(piece.family, piece.text, piece.units, atMs, atMs, utteranceId))
      }
    }
    runs.removeAll { atMs - it.endMs > KEEP_MS }
    if (finals.size > 256) finals.clear()
  }

  fun holderFamily(nowMs: Double, lastSpeechMs: Double, speechKnownSinceMs: Double): String? =
    runsBySession.keys.mapNotNull { classify(it, nowMs, lastSpeechMs, speechKnownSinceMs).second }.maxByOrNull { it.endMs }?.family

  fun signals(nowMs: Double, lastSpeechMs: Double, speechKnownSinceMs: Double): List<ReactionSignals> =
    runsBySession.keys.sorted().flatMap { classify(it, nowMs, lastSpeechMs, speechKnownSinceMs).first }

  private fun classify(session: String, nowMs: Double, lastSpeechMs: Double, speechKnownSinceMs: Double): Pair<List<ReactionSignals>, Run?> {
    val runs = runsBySession[session] ?: return Pair(emptyList(), null)
    var holder: Run? = null
    val signals = ArrayList<ReactionSignals>()
    for ((index, run) in runs.withIndex()) {
      val current = holder
      if (current == null || current.family == run.family) {
        holder = run
        continue
      }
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
        !endsClause(current.text) -> ReactionSignals.Decision.EMBEDDED
        // 多少钱 / "What time?" / "the blue one": someone asks for or gives something; an echo question waits for behaviour.
        form.turn -> ReactionSignals.Decision.TURN
        next != null -> if (resumed) ReactionSignals.Decision.REACTION else ReactionSignals.Decision.TURN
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
      } else if (decision == ReactionSignals.Decision.REACTION || decision == ReactionSignals.Decision.TURN) {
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
      val open = entry.decision == ReactionSignals.Decision.PENDING || entry.decision == ReactionSignals.Decision.EMBEDDED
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

  fun pending(otherThan: String): Entry? =
    entries.lastOrNull { it.decision == ReactionSignals.Decision.PENDING && it.signals.family != otherThan }

  fun unvoicedReaction(otherThan: String, nowMs: Double, withinMs: Double): Entry? = entries.lastOrNull {
    it.decision == ReactionSignals.Decision.REACTION && it.voice == Voice.NONE && it.signals.family != otherThan && nowMs - it.signals.endMs <= withinMs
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
