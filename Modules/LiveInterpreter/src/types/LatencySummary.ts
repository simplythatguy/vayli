import type { PlaybackStats } from './PlaybackStats'
import type { StageStats } from './StageStats'

/**
 * Rolling latency over the most recent utterances (up to 50), split by stage.
 * Each stage is a {@linkcode StageStats}.
 */
export interface LatencySummary {
  /** Utterances in the window. */
  samples: number
  /** Speech start → its chunk sent (chunking and capture). */
  capture: StageStats
  /** Chunk sent → first translated audio received (network and model). */
  model: StageStats
  /** Translated audio received → heard (queue, cushion and output latency). */
  playout: StageStats
  /** Speech start → translation heard. */
  lag: StageStats
  /** Underruns, drops and time-stretching (see {@linkcode PlaybackStats}). */
  playback: PlaybackStats
}
