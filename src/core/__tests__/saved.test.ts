import { describe, expect, test } from 'bun:test'
import { createMemoryStorage, type FetchLike } from '../index'
import { createSearch } from '../search'
import { createTestCore } from './helpers'

const MINUTE = 60 * 1000

describe('isSaved', () => {
  test('a word is saved while it has review cards, whatever its state', () => {
    const { core } = createTestCore()
    expect(core.isSaved('冰箱')).toBe(false)
    core.practise('冰箱')
    expect(core.isSaved('冰箱')).toBe(true)
    core.markKnown('冰箱')
    expect(core.getState('冰箱')).toBe('known')
    expect(core.isSaved('冰箱')).toBe(true)
    core.stopPractising('冰箱')
    expect(core.isSaved('冰箱')).toBe(false)
  })

  test('a phrase is saved while it is in the phrase bank as saved', () => {
    const { core } = createTestCore()
    core.savePhrase('你吃了吗')
    expect(core.isSaved('你吃了吗')).toBe(true)
    expect(core.isPhraseSaved('你吃了吗')).toBe(true)
    expect(core.isPhraseSaved('冰箱')).toBe(false)
    core.unsavePhrase('你吃了吗')
    expect(core.isSaved('你吃了吗')).toBe(false)
    expect(core.isPhraseSaved('你吃了吗')).toBe(false)
  })

  test('search results use it: a saved word that became known still shows as saved', () => {
    const { core, clock } = createTestCore()
    core.practise('冰箱')
    core.markKnown('冰箱')
    const search = createSearch({ learning: core, storage: createMemoryStorage(), now: () => clock.now })
    const result = search.search('冰箱').results[0]!
    expect(result.text).toBe('冰箱')
    expect(result.state).toBe('known')
    expect(result.saved).toBe(true)
    expect(search.search('冰').results.find((r) => r.text === '冰')?.saved).toBe(false)
  })
})

describe('saved phrases are durable', () => {
  test('savedPhrases() lists them newest first, also after a restart', () => {
    const storage = createMemoryStorage()
    const first = createTestCore({ storage })
    first.core.finalizeUtterance({ id: 'a', time: first.clock.now, speaker: 'S1', language: 'zh', text: '垃圾满了' })
    first.core.savePhrase('垃圾满了')
    first.clock.advance(MINUTE)
    first.core.savePhrase('请再说一遍')
    first.core.flush()
    const second = createTestCore({ storage, clock: first.clock })
    expect(second.core.isPhraseSaved('垃圾满了')).toBe(true)
    const saved = second.core.savedPhrases()
    expect(saved.map((p) => p.text)).toEqual(['请再说一遍', '垃圾满了'])
    expect(saved[1]!.count).toBe(1)
    expect(saved.every((p) => p.saved)).toBe(true)
  })

  test('deletePhrase removes it from the bank, the saved list and the review deck, durably', () => {
    const storage = createMemoryStorage()
    const first = createTestCore({ storage })
    for (const id of ['a', 'b']) first.core.finalizeUtterance({ id, time: first.clock.now, speaker: 'S1', language: 'zh', text: '垃圾满了' })
    first.core.savePhrase('垃圾满了')
    expect(first.core.dueCards().some((card) => card.text === '垃圾满了')).toBe(true)
    first.core.deletePhrase('垃圾满了')
    expect(first.core.isPhraseSaved('垃圾满了')).toBe(false)
    expect(first.core.isSaved('垃圾满了')).toBe(false)
    expect(first.core.savedPhrases()).toEqual([])
    expect(first.core.topPhrases(20).map((p) => p.text)).not.toContain('垃圾满了')
    expect(first.core.dueCards().some((card) => card.text === '垃圾满了')).toBe(false)
    first.core.flush()
    expect(Array.from(storage.map.keys()).some((key) => key.startsWith('p/') && key.endsWith('垃圾满了'))).toBe(false)
    const second = createTestCore({ storage })
    expect(second.core.topPhrases(20).map((p) => p.text)).not.toContain('垃圾满了')
    // The lines it was heard in stay; only the phrase bank forgets it.
    expect(second.core.log.get('a')?.text).toBe('垃圾满了')
  })
})

describe('saving a phrase with meanings the caller already has', () => {
  test('savePhrase(text, meaning) stores the meaning without asking Gemini', async () => {
    let requests = 0
    const fetch: FetchLike = async () => {
      requests++
      throw new Error('no network in this test')
    }
    const { core, clock } = createTestCore()
    const search = createSearch({ learning: core, storage: createMemoryStorage(), now: () => clock.now, gemini: { apiKey: () => 'key', fetch } })
    const known = { literal: 'can take salt pass to me?', meaning: 'Can you pass me the salt?', usage: 'At the table.' }
    search.save('能把盐递给我吗', known)
    await Promise.resolve()
    expect(requests).toBe(0)
    expect(core.isPhraseSaved('能把盐递给我吗')).toBe(true)
    expect(core.phraseMeaning('能把盐递给我吗')).toMatchObject({ ...known, replies: [], source: 'gemini' })
    core.savePhrase('我听不懂', { literal: 'I listen not understand', meaning: "I don't understand" })
    expect(core.phraseMeaning('我听不懂')).toMatchObject({ meaning: "I don't understand", usage: '' })
  })
})
