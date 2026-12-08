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
      heldDroppedMs: counters.heldDroppedMs, speakerMutedMs: counters.speakerMutedMs, speakerHoldMsMax: counters.speakerHoldMsMax,
      talkOvers: Double(counters.talkOvers), talkOverPausedMs: counters.talkOverPausedMs,
      talkOverReadyBands: counters.talkOver.map { Double($0.readyBands) },
      talkOverEchoDelayMs: counters.talkOver?.delayMs,
      talkOverEchoGainDb: counters.talkOver.flatMap { Self.finite($0.echoGainDb.max()) },
      talkOverFitDb: counters.talkOver.flatMap { stats in Self.finite(Self.mean(stats.fitDb.filter { $0 < 99 })) },
      talkOverClosestFalseDb: counters.talkOver.flatMap { Self.finite($0.closestFalseDb) },
      talkOverDetectMs: counters.talkOver.flatMap { $0.onsets > 0 ? $0.lastDelayMs : nil },
      talkOverClippedFrames: counters.talkOver.map { Double($0.clippedFrames) })
    return LatencySummary(samples: Double(lag.values.count), capture: stage(capture), model: stage(model),
                          playout: stage(playout), lag: stage(lag), playback: health)
  }

  static func finite(_ value: Float?) -> Double? {
    guard let value, value.isFinite else { return nil }
    return Double(value)
  }

  static func mean(_ values: [Float]) -> Float? {
    values.isEmpty ? nil : values.reduce(0, +) / Float(values.count)
  }
}
