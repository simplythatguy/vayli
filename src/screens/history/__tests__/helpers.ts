import { createLearningCore, createMemoryStorage, loadDictionary, type LearningCore } from '../../../core'
import { createHistoryStore, type HistoryStore } from '../store'

/** A real learning core on memory storage, writes kept in memory until flush, and a History store over it. */
export function createHistoryFixture(now = new Date(2026, 11, 7, 22, 0).getTime()): {
  core: LearningCore
  history: HistoryStore
  storage: Map<string, string>
  log(id: string, time: number, speaker: string, zh: string, en: string): void
  now: number
} {
  const core = createLearningCore({ dictionary: loadDictionary(), storage: createMemoryStorage(), writeScheduler: { schedule: () => {} }, now: () => now })
  const storage = new Map<string, string>()
  const history = createHistoryStore({
    log: core.log,
    storage: { getString: (k) => storage.get(k), set: (k, v) => void storage.set(k, v) },
    now: () => now,
  })
  return {
    core,
    history,
    storage,
    now,
    log(id, time, speaker, zh, en) {
      const owner = speaker === 'owner'
      core.finalizeUtterance({ id, time, speaker, language: owner ? 'en' : 'zh', text: owner ? en : zh, translation: owner ? zh : en })
    },
  }
}

export const MIN = 60_000

/** Local time on a day relative to 7 Dec 2026. */
export function at(daysAgo: number, hour: number, minute: number): number {
  return new Date(2026, 11, 7 - daysAgo, hour, minute).getTime()
}
