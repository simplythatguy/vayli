package com.margelo.nitro.app.liveinterpreter.core

/**
 * The replacement connection saying again what the old one already said; same rule as
 * RotationRepeat.swift (docs/live-engine.md §1, "Connection rotation"). From the switch, the
 * replacement's output pieces whose every word (English) or Han character (Chinese) the old
 * connection said since the replacement's handle are dropped, with the audio after them, until the
 * first piece that says something new, or [WINDOW_MS] after the switch. Pure.
 */
class RotationRepeat(val switchedMs: Double, oldSaid: List<String>) {
  enum class State { UNDECIDED, REPEATING, DONE }

  var state = State.UNDECIDED
    private set
  var droppedPieces = 0
    private set
  private val said = HashSet<String>()

  init {
    oldSaid.forEach(::oldSaid)
  }

  /** More output from the old connection (it keeps talking while it drains). */
  fun oldSaid(text: String) {
    said.addAll(units(text))
  }

  /** Whether to deliver this event of the replacement. */
  fun deliver(event: ServerEvent, atMs: Double): Boolean {
    if (state != State.DONE && atMs - switchedMs > WINDOW_MS) state = State.DONE
    if (state == State.DONE) return true
    return when {
      event is ServerEvent.Transcript && event.kind == ServerEvent.TranscriptKind.OUTPUT -> {
        val units = units(event.text)
        when {
          units.isEmpty() -> state != State.REPEATING
          units.all(said::contains) -> {
            state = State.REPEATING
            droppedPieces += 1
            false
          }
          else -> {
            state = State.DONE
            true
          }
        }
      }
      event is ServerEvent.Audio -> state != State.REPEATING
      else -> true
    }
  }

  companion object {
    const val WINDOW_MS = 10_000.0
    /** Output text arrives in batches about a second apart; the batch before the handle counts as said after it. */
    const val BATCH_MS = 1000.0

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
