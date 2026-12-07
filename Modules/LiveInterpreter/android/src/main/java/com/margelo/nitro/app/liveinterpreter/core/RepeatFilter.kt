package com.margelo.nitro.app.liveinterpreter.core

/** Spots a session reading the speaker's own words back instead of translating (RepeatFilter.swift). */
class RepeatFilter {
  private data class Input(val session: String, val family: String, val text: String, val atMs: Double)

  private val inputs = ArrayList<Input>()
  private val repeating = HashMap<String, Boolean>()
  val repeatUnits = HashMap<String, Int>()
  val lastOutput = HashMap<String, String>()

  fun input(session: String, text: String, atMs: Double) {
    for (run in ScriptRuns.split(text)) inputs.add(Input(session, run.family, ScriptRuns.normalized(run.text), atMs))
    inputs.removeAll { atMs - it.atMs > KEEP_MS }
  }

  fun output(target: String, text: String, atMs: Double) {
    val family = LanguageFamily.of(target)
    val own = ScriptRuns.split(text).filter { it.family == family }
    val units = own.sumOf { it.units }
    if (units < 1) return
    val needle = ScriptRuns.normalized(own.joinToString("") { it.text })
    val copied = inputs.map { it.session }.toSet().any { session ->
      inputs.filter { it.session == session && it.family == family && it.atMs >= atMs - WINDOW_BEFORE_MS && it.atMs <= atMs + WINDOW_AFTER_MS }
        .joinToString("") { it.text }.contains(needle)
    }
    if (copied && units < 2) return
    lastOutput[target] = text
    repeating[target] = copied
    repeatUnits[target] = if (copied) units else 0
  }

  fun isRepeating(target: String): Boolean = repeating[target] ?: false

  private companion object {
    const val WINDOW_BEFORE_MS = 4000.0
    const val WINDOW_AFTER_MS = 500.0
    const val KEEP_MS = 10_000.0
  }
}
