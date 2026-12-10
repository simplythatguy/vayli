package com.margelo.nitro.app.liveinterpreter.core

/**
 * The replacement connection saying again what the old one already said; same rule as
 * RotationRepeat.swift (docs/live-engine.md §1, "Connection rotation"). A replacement output piece whose
 * words (English) or Han characters start one contiguous run of what the old connection said since the
 * replacement's handle (at most [MAX_TAIL_UNITS]; anywhere for a distinctive piece, else within [REACH_UNITS] of
 * the end), or continue it, is only a possible repeat: it is held back with the audio that follows it, and every
 * held piece stays provisional until the run reaches the end of what the old connection said or is long; then all
 * are dropped. When a piece diverges, or the oldest held item has waited [HOLD_MS], everything held is delivered in
 * order. The first piece that matches nothing ends the filter, as does [WINDOW_MS] after the switch. Audio is cut
 * only between dropped pieces, or after a dropped piece that ends the run less the last [VOICE_AHEAD_MS] of voice
 * before the next piece. Voice before the first text waits for that text. Silence with nothing held and every
 * other event pass. A replay translates audio the replacement never transcribes, while new words are transcribed before
 * they are translated (at least 103 ms before, 60 of 60 labelled lines): a run can be confirmed only from output that
 * arrived before the replacement's first input piece plus [INPUT_LEAD_MS]; later output ends the filter and everything
 * held is delivered (council round 7, A-1). No word of the input is compared. A run confirmed before the replacement has
 * heard anything is held, text and voice, with everything after it, for [INPUT_GRACE_MS] from the piece that confirmed
 * it: an input piece with words in that time delivers everything in order and ends the filter; otherwise the run is
 * dropped and what came after it is decided as before (council round 8, Sol Accuracy 1). Pure.
 */
class RotationRepeat<T>(val switchedMs: Double, oldSaid: List<String>) {
  enum class State { UNDECIDED, REPEATING, DONE }

  private class Held<T>(val item: T, val voicedMs: Double)

  /** A possible repeat: voice before its text (only before the first text), the piece, and the audio after it. */
  private class Piece<T>(
    val before: MutableList<Held<T>> = ArrayList(),
    var text: Pair<T, String>? = null,
    val after: MutableList<Held<T>> = ArrayList(),
  )

  private enum class Step { CONTINUED, RESTARTED, PASSED, NONE }

  var state = State.UNDECIDED
    private set
  var droppedPieces = 0
    private set
  var droppedText = ""
    private set
  var droppedVoicedMs = 0.0
    private set
  private val tail = ArrayList<String>()
  private var runEnds: List<Int> = emptyList()
  private var runUnits: List<String> = emptyList()
  private var pending = ArrayList<Piece<T>>()
  /** Audio after a piece dropped because the run reached the end of the old connection's words, until the next text. */
  private var trailing: MutableList<Held<T>>? = null
  private var heldSinceMs = Double.POSITIVE_INFINITY
  private var sawText = false
  /** When the replacement's first input piece with words arrived since the switch. */
  var firstInputMs: Double? = null
    private set

  /** An event that came behind a run waiting for the replacement's first input. */
  private class Queued<T>(val event: ServerEvent, val item: T, val receivedMs: Double, val atMs: Double)
  /** A run confirmed as a replay before the replacement's first input: when it was confirmed (as the filter saw it, and as
   * the piece arrived), and the events that came after it, kept unprocessed until it is decided. */
  private class Unheard<T>(val atMs: Double, val receivedMs: Double, val queued: MutableList<Queued<T>> = ArrayList())
  private var unheard: Unheard<T>? = null
  /** The end (by arrival) of the last grace that passed with no input: what arrived before it was decided with that run. */
  private var graceEndedMs = Double.NEGATIVE_INFINITY

  init {
    oldSaid.forEach(::oldSaid)
  }

  val isHolding: Boolean get() = pending.isNotEmpty() || trailing != null

