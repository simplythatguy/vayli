package com.margelo.nitro.app.liveinterpreter.core

/**
 * Per-voice channel gains for the requested output mode. On Android each voice is its own stereo
 * AudioTrack, so the plan is two gains per voice plus whether the other voice goes to the speaker.
 */
data class OutputPlan(
  val ownerGains: FloatArray,
  val otherGains: FloatArray,
  val activeMode: Mode,
  val isDualUnavailable: Boolean,
) {
  enum class Mode { SPLIT_EARS, BOTH_EARS, EARS_AND_SPEAKER }

  companion object {
    /** [dualAvailable]: earbuds and the built-in speaker were both found and accepted. */
    fun make(requested: Mode, ownerLeft: Boolean, ownerGain: Float, otherGain: Float, dualAvailable: Boolean, stereo: Boolean): OutputPlan {
      if (requested == Mode.EARS_AND_SPEAKER) {
        if (dualAvailable) return OutputPlan(floatArrayOf(ownerGain, ownerGain), floatArrayOf(otherGain, otherGain), Mode.EARS_AND_SPEAKER, false)
        val split = make(Mode.SPLIT_EARS, ownerLeft, ownerGain, otherGain, false, stereo)
        return split.copy(isDualUnavailable = true)
      }
      if (requested == Mode.BOTH_EARS || !stereo) {
        return OutputPlan(floatArrayOf(ownerGain, ownerGain), floatArrayOf(otherGain, otherGain), requested, false)
      }
      val owner = if (ownerLeft) floatArrayOf(ownerGain, 0f) else floatArrayOf(0f, ownerGain)
      val other = if (ownerLeft) floatArrayOf(0f, otherGain) else floatArrayOf(otherGain, 0f)
      return OutputPlan(owner, other, Mode.SPLIT_EARS, false)
    }
  }
}
