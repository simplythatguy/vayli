package com.margelo.nitro.app.liveinterpreter.core

/** One thing the Live Translate server told us; mirrors `ServerEvent` in src/live/protocol.ts. */
sealed interface ServerEvent {
  enum class TranscriptKind { INPUT, INTERIM_INPUT, OUTPUT }

  data object SetupComplete : ServerEvent
  class Audio(val pcm: ShortArray) : ServerEvent
  data class Transcript(val kind: TranscriptKind, val text: String, val language: String) : ServerEvent
  data object GenerationComplete : ServerEvent
  data object TurnComplete : ServerEvent
  data object Interrupted : ServerEvent
  data class GoAway(val timeLeft: String) : ServerEvent
  data class Resumption(val handle: String?, val resumable: Boolean) : ServerEvent
}