  /** When what is held must be decided at the latest: [HOLD_MS] after the oldest item held, or [INPUT_GRACE_MS] after a
   * run confirmed before any input. */
  val deadlineMs: Double get() = unheard?.let { it.atMs + INPUT_GRACE_MS } ?: if (isHolding) heldSinceMs + HOLD_MS else Double.POSITIVE_INFINITY

  /** More output from the old connection (it keeps talking while it drains). */
  fun oldSaid(text: String) {
    tail.addAll(units(text))
    val excess = tail.size - MAX_TAIL_UNITS
    if (excess <= 0) return
    tail.subList(0, excess).clear()
    runEnds = runEnds.map { it - excess }.filter { it >= 0 }
  }

  /**
   * One event of the replacement. [receivedMs]: when it arrived (for the window); [atMs]: when the filter sees it
   * (held-back events are seen when the drain ends). Returns the items to deliver now, in order.
   */
  fun deliver(event: ServerEvent, item: T, receivedMs: Double, atMs: Double): List<T> {
    val out = ArrayList(flush(atMs))
    val waiting = unheard
    if (waiting != null) {
      val isOutput = event is ServerEvent.Transcript && event.kind == ServerEvent.TranscriptKind.OUTPUT
      when {
        event is ServerEvent.Transcript && !isOutput && units(event.text).isNotEmpty() -> {
          if (receivedMs - waiting.receivedMs <= INPUT_GRACE_MS) {
            // New speech heard in time: the run may be its translation. Everything held, in order, then the input.
            unheard = null
            firstInputMs = receivedMs
            out += releaseAll()
            out += waiting.queued.map { it.item }
            state = State.DONE
            return out + item
          }
          out += dropUnheard()
        }
        event is ServerEvent.Audio || isOutput -> {
          waiting.queued.add(Queued(event, item, receivedMs, atMs))
          return out
        }
        else -> return out + item
      }
    }
    if (state != State.DONE && receivedMs - switchedMs > WINDOW_MS) {
      out += releaseAll()
      state = State.DONE
    }
    if (state == State.DONE) return out + item
    return when {
      event is ServerEvent.Audio -> {
        val span = AudioLevel.voicedSpan(event.pcm, LiveProtocol.OUTPUT_SAMPLE_RATE)
        val voicedMs = span?.let { (it.last - it.first + 1) * 1000.0 / LiveProtocol.OUTPUT_SAMPLE_RATE } ?: 0.0
        out + audio(Held(item, voicedMs), atMs)
      }
      event is ServerEvent.Transcript && event.kind == ServerEvent.TranscriptKind.OUTPUT -> {
        val first = firstInputMs
        if (first != null && receivedMs >= first + INPUT_LEAD_MS) {
          // The replacement has heard new speech and this can be its translation.
          out += releaseAll()
          state = State.DONE
          out + item
        } else {
          out + output(event.text, item, receivedMs, atMs)
        }
      }
      event is ServerEvent.Transcript -> {
        if (firstInputMs == null && units(event.text).isNotEmpty()) firstInputMs = receivedMs
        out + item
      }
      else -> out + item
    }
  }

  /** Delivers what has waited [HOLD_MS] with nothing following it; drops a run confirmed before any input once its grace
   * has passed with no input. */
  fun flush(atMs: Double): List<T> {
    if (!isHolding || atMs < deadlineMs) return emptyList()
    if (unheard != null) return dropUnheard() + flush(atMs)
    val out = releaseAll()
    runEnds = emptyList()
    runUnits = emptyList()
    return out
  }

  private fun audio(held: Held<T>, atMs: Double): List<T> {
    val trail = trailing
    when {
      trail != null -> trail.add(held)
      pending.isNotEmpty() -> addAudio(held)
      !sawText && held.voicedMs > 0 && tail.isNotEmpty() -> pending.add(Piece(before = mutableListOf(held)))
      else -> return listOf(held.item)
    }
    hold(atMs)
    return emptyList()
  }

