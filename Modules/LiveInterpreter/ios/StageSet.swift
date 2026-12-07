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

  func summary(playback: VoiceStats, schedulerLateMaxMs: Double, switches: SwitchStats) -> LatencySummary {
    func stage(_ stats: LatencyStats) -> StageStats { StageStats(p50: stats.percentile(50), p95: stats.percentile(95)) }
    let minutes = playback.playedMs / 60_000
    let health = PlaybackStats(
      minutes: minutes, underruns: Double(playback.underruns),
      underrunsPerMinute: minutes > 0 ? Double(playback.underruns) / minutes : 0,
      jitterUnderruns: Double(playback.jitterUnderruns), gapMsTotal: playback.gapMsTotal,
      lateChunks: Double(playback.lateChunks), droppedSilentChunks: Double(playback.droppedSilentChunks),
      stretchedChunks: Double(playback.stretchedChunks), cushionMs: playback.cushionMs,
      schedulerLateMaxMs: schedulerLateMaxMs, routeSwitches: Double(switches.count),
      routeSwitchMsMax: switches.maxMs, requeuedOnRestartMs: switches.requeuedMs)
    return LatencySummary(samples: Double(lag.values.count), capture: stage(capture), model: stage(model),
                          playout: stage(playout), lag: stage(lag), playback: health)
  }
}
