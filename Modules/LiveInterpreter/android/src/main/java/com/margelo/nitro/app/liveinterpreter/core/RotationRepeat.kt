package com.margelo.nitro.app.liveinterpreter.core

/**
 * The replacement connection saying again what the old one already said; same rule as
 * RotationRepeat.swift (docs/live-engine.md §1, "Connection rotation"). A replacement output piece is
 * a repeat only when its words (English) or Han characters (Chinese) continue, or start, one
 * contiguous run inside the tail of what the old connection said since the replacement's handle (at
 * most [MAX_TAIL_UNITS]), and the run is at least [MIN_RUN_WORDS] words or [MIN_RUN_HAN] characters.
 * Anything else is delivered and ends the filter, as does [WINDOW_MS] after the switch. Audio is cut
 * only for matched pieces: a matched piece owns at most the voice its units take at a fast pace, less
 * any voice already played since the previous text piece; silence always passes. Pure.
 */
class RotationRepeat(val switchedMs: Double, oldSaid: List<String>) {
  enum class State { UNDECIDED, REPEATING, DONE }

  var state = State.UNDECIDED
    private set
  var droppedPieces = 0
    private set
  private val tail = ArrayList<String>()
  private var runEnds: List<Int> = emptyList()
  private var runUnits: List<String> = emptyList()
  private var audioBudgetMs = 0.0
  private var playedSinceTextMs = 0.0

  init {
    oldSaid.forEach(::oldSaid)
  }

  /** More output from the old connection (it keeps talking while it drains). */
  fun oldSaid(text: String) {
    tail.addAll(units(text))
    val excess = tail.size - MAX_TAIL_UNITS
    if (excess <= 0) return
    tail.subList(0, excess).clear()
    runEnds = runEnds.map { it - excess }.filter { it >= 0 }
  }

  /** Whether to deliver this event of the replacement. */
  fun deliver(event: ServerEvent, atMs: Double): Boolean {
    if (state != State.DONE && atMs - switchedMs > WINDOW_MS) state = State.DONE
    if (state == State.DONE) return true
    return when {
      event is ServerEvent.Transcript && event.kind == ServerEvent.TranscriptKind.OUTPUT -> {
        val units = units(event.text)
        if (units.isEmpty()) return state != State.REPEATING
        val played = playedSinceTextMs
        playedSinceTextMs = 0.0
        when {
          !extendRun(units) -> {
            state = State.DONE
            true
          }
          !isClear(runUnits) -> {
            audioBudgetMs = 0.0
            true
          }
          else -> {
            state = State.REPEATING
            droppedPieces += 1
            audioBudgetMs = maxOf(0.0, fastSpokenMs(units) - played)
            false
          }
        }
      }
      event is ServerEvent.Audio -> {
        val span = AudioLevel.voicedSpan(event.pcm, LiveProtocol.OUTPUT_SAMPLE_RATE) ?: return true
        val voicedMs = (span.last - span.first + 1) * 1000.0 / LiveProtocol.OUTPUT_SAMPLE_RATE
        if (voicedMs <= audioBudgetMs) {
          audioBudgetMs -= voicedMs
          false
        } else {
          audioBudgetMs = 0.0
          playedSinceTextMs += voicedMs
          true
        }
      }
      else -> true
    }
  }

  /** Continues the run where it ended in the tail, or starts it again where the piece occurs whole. */
  private fun extendRun(units: List<String>): Boolean {
    val continued = runEnds.filter { startsAt(it, units) }
    if (continued.isNotEmpty()) {
      runEnds = continued.map { it + units.size }
      runUnits = runUnits + units
      return true
    }
    val starts = (0..tail.size - units.size).filter { startsAt(it, units) }
    if (starts.isEmpty()) return false
    runEnds = starts.map { it + units.size }
    runUnits = units
    return true
  }

  private fun startsAt(index: Int, units: List<String>): Boolean =
    index >= 0 && index + units.size <= tail.size && units.indices.all { tail[index + it] == units[it] }

  companion object {
    const val WINDOW_MS = 10_000.0
    /** Output text arrives in batches about a second apart; the batch before the handle counts as said after it. */
    const val BATCH_MS = 1000.0
    const val MAX_TAIL_UNITS = 120
    const val MIN_RUN_WORDS = 3
    const val MIN_RUN_HAN = 4
    const val FAST_MS_PER_WORD = 250.0
    const val FAST_MS_PER_HAN = 150.0

    fun isHan(unit: String): Boolean = unit.codePointCount(0, unit.length) == 1 && ScriptRuns.isHan(unit.codePointAt(0))

    fun isClear(units: List<String>): Boolean {
      val han = units.count(::isHan)
      return (units.size - han).toDouble() / MIN_RUN_WORDS + han.toDouble() / MIN_RUN_HAN >= 1
    }

    fun fastSpokenMs(units: List<String>): Double {
      val han = units.count(::isHan)
      return (units.size - han) * FAST_MS_PER_WORD + han * FAST_MS_PER_HAN
    }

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
