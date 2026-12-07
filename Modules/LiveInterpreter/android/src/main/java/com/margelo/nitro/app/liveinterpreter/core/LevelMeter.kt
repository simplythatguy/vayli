package com.margelo.nitro.app.liveinterpreter.core

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Turns 16 kHz microphone audio into what the listen control's five bars draw (`MeterEvent`).
 * The same maths as `ios/Core/LevelMeter.swift` (unit-tested there): five 4th-order speech bands
 * plus broadband every 16 ms hop, a minimum-statistics noise floor per channel, decibels mapped
 * from `MARGIN` dB above the floor to `FULL_SCALE_DB` dBFS, fast attack and 120 ms release, bands
 * gated by voice, nothing measured while muted.
 */
class LevelMeter(private val sampleRate: Double = 16000.0) {
  /** Bands in display order (gated by voice) and the broadband level (not gated). */
  class Reading(val bands: DoubleArray, val level: Double)

  private val filters = BAND_EDGES.map { (low, high) -> arrayOf(BandPass(low, high, sampleRate), BandPass(low, high, sampleRate)) }
  private val channels = Array(BAND_EDGES.size + 1) { Channel() }
  private val pending = ShortArray(HOP_SIZE)
  private var pendingCount = 0
  private var gate = 0.0
  private val energies = DoubleArray(BAND_EDGES.size + 1)
  var hops = 0
    private set

  /** Feeds samples. `isMuted(hopIndex)` says whether a hop falls inside a gated window. */
  fun process(samples: ShortArray, isVoice: Boolean, isMuted: (Int) -> Boolean) {
    var index = 0
    while (index < samples.size) {
      val take = min(HOP_SIZE - pendingCount, samples.size - index)
      System.arraycopy(samples, index, pending, pendingCount, take)
      pendingCount += take
      index += take
      if (pendingCount == HOP_SIZE) {
        hop(isMuted(hops), isVoice)
        pendingCount = 0
        hops += 1
      }
    }
  }

  val reading: Reading
    get() = Reading(DoubleArray(DISPLAY_ORDER.size) { snap(channels[DISPLAY_ORDER[it]].value * gate) }, channels[BAND_EDGES.size].value)

  private fun hop(muted: Boolean, isVoice: Boolean) {
    val hopMs = HOP_SIZE / sampleRate * 1000
    energies.fill(0.0)
    for (i in 0 until HOP_SIZE) {
      val x = pending[i] / 32768.0
      for (band in filters.indices) {
        val y = filters[band][1].process(filters[band][0].process(x))
        energies[band] += y * y
      }
      energies[filters.size] += x * x
    }
    for (channel in channels.indices) {
      val decibels = 10 * log10(max(energies[channel] / HOP_SIZE, 1e-12))
      channels[channel].update(decibels, muted, hopMs)
    }
    val open = isVoice && !muted
    gate += ((if (open) 1.0 else 0.0) - gate) * coefficient(if (open) GATE_ATTACK_MS else GATE_RELEASE_MS, hopMs)
  }

  private class Channel {
    var value = 0.0
    var floor = LOWEST_FLOOR_DB
    private var smoothed: Double? = null
    private var energy: Double? = null
    private var windowMin = Double.POSITIVE_INFINITY
    private var windowHops = 0
    private val minima = ArrayDeque<Double>()

    fun update(decibels: Double, muted: Boolean, hopMs: Double) {
      var target = 0.0
      if (!muted) {
        trackFloor(decibels, hopMs)
        val power = 10.0.pow(decibels / 10)
        val previous = energy ?: power
        val next = previous + (power - previous) * coefficient(ENERGY_SMOOTHING_MS, hopMs)
        energy = next
        val bottom = floor + MARGIN
        val top = max(bottom + MIN_SPAN, FULL_SCALE_DB)
        target = min(1.0, max(0.0, (10 * log10(max(next, 1e-12)) - bottom) / (top - bottom)))
      }
      value = snap(value + (target - value) * coefficient(if (target > value) ATTACK_MS else RELEASE_MS, hopMs))
    }

