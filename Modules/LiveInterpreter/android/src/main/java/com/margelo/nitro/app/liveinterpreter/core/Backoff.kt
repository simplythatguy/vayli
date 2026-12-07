package com.margelo.nitro.app.liveinterpreter.core

import kotlin.math.min
import kotlin.math.pow

/** Reconnect delays: 250 ms doubling to 8 s, with ±20 % jitter. */
object Backoff {
  private const val BASE = 0.25
  private const val CAP = 8.0

  /** Seconds before reconnect attempt [attempt]; [jitter] is uniform in 0…1. */
  fun delay(attempt: Int, jitter: Double): Double {
    val exponential = min(CAP, BASE * 2.0.pow(attempt.coerceAtLeast(0)))
    return exponential * (0.8 + 0.4 * jitter)
  }
}
