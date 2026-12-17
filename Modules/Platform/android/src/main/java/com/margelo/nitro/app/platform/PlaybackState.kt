package com.margelo.nitro.app.platform

import android.os.SystemClock

/** The one current sound, shared by JS calls and player callbacks (both on the main looper). */
internal class PlaybackState {
  data class Current(val id: Int, var durationMs: Double, var estimated: Boolean, var startMs: Double?)

  private var current: Current? = null
  private var lastId = 0

  /** Makes a new play current; returns its id and the id it replaced. */
  @Synchronized
  fun begin(durationMs: Double, estimated: Boolean): Pair<Int, Int?> {
    lastId += 1
    val replaced = current?.id
    current = Current(lastId, durationMs, estimated, null)
    return lastId to replaced
  }

  @Synchronized
  fun isCurrent(id: Int) = current?.id == id

  /** Whether `id` is current and its sound has begun. */
  @Synchronized
  fun hasStarted(id: Int) = current?.let { it.id == id && it.startMs != null } == true

  @Synchronized
  fun markStarted(id: Int) {
    if (current?.id == id) current?.startMs = nowMs()
  }

  @Synchronized
  fun setDuration(id: Int, durationMs: Double, estimated: Boolean) {
    current?.takeIf { it.id == id }?.let {
      it.durationMs = durationMs
      it.estimated = estimated
    }
  }

  @Synchronized
  fun end(id: Int): Boolean {
    if (current?.id != id) return false
    current = null
    return true
  }

  @Synchronized
  fun endCurrent(): Int? = current?.id.also { current = null }

  @Synchronized
  fun snapshot(): Current? = current?.copy()

  fun progress(): PlaybackProgress {
    val now = snapshot() ?: return PlaybackProgress(0.0, 0.0, 0.0)
    val elapsed = now.startMs?.let { (nowMs() - it).coerceAtLeast(0.0) } ?: 0.0
    return PlaybackProgress(now.id.toDouble(), elapsed.coerceAtMost(now.durationMs), now.durationMs)
  }

  companion object {
    fun nowMs(): Double = SystemClock.elapsedRealtimeNanos() / 1_000_000.0
  }
}
