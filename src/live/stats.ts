import type { LatencySummary } from './types'

/** Nearest-rank percentile, the same rule as the native LatencyStats. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const rank = Math.ceil((p / 100) * sorted.length)
  return sorted[Math.max(0, Math.min(sorted.length - 1, rank - 1))]!
}

export type StageSample = { capture: number; model: number; playout: number; lag: number }

/** Rolling p50/p95 over the last `capacity` utterances, per stage. */
export function summarize(samples: readonly StageSample[], capacity = 50): LatencySummary {
  const recent = samples.slice(-capacity)
  const stage = (pick: (sample: StageSample) => number) => {
    const values = recent.map(pick)
    return { p50: percentile(values, 50), p95: percentile(values, 95) }
  }
  return {
    samples: recent.length,
    capture: stage((s) => s.capture),
    model: stage((s) => s.model),
    playout: stage((s) => s.playout),
    lag: stage((s) => s.lag),
    playback: {
      minutes: 0, underruns: 0, underrunsPerMinute: 0, jitterUnderruns: 0, gapMsTotal: 0, lateChunks: 0,
      droppedSilentChunks: 0, stretchedChunks: 0, cushionMs: 0, schedulerLateMaxMs: 0,
      routeSwitches: 0, routeSwitchMsMax: 0, requeuedOnRestartMs: 0,
    },
  }
}
