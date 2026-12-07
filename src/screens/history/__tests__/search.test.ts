import { describe, expect, test } from 'bun:test'
import { emphasisSegments, findRanges, searchHistory, wordStarts, type SearchHit } from '../search'
import { at, createHistoryFixture } from './helpers'

function run(query: string, f: ReturnType<typeof createHistoryFixture>): SearchHit[] {
  const hits: SearchHit[] = []
  for (const batch of searchHistory(query, { log: f.core.log, split: f.core.split, heardWordsBySound: f.core.heardWordsBySound })) hits.push(...batch)
  return hits
}

function seed() {
  const f = createHistoryFixture()
  f.log('sat', at(8, 20, 0), 'S2', '我去买牛奶。', "I'm going to buy milk.")
  f.log('am', at(0, 8, 12), 'S1', '你要牛奶还是咖啡？', 'Do you want milk or coffee?')
  f.log('pm', at(0, 21, 40), 'S2', '冰箱里的牛奶是谁的？', 'Whose milk is in the fridge?')
  f.log('other', at(0, 21, 41), 'S1', '我想吃饺子', 'I want dumplings')
  f.log('mine', at(0, 21, 42), 'owner', '牛奶是我的。', 'The milk is mine.')
  return f
}

describe('word search view model', () => {
  test('"every sentence where I heard 牛奶": the core word index, newest first, with the match offsets', () => {
    const hits = run('牛奶', seed())
    // The owner's own English line has a Chinese translation, but nobody said it in Chinese: the index has only what was heard.
    expect(hits.map((h) => h.utteranceId)).toEqual(['pm', 'am', 'sat'])
    expect(hits[0]).toMatchObject({ day: '2026-12-07', matchIn: 'zh', chinese: '冰箱里的牛奶是谁的？', english: 'Whose milk is in the fridge?', ranges: [[4, 6]] })
  })

  test('a multi-word query needs every word, in order', () => {
    expect(run('买牛奶', seed()).map((h) => h.utteranceId)).toEqual(['sat'])
    expect(run('牛奶买', seed())).toEqual([])
  })

  test('English searches both sides of every line, case-insensitively', () => {
    const hits = run('MILK', seed())
    expect(hits.map((h) => h.utteranceId)).toEqual(['mine', 'pm', 'am', 'sat'])
    expect(hits[0]).toMatchObject({ matchIn: 'en', english: 'The milk is mine.', ranges: [[4, 8]] })
  })

  test('pinyin without tones finds the heard word by its sound, the word underlined, before English matches', () => {
    const f = seed()
    const hits = run('niunai', f)
    expect(hits.map((h) => h.utteranceId)).toEqual(['pm', 'am', 'sat'])
    expect(hits[0]).toMatchObject({ matchIn: 'zh', ranges: [[4, 6]] })
    expect(run('jiao zi', f).map((h) => h.utteranceId)).toEqual(['other'])
  })

  test('deleted conversations are erased from the log, so they are not found', () => {
    const f = seed()
    f.history.remove('2026-12-07/pm')
    expect(f.core.log.get('pm')).toBeUndefined()
    expect(run('牛奶', f).map((h) => h.utteranceId)).toEqual(['am', 'sat'])
  })

  test('the scan stops at the limit and yields one batch per day', () => {
    const f = seed()
    const batches = [...searchHistory('milk', { log: f.core.log, split: f.core.split, heardWordsBySound: f.core.heardWordsBySound }, 2)]
    expect(batches.flat().length).toBe(2)
    expect(batches).toHaveLength(1)
    expect(run('   ', f)).toEqual([])
  })

  test('the match is cut out as its own runs, at word edges, for the emphasis', () => {
    const f = seed()
    const text = '冰箱里的牛奶是谁的？'
    const segments = emphasisSegments(text, findRanges(text, '牛奶', false), f.core.split(text).map((t) => t.start))
    expect(segments.filter((s) => s.match).map((s) => s.text).join('')).toBe('牛奶')
    expect(segments.map((s) => s.text).join('')).toBe(text)
    expect(segments.find((s) => s.text === '冰箱')?.match).toBe(false)

    const english = 'Do you want milk or coffee?'
    const en = emphasisSegments(english, findRanges(english, 'milk', true), wordStarts(english))
    expect(en.map((s) => [s.text, s.match])).toEqual([
      ['Do ', false], ['you ', false], ['want ', false], ['milk', true], [' ', false], ['or ', false], ['coffee?', false],
    ])
  })
})
