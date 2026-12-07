package com.margelo.nitro.app.liveinterpreter.core

/** speakerTurns: a turn is over after 1 s without (non-echo) speech; same as TurnTaking.swift. */
class TurnTaking {
  private var lastSpeechMs = Double.NEGATIVE_INFINITY

  fun heardSpeech(atMs: Double) {
    lastSpeechMs = maxOf(lastSpeechMs, atMs)
  }

  fun isTurnActive(nowMs: Double) = nowMs - lastSpeechMs < WINDOW_MS

  companion object {
    const val WINDOW_MS = 1000.0

    fun next(turnActive: Boolean, anyPlaying: Boolean, held: List<Pair<String, Double?>>): String? {
      if (turnActive || anyPlaying) return null
      return held.mapNotNull { (name, since) -> since?.let { name to it } }.minByOrNull { it.second }?.first
    }
  }
}
