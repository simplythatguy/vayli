// Words you know: seeding HSK words as Known through the learning core (default: none).
//
// Raising the level seeds the new levels (`core.seedFromHsk`, which leaves words with any history
// alone). Lowering it un-marks the seeded words of the dropped levels. The core does not record which
// Known words came from a seed, so a word is treated as seeded when it is Known and was never heard;
// a word the owner long-pressed in a transcript has been heard and keeps its mark.

import type { LearningCore } from '../../core'
import { HSK_LEVELS, cumulative } from './model'

function levelWords(core: LearningCore, level: number): string[] {
  const dict = core.dictionary
  const out: string[] = []
  for (const id of dict.idsWithHsk([level])) if (!dict.isParticle(id)) out.push(dict.wordOf(id))
  return out
}

let countsCache: number[] | undefined

/** Words per cumulative level: index 0 is HSK 1. Computed once (a scan of the dictionary metadata). */
export function hskCounts(core: LearningCore): number[] {
  countsCache ??= cumulative(HSK_LEVELS.map((level) => levelWords(core, level).length))
  return countsCache
}

/** Moves the seed from level `from` to level `to` (0 = none). Returns how many words changed. */
export function applyHskLevel(core: LearningCore, from: number, to: number): number {
  if (to > from) {
    const levels = HSK_LEVELS.filter((l) => l > from && l <= to)
    return core.seedFromHsk({ levels, as: 'known' })
  }
  let changed = 0
  for (const level of HSK_LEVELS.filter((l) => l > to && l <= from)) {
    for (const word of levelWords(core, level)) {
      const details = core.describeWord(word)
      if (details.state === 'known' && details.heardCount === 0) {
        core.unmarkKnown(word)
        changed++
      }
    }
  }
  return changed
}
