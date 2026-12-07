package com.margelo.nitro.app.liveinterpreter

import android.os.SystemClock

/** The single clock for every timestamp the engine reports, in milliseconds. */
internal object MonotonicClock {
  fun nowMs(): Double = SystemClock.elapsedRealtimeNanos() / 1_000_000.0
}
