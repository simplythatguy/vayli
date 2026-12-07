// One `Search` (src/core/search.ts) per learning core, created on first use.

import { MMKV } from 'nitro-mmkv'
import { settings } from '../../app/services'
import { createMemoryStorage, createMmkvStorage, type LearningCore } from '../../core'
import { createSearch, type Search } from '../../core/search'
import { appDeps, type ScreenDeps } from '../learn/shared/deps'
import { searchLearning } from './searchLearning'

const searches = new WeakMap<LearningCore, Search>()

export function searchFor(deps: ScreenDeps): Search {
  const existing = searches.get(deps.core)
  if (existing !== undefined) return existing
  const real = deps.core === appDeps.core
  const search = createSearch({
    learning: searchLearning(deps.core),
    // Recent searches only (keys start with `q/`); a store of their own keeps them apart from learning data.
    storage: real ? createMmkvStorage(new MMKV({ id: 'ting-search' })) : createMemoryStorage(),
    gemini: { apiKey: () => settings.get().apiKey || undefined },
    now: deps.now,
  })
  searches.set(deps.core, search)
  return search
}
