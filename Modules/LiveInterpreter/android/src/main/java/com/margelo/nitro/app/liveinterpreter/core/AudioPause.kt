package com.margelo.nitro.app.liveinterpreter.core

/** When listening pauses for another app's audio and when it resumes (AudioPause.swift). */
class AudioPause {
  sealed class Event {
    object InterruptionBegan : Event()
    data class InterruptionEnded(val shouldResume: Boolean) : Event()
    data class OtherAudio(val playing: Boolean, val atMs: Double) : Event()
    object AppBecameActive : Event()
  }

  enum class Action { NONE, PAUSE, RESUME }

  var isPaused = false
    private set
  private var otherQuietSinceMs: Double? = null
  private var otherPlaying = false

  fun handle(event: Event): Action = when (event) {
    is Event.InterruptionBegan -> pause()
    is Event.InterruptionEnded -> if (event.shouldResume && !otherPlaying) resume() else Action.NONE
    is Event.OtherAudio -> {
      otherPlaying = event.playing
      if (event.playing) {
        otherQuietSinceMs = null
        pause()
      } else {
        val since = otherQuietSinceMs ?: event.atMs.also { otherQuietSinceMs = it }
        if (isPaused && event.atMs - since >= QUIET_MS) resume() else Action.NONE
      }
    }
    is Event.AppBecameActive -> if (isPaused && !otherPlaying) resume() else Action.NONE
  }

  fun resumeFailed() {
    isPaused = true
  }

  private fun pause(): Action {
    if (isPaused) return Action.NONE
    isPaused = true
    return Action.PAUSE
  }

  private fun resume(): Action {
    if (!isPaused) return Action.NONE
    isPaused = false
    return Action.RESUME
  }

  companion object {
    const val QUIET_MS = 1500.0
  }
}
