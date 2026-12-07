package com.margelo.nitro.app.platform

/**
 * Tells the rest of the app (the live interpreter) when a word or phrase is audible, so it can keep
 * that time out of the translation. Times are `SystemClock.elapsedRealtimeNanos() / 1e6`, the clock
 * the live engine uses. Same contract as the iOS `TingPlatformPlayback` notification.
 */
object PlaybackNotice {
  fun interface Listener {
    fun onPlayback(active: Boolean, startMs: Double, endMs: Double, audibleToMicrophone: Boolean)
  }

  private val listeners = LinkedHashSet<Listener>()

  fun add(listener: Listener) = synchronized(listeners) { listeners.add(listener) }

  fun remove(listener: Listener) = synchronized(listeners) { listeners.remove(listener) }

  internal fun post(active: Boolean, startMs: Double, endMs: Double, audibleToMicrophone: Boolean) {
    val snapshot = synchronized(listeners) { listeners.toList() }
    for (listener in snapshot) listener.onPlayback(active, startMs, endMs, audibleToMicrophone)
  }
}
