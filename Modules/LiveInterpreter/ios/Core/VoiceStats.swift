import Foundation

/// Playback health counters for one voice; summed into `PlaybackStats`.
struct VoiceStats: Equatable {
  var underruns = 0
  var jitterUnderruns = 0
  var gapMsTotal = 0.0
  var lateChunks = 0
  var droppedSilentChunks = 0
  var stretchedChunks = 0
  var playedMs = 0.0
  var cushionMs = 0.0

  static func + (a: VoiceStats, b: VoiceStats) -> VoiceStats {
    VoiceStats(underruns: a.underruns + b.underruns, jitterUnderruns: a.jitterUnderruns + b.jitterUnderruns,
               gapMsTotal: a.gapMsTotal + b.gapMsTotal, lateChunks: a.lateChunks + b.lateChunks,
               droppedSilentChunks: a.droppedSilentChunks + b.droppedSilentChunks,
               stretchedChunks: a.stretchedChunks + b.stretchedChunks, playedMs: a.playedMs + b.playedMs,
               cushionMs: max(a.cushionMs, b.cushionMs))
  }
}