  private fun hold(atMs: Double) {
    if (heldSinceMs == Double.POSITIVE_INFINITY) heldSinceMs = atMs
  }

  /** The run confirmed before any input is a replay after all: dropped, and the events that waited behind it go through
   * the filter in order. */
  private fun dropUnheard(): List<T> {
    val waiting = unheard ?: return emptyList()
    unheard = null
    graceEndedMs = waiting.receivedMs + INPUT_GRACE_MS
    dropRun(waiting.atMs)
    return waiting.queued.flatMap { deliver(it.event, it.item, it.receivedMs, it.atMs) }
  }

  /** Drops the current run; its last piece's audio waits for what comes next, at most [HOLD_MS] from [atMs]. */
  private fun dropRun(atMs: Double) {
    val last = pending.removeAt(pending.size - 1)
    drop(pending + Piece(before = last.before, text = last.text))
    pending = ArrayList()
    trailing = last.after
    heldSinceMs = atMs
  }

  private fun output(text: String, item: T, receivedMs: Double, atMs: Double): List<T> {
    val units = units(text)
    if (units.isEmpty()) {
      val trail = trailing
      when {
        trail != null -> trail.add(Held(item, 0.0))
        pending.isNotEmpty() -> addAudio(Held(item, 0.0))
        else -> return listOf(item)
      }
      hold(atMs)
      return emptyList()
    }
    sawText = true
    val out = ArrayList<T>()
    val step = extendRun(units)
    if (step == Step.NONE) {
      out += releaseAll()
      state = State.DONE
      return out + item
    }
    // Words the old connection said, but not where a replay of them can start: delivered, the filter goes on.
    if (step == Step.PASSED) return out + releaseAll() + item
    // Audio after a dropped final piece, followed by another possible repeat: the new piece's voice may have begun in it.
    val ahead = splitTrailing()
    if (step == Step.RESTARTED) out += release()
    val open = pending.lastOrNull()
    if (open != null && open.text == null) {
      open.before.addAll(ahead)
      open.text = item to text
    } else {
      pending.add(Piece(before = ahead.toMutableList(), text = item to text))
    }
    hold(atMs)
    if (isClear(runUnits) && (runEnds.contains(tail.size) || isLong(runUnits))) {
      // The run reaches the end of what the old connection said, or is long: all of it is a replay, unless the replacement
      // has heard nothing yet and hears new words within the grace.
      if (firstInputMs == null && receivedMs > graceEndedMs) unheard = Unheard(atMs, receivedMs) else dropRun(atMs)
    }
    return out
  }

  private fun addAudio(held: Held<T>) {
    val last = pending.last()
    if (last.text == null) last.before.add(held) else last.after.add(held)
  }

  private fun drop(pieces: List<Piece<T>>) {
    for (piece in pieces) {
      piece.text?.let {
        droppedPieces += 1
        droppedText += it.second
      }
      droppedVoicedMs += (piece.before + piece.after).sumOf { it.voicedMs }
    }
    state = State.REPEATING
  }

  /** All but the last [VOICE_AHEAD_MS] of voice of the trailing audio is the dropped piece's and is dropped; the rest is returned. */
  private fun splitTrailing(): List<Held<T>> {
    val audio = trailing ?: emptyList()
    trailing = null
    var ahead = 0.0
    var split = audio.size
    while (split > 0 && ahead + audio[split - 1].voicedMs <= VOICE_AHEAD_MS) {
      ahead += audio[split - 1].voicedMs
      split -= 1
    }
    // What carries no voice before that (silence, punctuation) is the dropped piece's.
    while (split < audio.size && audio[split].voicedMs == 0.0) split += 1
    if (split > 0) drop(listOf(Piece(before = audio.subList(0, split).toMutableList())))
    return audio.subList(split, audio.size).toList()
  }

