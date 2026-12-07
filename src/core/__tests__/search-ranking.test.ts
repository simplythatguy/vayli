import { describe, expect, test } from 'bun:test'
import { createMemoryStorage, loadDictionary } from '../index'
import { createSearch } from '../search'
import { createTestCore } from './helpers'

const { core, clock } = createTestCore()
const search = createSearch({ learning: core, storage: createMemoryStorage(), now: () => clock.now })
const top = (query: string, n = 1) => search.search(query).results.slice(0, n).map((result) => result.text)

/** Everyday queries whose first result is not in doubt. */
const ENGLISH: [string, string][] = [
  ['eat', '吃'], ['water', '水'], ['fridge', '冰箱'], ['hello', '你好'], ['money', '钱'], ['dog', '狗'], ['cat', '猫'],
  ['tea', '茶'], ['coffee', '咖啡'], ['door', '门'], ['key', '钥匙'], ['tomorrow', '明天'], ['today', '今天'],
  ['friend', '朋友'], ['teacher', '老师'], ['cold', '冷'], ['hot', '热'], ['buy', '买'], ['tired', '累'],
  ['dumpling', '饺子'], ['chopsticks', '筷子'], ['garbage', '垃圾'],
]
const PINYIN: [string, string][] = [
  ['nihao', '你好'], ['xiexie', '谢谢'], ['bingxiang', '冰箱'], ['chifan', '吃饭'], ['shuijiao', '睡觉'],
  ['mingtian', '明天'], ['pengyou', '朋友'], ['zaijian', '再见'], ['duibuqi', '对不起'], ['meiguanxi', '没关系'],
  ['jiaozi', '饺子'], ['kafei', '咖啡'], ['niunai', '牛奶'], ['shouji', '手机'], ['xihuan', '喜欢'], ['laoshi', '老师'],
  ['jintian', '今天'], ['kuaizi', '筷子'], ['xizao', '洗澡'], ['fangzu', '房租'], ['laji', '垃圾'],
]

describe('search ranking: everyday queries', () => {
  test('English words give the everyday word first', () => {
    const wrong = ENGLISH.filter(([query, want]) => top(query)[0] !== want).map(([query, want]) => `${query}: want ${want}, got ${top(query, 3).join(' ')}`)
    expect(wrong).toEqual([])
  })

  test('toneless pinyin gives the everyday word first', () => {
    const wrong = PINYIN.filter(([query, want]) => top(query)[0] !== want).map(([query, want]) => `${query}: want ${want}, got ${top(query, 3).join(' ')}`)
    expect(wrong).toEqual([])
  })

  test('"fan": the English meanings first, then 饭 before every other sound match, and no misread rare character', () => {
    const results = search.search('fan').results.slice(0, 12)
    expect(results.slice(0, 3).map((r) => r.text)).toContain('扇子')
    const rice = results.findIndex((r) => r.text === '饭')
    expect(rice).toBeGreaterThan(-1)
    const firstSoundOnly = results.findIndex((r) => r.match === 'sound')
    expect(firstSoundOnly === -1 || firstSoundOnly > rice).toBe(true)
    expect(results.map((r) => r.text)).not.toContain('翻')
    expect(results.map((r) => r.text)).not.toContain('笵')
  })

  test('the subtitle counts drop characters that are encoding damage (Big5 read as GBK)', () => {
    const d = loadDictionary()
    expect(d.cost(d.idOf('笵'))).toBeGreaterThan(d.cost(d.idOf('饭')) + 5)
    expect(d.cost(d.idOf('碞'))).toBeGreaterThan(d.cost(d.idOf('是')) + 10)
  })
})

describe('search ranking: sound-it-out spellings match whole words', () => {
  test('"sheeyeh" already shows 谢谢 first, and so does the whole word typed any way', () => {
    for (const query of ['sheeyeh', 'sheeyeh sheeyeh', 'sheeyehsheeyeh', 'sheeyeh-sheeyeh', 'xiexie']) expect(top(query)).toEqual(['谢谢'])
  })

  test('a word shows while its last syllable is still being typed', () => {
    expect(top('bingsh')).toEqual(['冰箱'])
    expect(top('bingx', 3)).toContain('冰箱')
    expect(top('jeeyow zuh')).toEqual(['饺子'])
  })

  test('a typed tone ends the word: "lu:4" is 绿, not 律师', () => {
    expect(top('lu:4')).toEqual(['绿'])
  })
})

describe('search ranking: an English sentence', () => {
  test('gives the dictionary words in it, in order, and offers the translation', () => {
    const response = search.search('where is the charger')
    expect(response.offerTranslation).toBe(true)
    expect(response.results.slice(0, 2).map((r) => r.text)).toEqual(['哪里', '充电器'])
    expect(response.results[0]!.match).toBe('in-sentence')
    const salt = search.search('can you pass the salt')
    expect(salt.offerTranslation).toBe(true)
    expect(salt.results.map((r) => r.text)).toContain('盐')
  })

  test('pinyin with tone marks is not read as a sentence', () => {
    expect(top('bīngxiāng')).toEqual(['冰箱'])
    expect(search.search('bīngxiāng').offerTranslation).toBe(false)
  })
})
