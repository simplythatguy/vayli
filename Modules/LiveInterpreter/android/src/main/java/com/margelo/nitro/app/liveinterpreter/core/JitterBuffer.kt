package com.margelo.nitro.app.liveinterpreter.core

import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToLong

/**
 * Jitter buffer for one translation stream; same rules and constants as src/live/playback.ts
 * and ios/Core/JitterBuffer.swift (see their comments and docs/live-engine.md).
 */
class JitterBuffer(val settings: Settings = Settings.SHIPPED) {
  data class Settings(
    val startMs: Double, val minMs: Double, val maxMs: Double,
    val growMs: Double, val shrinkMs: Double, val shrinkAfter: Int,
  ) {
    companion object {
      /** 400 ms: the smallest cushion with no jitter holes over 18.6 min of recorded Gemini audio. */
      val SHIPPED = Settings(400.0, 400.0, 400.0, 0.0, 0.0, Int.MAX_VALUE)
      val ADAPTIVE = Settings(120.0, 100.0, 400.0, 80.0, 10.0, 32)
    }
  }

  sealed interface Decision {
    data object Drop : Decision
    data class Play(val leadingMs: Double, val rate: Double, val underrun: Boolean) : Decision
  }

  var cushionMs = settings.startMs
    private set
  private var steadyChunks = 0
  private var lastVoiced = false

  fun decide(backlogMs: Double, isVoiced: Boolean, silenceMs: Double): Decision {
    val dry = backlogMs <= 0
    if (silenceMs >= TURN_GAP_MS) lastVoiced = false
    if (!isVoiced && backlogMs > cushionMs + DROP_MARGIN_MS) {
      lastVoiced = false
      return Decision.Drop
    }
    val underrun = dry && isVoiced && lastVoiced
    if (underrun && silenceMs < JITTER_GAP_MS) {
      cushionMs = min(settings.maxMs, cushionMs + settings.growMs)
      steadyChunks = 0
    } else if (isVoiced && !dry) {
      steadyChunks += 1
      if (steadyChunks >= settings.shrinkAfter) {
        cushionMs = max(settings.minMs, cushionMs - settings.shrinkMs)
        steadyChunks = 0
      }
    }
    lastVoiced = isVoiced
    val leading = if (dry && isVoiced) cushionMs else 0.0
    return Decision.Play(leading, stretchRate(max(0.0, backlogMs - cushionMs)), underrun)
  }

  companion object {
    const val DROP_MARGIN_MS = 100.0
    const val TURN_GAP_MS = 2000.0
    const val JITTER_GAP_MS = 400.0
    private const val STRETCH_START_MS = 600.0
    private const val STRETCH_FULL_MS = 1500.0
    private const val MAX_STRETCH = 1.25

    fun stretchRate(excessMs: Double): Double {
      if (excessMs <= STRETCH_START_MS) return 1.0
      if (excessMs >= STRETCH_FULL_MS) return MAX_STRETCH
      val rate = 1 + (excessMs - STRETCH_START_MS) / (STRETCH_FULL_MS - STRETCH_START_MS) * (MAX_STRETCH - 1)
      return (rate * 20).roundToLong() / 20.0
    }
  }
}
