package com.margelo.nitro.app.liveinterpreter.core

import kotlin.math.log10
import kotlin.math.sqrt

/** Speech level on a 0…1 scale over −60…0 dBFS, the scale of `LevelEvent.inputLevel`. */
object AudioLevel {
  /** A 10 ms frame at or above this level (about −45 dBFS) is voiced. */
  const val VOICE_THRESHOLD = 0.25

  fun level(samples: ShortArray, from: Int = 0, to: Int = samples.size): Double {
    if (to <= from) return 0.0
    var sum = 0.0
    for (index in from until to) {
      val value = samples[index].toDouble()
      sum += value * value
    }
    val rms = sqrt(sum / (to - from)) / 32768.0
    if (rms <= 0.0) return 0.0
    return ((20 * log10(rms) + 60) / 60).coerceIn(0.0, 1.0)
  }

  /** Sample range of the first through last voiced 10 ms frame, or null when silent. */
  fun voicedSpan(samples: ShortArray, sampleRate: Int): IntRange? {
    val frame = sampleRate / 100
    var first = -1
    var last = -1
    var start = 0
    while (start + frame <= samples.size) {
      if (level(samples, start, start + frame) >= VOICE_THRESHOLD) {
        if (first < 0) first = start
        last = start + frame
      }
      start += frame
    }
    return if (first < 0) null else first until last
  }
}