  /** Everything held, in order: the trailing audio's possible new voice, then the undecided pieces. */
  private fun releaseAll(): List<T> = splitTrailing().map { it.item } + release()

  private fun release(): List<T> {
    val pieces = pending
    pending = ArrayList()
    heldSinceMs = Double.POSITIVE_INFINITY
    return pieces.flatMap { piece -> piece.before.map { it.item } + listOfNotNull(piece.text?.first) + piece.after.map { it.item } }
  }

  /** Continues the run, or starts it again where the piece occurs whole and may start one ([Step.PASSED]: it may not). */
  private fun extendRun(units: List<String>): Step {
    val continued = runEnds.filter { startsAt(it, units) }
    if (continued.isNotEmpty()) {
      runEnds = continued.map { it + units.size }
      runUnits = runUnits + units
      return Step.CONTINUED
    }
    val starts = (0..tail.size - units.size).filter { startsAt(it, units) }
    if (starts.isEmpty()) return Step.NONE
    val near = if (isFarStart(units)) starts else starts.filter { tail.size - (it + units.size) <= REACH_UNITS }
    if (near.isEmpty() || !isStart(units)) {
      runEnds = emptyList()
      runUnits = emptyList()
      return Step.PASSED
    }
    val restarted = pending.any { it.text != null }
    runEnds = near.map { it + units.size }
    runUnits = units
    return if (restarted) Step.RESTARTED else Step.CONTINUED
  }

  private fun startsAt(index: Int, units: List<String>): Boolean =
    index >= 0 && index + units.size <= tail.size && units.indices.all { tail[index + it] == units[it] }

  companion object {
    const val WINDOW_MS = 10_000.0
    /** Output text arrives in batches about a second apart; the batch before the handle counts as said after it. */
    const val BATCH_MS = 1000.0
    const val MAX_TAIL_UNITS = 120
    /** Longest any held item waits, from the oldest held: pieces come 1.0 s apart (p50), 1.33 s (p95) in the probe runs. */
    const val HOLD_MS = 1500.0
    /** A short piece starts a run only this close to the end of the old words: one more piece (p95 5 words, 6 Han units). */
    const val REACH_UNITS = 6
    /** A piece's voice started before its text by up to 830 ms in the probe runs (13 of 277 voiced onsets). */
    const val VOICE_AHEAD_MS = 850.0
    /** Output this long after the replacement's first input piece can translate new words (measured minimum 103 ms). */
    const val INPUT_LEAD_MS = 100.0
    /** How long a run confirmed before the replacement's first input waits for that input (council round 8, Sol Accuracy 1):
     * output before its own input was never recorded, so its input would be in the session's next input piece, and input
     * pieces during speech came 1,001 ms apart at p50 and 1,200 ms at p95 (2,425 gaps under 3 s in the probe runs). */
    const val INPUT_GRACE_MS = 1200.0

    fun isHan(unit: String): Boolean = unit.codePointCount(0, unit.length) == 1 && ScriptRuns.isHan(unit.codePointAt(0))

    /** At least [words] words or [han] Han characters, or the same share of a mix. */
    fun atLeast(units: List<String>, words: Double, han: Double): Boolean {
      val count = units.count(::isHan)
      return (units.size - count) / words + count / han >= 1
    }

    /** Clearly the same words, when the run reaches the end of the old words (RotationRepeat.swift). */
    fun isClear(units: List<String>) = atLeast(units, 3.0, 4.0)
    /** A replay wherever it ends: five words or nine Han characters in order (RotationRepeat.swift). */
    fun isLong(units: List<String>) = atLeast(units, 5.0, 9.0)
    /** Distinctive enough to start a run anywhere in the old words. */
    fun isFarStart(units: List<String>) = atLeast(units, 2.0, 3.0)
    /** The least that starts a run near their end: a word, or two Han characters. */
    fun isStart(units: List<String>) = atLeast(units, 1.0, 2.0)

    /** Lower-cased words of letters and digits, and single Han characters. */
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
  }
}
