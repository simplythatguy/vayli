package com.margelo.nitro.app.liveinterpreter.core

import kotlin.math.ceil

/** Rolling window of one latency stage with nearest-rank percentiles. */
class LatencyStats(private val capacity: Int = 50) {
  val values = ArrayDeque<Double>()

  fun add(value: Double) {
    values.addLast(value)
    while (values.size > capacity) values.removeFirst()
  }

  fun percentile(p: Double): Double {
    if (values.isEmpty()) return 0.0
    val sorted = values.sorted()
    val rank = ceil(p / 100 * sorted.size).toInt()
    return sorted[(rank - 1).coerceIn(0, sorted.size - 1)]
  }
}