    private fun trackFloor(decibels: Double, hopMs: Double) {
      val power = 10.0.pow(decibels / 10)
      val first = smoothed == null
      val previous = smoothed?.let { 10.0.pow(it / 10) } ?: power
      val next = previous + (power - previous) * coefficient(FLOOR_SMOOTHING_MS, hopMs)
      val level = 10 * log10(max(next, 1e-12))
      smoothed = level
      windowMin = min(windowMin, level)
      windowHops += 1
      if (windowHops == FLOOR_WINDOW_HOPS) {
        minima.addLast(windowMin)
        if (minima.size > FLOOR_WINDOWS) minima.removeFirst()
        windowMin = Double.POSITIVE_INFINITY
        windowHops = 0
      }
      val lowest = min(windowMin, minima.minOrNull() ?: Double.POSITIVE_INFINITY)
      val goal = min(HIGHEST_FLOOR_DB, max(LOWEST_FLOOR_DB, lowest))
      floor = if (first) goal else floor + (goal - floor) * coefficient(if (goal < floor) FLOOR_FALL_MS else FLOOR_RISE_MS, hopMs)
    }
  }

  /** RBJ band-pass (constant 0 dB peak gain), Direct Form I. */
  private class BandPass(low: Double, high: Double, sampleRate: Double) {
    private val b0: Double
    private val b2: Double
    private val a1: Double
    private val a2: Double
    private var x1 = 0.0
    private var x2 = 0.0
    private var y1 = 0.0
    private var y2 = 0.0

    init {
      val centre = sqrt(low * high)
      val q = centre / (high - low)
      val omega = 2 * PI * centre / sampleRate
      val alpha = sin(omega) / (2 * q)
      val a0 = 1 + alpha
      b0 = alpha / a0
      b2 = -alpha / a0
      a1 = -2 * cos(omega) / a0
      a2 = (1 - alpha) / a0
    }

    fun process(x: Double): Double {
      val y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2
      x2 = x1
      x1 = x
      y2 = y1
      y1 = y
      return y
    }
  }

  companion object {
    val BAND_EDGES = listOf(90.0 to 250.0, 250.0 to 600.0, 600.0 to 1400.0, 1400.0 to 3000.0, 3000.0 to 7000.0)
    val DISPLAY_ORDER = intArrayOf(3, 1, 0, 2, 4)
    const val HOP_SIZE = 256
    const val MARGIN = 7.0
    const val FULL_SCALE_DB = -22.0
    const val MIN_SPAN = 30.0
    const val ATTACK_MS = 12.0
    const val RELEASE_MS = 120.0
    const val GATE_ATTACK_MS = 15.0
    const val GATE_RELEASE_MS = 90.0
    const val ENERGY_SMOOTHING_MS = 10.0
    const val FLOOR_SMOOTHING_MS = 60.0
    const val FLOOR_WINDOW_HOPS = 31
    const val FLOOR_WINDOWS = 6
    const val FLOOR_FALL_MS = 300.0
    const val FLOOR_RISE_MS = 1200.0
    const val LOWEST_FLOOR_DB = -80.0
    const val HIGHEST_FLOOR_DB = -20.0

    fun coefficient(timeConstantMs: Double, hopMs: Double) = 1 - exp(-hopMs / timeConstantMs)

    /** Tiny values are 0, so a still meter reads exactly 0. */
    fun snap(value: Double) = if (value < 0.005) 0.0 else value
  }
}

/** Paces `MeterEvent`s at about 30 a second whatever the size of the audio deliveries. */
class MeterPacer {
  private var nextMs = Double.NEGATIVE_INFINITY

  fun isDue(nowMs: Double): Boolean {
    if (nowMs < nextMs - 4) return false
    nextMs = if (nowMs - nextMs < INTERVAL_MS) nextMs + INTERVAL_MS else nowMs + INTERVAL_MS
    return true
  }

  companion object {
    const val INTERVAL_MS = 1000.0 / 30
  }
}
