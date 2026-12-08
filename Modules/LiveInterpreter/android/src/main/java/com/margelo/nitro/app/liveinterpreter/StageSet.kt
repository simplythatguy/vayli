package com.margelo.nitro.app.liveinterpreter

import com.margelo.nitro.app.liveinterpreter.core.LatencyStats
import com.margelo.nitro.app.liveinterpreter.core.TalkOverDetector
import com.margelo.nitro.app.liveinterpreter.core.TimingRecord
import com.margelo.nitro.app.liveinterpreter.core.VoiceStats

/** Engine counters beyond the voices' own (EngineCounters.swift; Android has no switching tier). */
internal data class EngineCounters(
  val reactionDroppedMs: Double = 0.0,
  val repeatDroppedMs: Double = 0.0,
  val platformGatedMs: Double = 0.0,
  val pausedMs: Double = 0.0,
  val rotations: Int = 0,
  val heldDroppedMs: Double = 0.0,
  /** Talk-over: pauses of the loudspeaker's voice for a talker, the audio kept, and the detector's numbers. */
  val talkOvers: Int = 0,
  val talkOverPausedMs: Double = 0.0,
  val talkOver: TalkOverDetector.Stats? = null,
)

/** The four rolling latency stages behind `LatencySummary`. */
internal class StageSet {
  private val capture = LatencyStats()
  private val model = LatencyStats()
  private val playout = LatencyStats()
  private val lag = LatencyStats()

  fun add(record: TimingRecord) {
    capture.add(record.firstAudioSentMs - record.speechStartMs)
    model.add(record.firstTranslationReceivedMs - record.firstAudioSentMs)
    playout.add(record.firstTranslationPlayedMs - record.firstTranslationReceivedMs)
    lag.add(record.firstTranslationPlayedMs - record.speechStartMs)
  }

  fun summary(playback: VoiceStats, schedulerLateMaxMs: Double, counters: EngineCounters): LatencySummary {
    fun stage(stats: LatencyStats) = StageStats(stats.percentile(50.0), stats.percentile(95.0))
    val minutes = playback.playedMs / 60_000
    val talk = counters.talkOver
    val health = PlaybackStats(
      minutes, playback.underruns.toDouble(), if (minutes > 0) playback.underruns / minutes else 0.0,
      playback.jitterUnderruns.toDouble(), playback.gapMsTotal, playback.lateChunks.toDouble(),
      playback.droppedSilentChunks.toDouble(), playback.stretchedChunks.toDouble(), playback.cushionMs, schedulerLateMaxMs,
      0.0, 0.0, 0.0, counters.reactionDroppedMs, counters.repeatDroppedMs, counters.platformGatedMs, counters.pausedMs,
      counters.rotations.toDouble(), counters.heldDroppedMs, 0.0, 0.0,
      counters.talkOvers.toDouble(), counters.talkOverPausedMs, talk?.readyBands?.toDouble(), talk?.delayMs,
      talk?.echoGainDb?.filter { it.isFinite() }?.maxOrNull()?.toDouble(),
      talk?.fitDb?.filter { it < 99f }?.takeIf { it.isNotEmpty() }?.average(),
      talk?.closestFalseDb?.takeIf { it.isFinite() }?.toDouble(),
      talk?.takeIf { it.onsets > 0 }?.lastDelayMs, talk?.clippedFrames?.toDouble(),
    )
    return LatencySummary(lag.values.size.toDouble(), stage(capture), stage(model), stage(playout), stage(lag), health)
  }
}
