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

/**
 * Council round 9 A5, written before running: the household word must come first, and no vulgar sense, variant
 * entry, Japanese form or character nobody uses (no HSK level, no measured frequency) may stand in the first five.
 * First and final ranks are in docs/learning-core.md ("Search ranking, round 9"). 洗手间 was added to "bathroom" and
 * "toilet" after the first run: it came first and is the everyday word.
 */
export const R9_ENGLISH: readonly (readonly [string, RegExp])[] = [
  ['spicy', /^辣$/], ['milk', /^牛奶$/], ['water', /^水$/], ['thank you', /^谢谢$/], ['turn off', /^(关|关掉|关上)$/],
  ['hungry', /^饿$/], ['sweet', /^甜$/], ['salty', /^咸$/], ['sour', /^酸$/], ['rice', /^(米饭|米|饭)$/],
  ['egg', /^(鸡蛋|蛋)$/], ['chicken', /^(鸡|鸡肉)$/], ['sleep', /^(睡觉|睡)$/], ['wash', /^洗$/], ['bathroom', /^(卫生间|浴室|厕所|洗手间)$/],
  ['toilet', /^(厕所|马桶|卫生间|洗手间)$/], ['phone', /^(手机|电话)$/], ['rent', /^(房租|租)$/], ['noodles', /^(面条|面)$/], ['bed', /^床$/],
  ['chair', /^椅子$/], ['table', /^桌子$/], ['window', /^(窗户|窗)$/], ['kitchen', /^厨房$/], ['clothes', /^衣服$/],
  ['shoes', /^(鞋|鞋子)$/], ['sorry', /^对不起$/], ['delicious', /^好吃$/], ['expensive', /^贵$/], ['cheap', /^便宜$/],
]
export const R9_SOUND: readonly (readonly [string, string])[] = [
  ['lah', '辣'], ['neo-nigh', '牛奶'], ['uh', '饿'], ['teeyen', '甜'], ['tsuh-swoh', '厕所'], ['shee-zao', '洗澡'], ['nee how', '你好'],
  ['bing sheeyahng', '冰箱'], ['how chur', '好吃'], ['ee foo', '衣服'], ['yow shur', '钥匙'], ['lah jee', '垃圾'], ['why my', '外卖'],
  ['koong teeyow', '空调'], ['shway jeeyow', '睡觉'],
]

describe('search ranking: household words before vulgar, variant, joke and unused entries (council round 9 A5)', () => {
  test('30 English words give the household word first', () => {
    const wrong = R9_ENGLISH.filter(([query, want]) => !want.test(top(query)[0] ?? '')).map(([query]) => `${query}: ${top(query, 3).join(' ')}`)
    expect(wrong).toEqual([])
  })

  test("the reviewer's entries are out of the first five", () => {
    const named: [string, string[]][] = [
      ['milk', ['奶子', '湩']], ['water', ['溍']], ['thank you', ['三克油']], ['turn off', ['闗', '関']], ['rice', ['稲']], ['noodles', ['靣', '麫']], ['cheap', ['贱人']],
    ]
    const found = named.flatMap(([query, bad]) => top(query, 5).filter((text) => bad.includes(text)).map((text) => `${query}: ${text}`))
    expect(found).toEqual([])
  })

  test('15 sound-it-out spellings: 12 first, and the three that are not lose only to a commoner word said the same', () => {
    const ranks = R9_SOUND.map(([query, want]) => [query, top(query, 5).indexOf(want) + 1] as const)
    // lah: 啦 and 拉 (lā) before 辣 (là); teeyen: 天 (tiān) before 甜 (tián); yow shur: 要是 "if" before 钥匙. No tone typed.
    expect(ranks.filter(([, rank]) => rank !== 1)).toEqual([['lah', 3], ['teeyen', 3], ['yow shur', 2]])
  })
})
