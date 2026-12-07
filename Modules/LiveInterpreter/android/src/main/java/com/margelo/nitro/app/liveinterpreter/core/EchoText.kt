package com.margelo.nitro.app.liveinterpreter.core

/** Source captions that are fragments of what the loudspeaker just played are echo (see EchoText.swift). */
class EchoText {
  private val played = ArrayDeque<Pair<Double, String>>()

  fun played(text: String, atMs: Double) {
    played.addLast(atMs to normalized(text))
    while (played.isNotEmpty() && atMs - played.first().first > WINDOW_MS) played.removeFirst()
  }

  fun isEcho(fragment: String, atMs: Double): Boolean {
    val needle = normalized(fragment)
    if (needle.length < 2) return false
    return played.any { atMs - it.first <= WINDOW_MS && it.second.contains(needle) }
  }

  private fun normalized(text: String) = text.lowercase().filter { it.isLetterOrDigit() }

  private companion object {
    const val WINDOW_MS = 8000.0
  }
}
