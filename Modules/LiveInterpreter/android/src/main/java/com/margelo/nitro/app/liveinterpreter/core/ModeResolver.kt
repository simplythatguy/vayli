package com.margelo.nitro.app.liveinterpreter.core

/**
 * Chooses the output mode from what is asked for and what is connected (see ModeResolver.swift).
 * Android reports whether earbuds are connected, not how many are in the ears, so the count is
 * `UNKNOWN` unless the owner chose.
 */
object ModeResolver {
  enum class Mode { SPLIT_EARS, BOTH_EARS, EARS_AND_SPEAKER, SPEAKER_TURNS }
  enum class Buds { NONE, ONE, TWO, UNKNOWN }

  data class Resolution(val mode: Mode, val buds: Buds, val confidence: Double, val isGuess: Boolean, val reason: String)

  fun resolve(requested: Mode?, manual: Mode?, earbudsConnected: Boolean): Resolution {
    if (manual != null) {
      val buds = when (manual) {
        Mode.SPLIT_EARS -> Buds.TWO
        Mode.EARS_AND_SPEAKER -> Buds.ONE
        else -> if (earbudsConnected) Buds.UNKNOWN else Buds.NONE
      }
      return Resolution(manual, buds, 1.0, false, "Chosen by you")
    }
    if (requested != null) {
      return Resolution(requested, if (earbudsConnected) Buds.UNKNOWN else Buds.NONE, if (earbudsConnected) 0.5 else 1.0, false, "Chosen in settings")
    }
    if (!earbudsConnected) {
      return Resolution(Mode.SPEAKER_TURNS, Buds.NONE, 1.0, false, "No earbuds: both translations play from the phone, each after its speaker finishes")
    }
    return Resolution(Mode.EARS_AND_SPEAKER, Buds.UNKNOWN, 0.5, true,
      "Earbuds connected. Android does not say how many are in your ears, so one is assumed: English in the earbud, Chinese from the phone")
  }
}
