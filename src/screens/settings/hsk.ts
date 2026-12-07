// Words you know: seeding HSK words as Known through the learning core (default: none).
//
// Raising the level seeds the new levels (`core.seedFromHsk`, which leaves words with any history
// alone). Lowering it undoes the seed of the dropped levels (`core.unseedFromHsk`): the core records
// which Known words came from the seed, so words the owner marked Known keep their mark.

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
  if (to > from) return core.seedFromHsk({ levels: HSK_LEVELS.filter((l) => l > from && l <= to), as: 'known' })
  if (to < from) return core.unseedFromHsk({ levels: HSK_LEVELS.filter((l) => l > to && l <= from) })
  return 0
}
