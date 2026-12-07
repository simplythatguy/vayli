package com.margelo.nitro.app.liveinterpreter.core

/**
 * Remembers when translated speech is audible from the loudspeaker, so microphone audio captured
 * then is not sent to the session that would translate it back, and captions of it are ignored.
 */
class EchoGate {
  private val windows = ArrayList<DoubleArray>()

  fun addPlayback(startMs: Double, endMs: Double) {
    val last = windows.lastOrNull()
    if (last != null && startMs <= last[1] + TAIL_MS) {
      last[1] = maxOf(last[1], endMs)
    } else {
      windows.add(doubleArrayOf(startMs, endMs))
    }
    while (windows.size > 64) windows.removeAt(0)
  }

  /** The sound stopped early: nothing after [atMs] is audible. */
  fun close(atMs: Double) {
    windows.removeAll { it[0] >= atMs }
    windows.lastOrNull()?.let { if (it[1] > atMs) it[1] = atMs }
  }

  fun overlapsPlayback(fromMs: Double, toMs: Double): Boolean =
    windows.any { fromMs < it[1] + TAIL_MS && toMs > it[0] }

  fun coversCaption(atMs: Double): Boolean =
    windows.any { atMs >= it[0] && atMs <= it[1] + TAIL_MS + CAPTION_LAG_MS }

  private companion object {
    const val TAIL_MS = 300.0
    const val CAPTION_LAG_MS = 3000.0
  }
}
