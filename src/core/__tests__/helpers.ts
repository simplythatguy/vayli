import { createLearningCore, createMemoryStorage, loadDictionary, type LearningCore } from '../index'
import type { Scheduler } from '../storage'

/** Writes reach storage only on `flush()`, so tests control timing. */
export const manualScheduler: Scheduler = { schedule: () => {} }

export interface TestClock {
  now: number
  advance(ms: number): void
}

export function createClock(start = Date.UTC(2026, 11, 7, 9, 0, 0)): TestClock {
  const clock = {
    now: start,
    advance(ms: number) {
      clock.now += ms
    },
  }
  return clock
}

export function createTestCore(options: { storage?: ReturnType<typeof createMemoryStorage>; clock?: TestClock } = {}): {
  core: LearningCore
  storage: ReturnType<typeof createMemoryStorage>
  clock: TestClock
} {
  const storage = options.storage ?? createMemoryStorage()
  const clock = options.clock ?? createClock()
  const core = createLearningCore({
    dictionary: loadDictionary(),
    storage,
    writeScheduler: manualScheduler,
    srs: { enableFuzz: false },
    now: () => clock.now,
  })
  return { core, storage, clock }
}

type Console = { log(...values: unknown[]): void }
/** Prints measured numbers in `bun test` output. */
export const report = (...values: unknown[]) => (globalThis as { console?: Console }).console?.log(...values)

type Performance = { now(): number }
export const nowMs = () => (globalThis as unknown as { performance: Performance }).performance.now()
