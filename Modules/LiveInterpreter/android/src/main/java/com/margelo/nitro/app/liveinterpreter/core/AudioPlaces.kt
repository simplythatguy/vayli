package com.margelo.nitro.app.liveinterpreter.core

/**
 * Where each language's voice plays and which microphone listens (see AudioPlaces.swift for the rules). Android has no
 * AirPods-microphone path here: the engine passes `airpodsMicAvailable = false`, so `AIRPODS` listens on the phone.
 */
object AudioPlaces {
  enum class Place {
    AUTO, LEFT_EAR, RIGHT_EAR, BOTH_EARS, PHONE, NONE;

    val isEar: Boolean get() = this == LEFT_EAR || this == RIGHT_EAR || this == BOTH_EARS
  }

  enum class Input { PHONE, AIRPODS }

  data class Choice(val owner: Place, val other: Place, val input: Input) {
    val isAutomatic: Boolean get() = owner == Place.AUTO && other == Place.AUTO && input == Input.PHONE

    companion object {
      val AUTOMATIC = Choice(Place.AUTO, Place.AUTO, Input.PHONE)
    }
  }

  /** `mode` null: automatic. */
  data class Outcome(val mode: ModeResolver.Mode?, val owner: Place, val other: Place, val input: Input, val note: String) {
    val ownerLeft: Boolean get() = owner == Place.LEFT_EAR || other == Place.RIGHT_EAR
    val ownerOnPhone: Boolean get() = owner == Place.PHONE

    companion object {
      val AUTOMATIC = Outcome(null, Place.AUTO, Place.AUTO, Input.PHONE, "")
    }
  }

  fun isSupported(choice: Choice): Boolean {
    val a = choice.owner
    val b = choice.other
    if (a == Place.AUTO || b == Place.AUTO) return a == b && choice.input == Input.PHONE
    val earsOrNone = setOf(Place.BOTH_EARS, Place.NONE)
    if (choice.input == Input.AIRPODS) return a in earsOrNone && b in earsOrNone
    if (a == Place.NONE || b == Place.NONE) return true
    if (a.isEar && b.isEar) {
      return (a == Place.LEFT_EAR && b == Place.RIGHT_EAR) || (a == Place.RIGHT_EAR && b == Place.LEFT_EAR) || (a == Place.BOTH_EARS && b == Place.BOTH_EARS)
    }
    return true
  }

  fun resolve(choice: Choice, earbudsConnected: Boolean, airpodsMicAvailable: Boolean): Outcome {
    if (choice.isAutomatic) return Outcome.AUTOMATIC
    if (!isSupported(choice)) return Outcome(null, Place.AUTO, Place.AUTO, Input.PHONE, "That combination can't play, so Ting chooses automatically")
    var input = choice.input
    var note = ""
    if (input == Input.AIRPODS && !airpodsMicAvailable) {
      input = Input.PHONE
      note = "The AirPods microphone isn't available, so the phone listens"
    }
    if ((choice.owner.isEar || choice.other.isEar) && !earbudsConnected) {
      val missing = "AirPods aren't connected, so Ting chooses automatically until they are"
      return Outcome(null, Place.AUTO, Place.AUTO, Input.PHONE, if (note.isEmpty()) missing else "$note. $missing")
    }
    return Outcome(mode(choice.owner, choice.other), choice.owner, choice.other, input, note)
  }

  fun mode(a: Place, b: Place): ModeResolver.Mode = when {
    a == Place.PHONE && (b == Place.PHONE || b == Place.NONE) -> ModeResolver.Mode.SPEAKER_TURNS
    b == Place.PHONE && a == Place.NONE -> ModeResolver.Mode.SPEAKER_TURNS
    a == Place.PHONE || b == Place.PHONE -> ModeResolver.Mode.EARS_AND_SPEAKER
    a == Place.LEFT_EAR || a == Place.RIGHT_EAR || b == Place.LEFT_EAR || b == Place.RIGHT_EAR -> ModeResolver.Mode.SPLIT_EARS
    else -> ModeResolver.Mode.BOTH_EARS
  }

  /** A voice's gains on a stereo earbud track for its ear place (both channels on a mono track). */
  fun earGains(place: Place, gain: Float, stereo: Boolean): FloatArray = when {
    place == Place.NONE -> floatArrayOf(0f, 0f)
    !stereo -> floatArrayOf(gain, gain)
    place == Place.LEFT_EAR -> floatArrayOf(gain, 0f)
    place == Place.RIGHT_EAR -> floatArrayOf(0f, gain)
    else -> floatArrayOf(gain, gain)
  }
}
