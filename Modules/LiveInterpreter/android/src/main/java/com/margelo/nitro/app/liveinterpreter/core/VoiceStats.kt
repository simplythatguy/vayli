package com.margelo.nitro.app.liveinterpreter.core

/** Playback health counters for one voice; summed into `PlaybackStats`. */
data class VoiceStats(
  val underruns: Int = 0,
  val jitterUnderruns: Int = 0,
  val gapMsTotal: Double = 0.0,
  val lateChunks: Int = 0,
  val droppedSilentChunks: Int = 0,
  val stretchedChunks: Int = 0,
  val playedMs: Double = 0.0,
  val cushionMs: Double = 0.0,
) {
  operator fun plus(other: VoiceStats) = VoiceStats(
    underruns + other.underruns, jitterUnderruns + other.jitterUnderruns, gapMsTotal + other.gapMsTotal,
    lateChunks + other.lateChunks, droppedSilentChunks + other.droppedSilentChunks,
    stretchedChunks + other.stretchedChunks, playedMs + other.playedMs, maxOf(cushionMs, other.cushionMs),
  )
}
