// Development fixtures for every Search state (search-01 … search-09) on the in-memory conversation core
// (../learn/fixtures.ts). The translation is canned so the sentence states need no key or network.

import type { Search, TranslateResult } from '../../core/search'
import { conversationDeps } from '../learn/fixtures'
import type { ScreenDeps } from '../learn/shared/deps'
import { setPhraseSaved } from '../learn/shared/phraseSaved'
import { searchFor } from './searchService'

export type SearchFixture = 'recent' | 'english' | 'chinese' | 'sound' | 'sentence' | 'noResult' | 'offline' | 'wordSheet' | 'phraseSaved'

export interface SearchFixtureSetup {
  readonly deps: ScreenDeps
  readonly search: Search
  readonly query: string
  /** Open this result's sheet once the list shows. */
  readonly open?: string
  readonly keyboard: boolean
}

const QUERIES: Readonly<Record<SearchFixture, string>> = {
  recent: '',
  english: 'fridge',
  chinese: '牛奶',
  sound: 'sheeyeh',
  sentence: 'where is the charger',
  noResult: 'qwzx',
  offline: 'where is the charger',
  wordSheet: 'fridge',
  phraseSaved: 'where is the charger',
}

export function searchFixture(fixture: SearchFixture): SearchFixtureSetup {
  const deps = conversationDeps()
  const { core } = deps
  const base = searchFor(deps)
  for (const q of ['where is the charger', '红烧肉', 'fridge']) base.remember(q)
  core.practise('牛奶')
  core.markKnown('奶')
  core.markKnown('谢谢')
  core.markKnown('谢')
  const chinese = '充电器在哪里？'
  const translate = (text: string): Promise<TranslateResult> => {
    if (fixture === 'offline') return Promise.resolve({ status: 'needs-connection', reason: 'offline' })
    if (text.trim() !== 'where is the charger') return Promise.resolve({ status: 'needs-connection', reason: 'no-key' })
    const words = core.view(chinese)
    return Promise.resolve({
      status: 'ok',
      phrase: {
        direction: 'en-zh',
        source: text,
        chinese,
        literal: 'charger at where',
        meaning: 'Where is the charger?',
        usage: '',
        words,
        readings: words.flatMap((w) => w.readings),
        pinyin: words.map((w) => w.pinyin).filter((p) => p !== '').join(' '),
        respelling: words.map((w) => w.respelling).filter((p) => p !== '').join(' '),
        saved: base.isSaved(chinese),
      },
    })
  }
  if (fixture === 'phraseSaved') setPhraseSaved(core, chinese, true)
  const search: Search = { ...base, translate }
  return {
    deps,
    search,
    query: QUERIES[fixture],
    open: fixture === 'wordSheet' ? '冰箱' : fixture === 'phraseSaved' ? chinese : undefined,
    keyboard: fixture !== 'wordSheet' && fixture !== 'phraseSaved' && fixture !== 'chinese' && fixture !== 'offline',
  }
}
