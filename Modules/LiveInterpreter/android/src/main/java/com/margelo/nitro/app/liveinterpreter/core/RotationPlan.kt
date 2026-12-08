package com.margelo.nitro.app.liveinterpreter.core

/**
 * When a connection rotation opens its replacement and when it switches the audio over; the same
 * rules as RotationPlan.swift (docs/live-engine.md §1, "Connection rotation"): open from a handle
 * that arrived after the speaker stopped and the connection went quiet, or at the deadline; switch at
 * a 150 ms pause, at most [SWITCH_MAX_WAIT_MS] later.
 */
class RotationPlan {
  var dueDeadlineMs: Double? = null
    private set
  var lastOutputMs = Double.NEGATIVE_INFINITY
  var handleMs = Double.NEGATIVE_INFINITY

  fun request(atMs: Double, timeLeftMs: Double?) {
    if (dueDeadlineMs != null) return
    dueDeadlineMs = atMs + (timeLeftMs?.let { maxOf(0.0, it - SETUP_MARGIN_MS) } ?: DEFAULT_WAIT_MS)
  }

  fun shouldOpen(nowMs: Double, unvoicedMs: Double): Boolean {
    val deadline = dueDeadlineMs ?: return false
    if (nowMs >= deadline) return true
    val quietSince = maxOf(nowMs - unvoicedMs, lastOutputMs)
    return unvoicedMs >= IDLE_SPEECH_MS && nowMs - lastOutputMs >= IDLE_OUTPUT_MS && handleMs > quietSince
  }

  fun opened() {
    dueDeadlineMs = null
  }

  companion object {
    const val IDLE_SPEECH_MS = 600.0
    const val IDLE_OUTPUT_MS = 1000.0
    const val PAUSE_MS = 150.0
    const val SWITCH_MAX_WAIT_MS = 4000.0
    const val DEFAULT_WAIT_MS = 30_000.0
    const val SETUP_MARGIN_MS = 2500.0

    fun shouldSwitch(nowMs: Double, readyMs: Double, unvoicedMs: Double) =
      unvoicedMs >= PAUSE_MS || nowMs - readyMs >= SWITCH_MAX_WAIT_MS

    /**
     * Whether a draining connection's event shows it still owes the translation of audio sent before
     * the switch: voiced audio, output text, or input text not in its target language. Same rule as
     * RotationPlan.owesOutput in Swift.
     */
    fun owesOutput(event: ServerEvent, target: String): Boolean = when (event) {
      is ServerEvent.Audio -> AudioLevel.voicedSpan(event.pcm, LiveProtocol.OUTPUT_SAMPLE_RATE) != null
      is ServerEvent.Transcript -> when {
        event.kind == ServerEvent.TranscriptKind.OUTPUT -> true
        event.text.isBlank() -> false
        else -> ScriptFamily.of(event.text).languageFamily != LanguageFamily.of(target)
      }
      else -> false
    }
  }
}
