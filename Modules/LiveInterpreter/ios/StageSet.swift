import Foundation

/// The four rolling latency stages behind `LatencySummary`.
struct StageSet {
  private var capture = LatencyStats()
  private var model = LatencyStats()
  private var playout = LatencyStats()
  private var lag = LatencyStats()

  mutating func add(_ record: TimingRecord) {
    capture.add(record.firstAudioSentMs - record.speechStartMs)
    model.add(record.firstTranslationReceivedMs - record.firstAudioSentMs)
    playout.add(record.firstTranslationPlayedMs - record.firstTranslationReceivedMs)
    lag.add(record.firstTranslationPlayedMs - record.speechStartMs)
  }

  func summary(playback: VoiceStats, schedulerLateMaxMs: Double, counters: EngineCounters) -> LatencySummary {
    func stage(_ stats: LatencyStats) -> StageStats { StageStats(p50: stats.percentile(50), p95: stats.percentile(95)) }
    let minutes = playback.playedMs / 60_000
    let health = PlaybackStats(
      minutes: minutes, underruns: Double(playback.underruns),
      underrunsPerMinute: minutes > 0 ? Double(playback.underruns) / minutes : 0,
      jitterUnderruns: Double(playback.jitterUnderruns), gapMsTotal: playback.gapMsTotal,
      lateChunks: Double(playback.lateChunks), droppedSilentChunks: Double(playback.droppedSilentChunks),
      stretchedChunks: Double(playback.stretchedChunks), cushionMs: playback.cushionMs,
      schedulerLateMaxMs: schedulerLateMaxMs, routeSwitches: Double(counters.switches),
      routeSwitchMsMax: counters.switchMsMax, requeuedOnRestartMs: counters.requeuedMs,
      reactionDroppedMs: counters.reactionDroppedMs, repeatDroppedMs: counters.repeatDroppedMs,
      platformGatedMs: counters.platformGatedMs, pausedMs: counters.pausedMs, rotations: Double(counters.rotations),
      heldDroppedMs: counters.heldDroppedMs, speakerMutedMs: counters.speakerMutedMs, speakerHoldMsMax: counters.speakerHoldMsMax)
    return LatencySummary(samples: Double(lag.values.count), capture: stage(capture), model: stage(model),
                          playout: stage(playout), lag: stage(lag), playback: health)
  }
}
