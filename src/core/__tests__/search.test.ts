import { describe, expect, test } from 'bun:test'
import { createMemoryStorage, type FetchLike, type LearningCore } from '../index'
import { RECENT_LIMIT, createSearch, plainLetters, type Search, type SearchLearning } from '../search'
import { createTestCore, nowMs, report } from './helpers'

/**
 * `isSaved` is the one call LearningCore lacks; this mirrors the proposed core
 * method (review cards exist for the word, or the phrase bank's saved flag).
 */
function withSaved(core: LearningCore, storage: ReturnType<typeof createMemoryStorage>): SearchLearning {
  return {
    ...core,
    isSaved: (text) => {
      core.flush()
      return storage.map.has(`s/c/w:l:${text}`) || storage.map.has(`p/s/${text}`)
    },
  }
}

function setup(options: { fetch?: FetchLike; apiKey?: string } = {}) {
  const { core, storage, clock } = createTestCore()
  const searchStorage = createMemoryStorage()
  const search = createSearch({
    learning: withSaved(core, storage),
    storage: searchStorage,
    now: () => clock.now,
    gemini: { apiKey: () => options.apiKey, ...(options.fetch === undefined ? {} : { fetch: options.fetch }), timeoutMs: 200 },
  })
  return { core, storage, clock, search, searchStorage }
}

const top = (search: Search, query: string, n = 3) => search.search(query).results.slice(0, n).map((result) => result.text)

describe('search: English', () => {
  const { search } = setup()

  test('common words come first: "eat" gives 吃', () => {
    expect(top(search, 'eat', 1)).toEqual(['吃'])
    expect(top(search, 'to eat', 1)).toEqual(['吃'])
  })

  test('everyday words find the formal dictionary word', () => {
    expect(top(search, 'fridge', 1)).toEqual(['冰箱'])
    expect(top(search, 'how much', 1)).toEqual(['多少'])
    expect(top(search, 'hello', 1)).toEqual(['你好'])
    expect(top(search, 'thank you', 1)).toEqual(['谢谢'])
    expect(top(search, 'water', 1)).toEqual(['水'])
  })

  test('the first results are not archaic, variant or proper-noun-only entries', () => {
    for (const query of ['eat', 'water', 'sleep', 'rice', 'house', 'tired']) {
      for (const result of search.search(query).results.slice(0, 3)) {
        expect(result.meaning).not.toMatch(/variant|archaic|surname/i)
      }
    }
  })

  test('a word still being typed matches by prefix', () => {
    expect(top(search, 'fridg', 3)).toContain('冰箱')
  })

  test('a sentence the dictionary cannot answer offers translation', () => {
    const response = search.search('can you pass the salt')
    expect(response.offerTranslation).toBeTrue()
    expect(search.search('eat').offerTranslation).toBeFalse()
  })
})

describe('search: Chinese', () => {
  const { search } = setup()

  test('a dictionary word comes first, then longer words that contain it', () => {
    const response = search.search('冰')
    expect(response.mode).toBe('chinese')
    expect(response.results[0]!.text).toBe('冰')
    expect(response.results[0]!.match).toBe('word')
    expect(response.results.map((result) => result.text)).toContain('冰箱')
  })

  test('a whole sentence is one phrase result followed by its words in order', () => {
    const response = search.search('我想吃饺子。')
    expect(response.results[0]!.kind).toBe('phrase')
    expect(response.results[0]!.text).toBe('我想吃饺子。')
    expect(response.results.slice(1).map((result) => result.text)).toEqual(['我', '想', '吃', '饺子'])
    expect(response.offerTranslation).toBeTrue()
  })

  test('each result carries the per-syllable reading aid and a short meaning', () => {
    const [fridge] = search.search('冰箱').results
    expect(fridge!.readings.map((reading) => reading.pinyin)).toEqual(['bīng', 'xiāng'])
    expect(fridge!.readings.map((reading) => reading.tone)).toEqual([1, 1])
    expect(fridge!.readings.every((reading) => /^[a-z]+$/.test(reading.respelling))).toBeTrue()
    expect(fridge!.meaning).toBe('refrigerator')
    expect(fridge!.state).toBe('new')
    expect(fridge!.saved).toBeFalse()
    expect(fridge!.heard).toBeNull()
  })
})

describe('search: pinyin and sound-it-out spelling', () => {
  const { core, search } = setup()

  test('pinyin with or without tones', () => {
    for (const query of ['bingxiang', 'bing xiang', 'bing1 xiang1', 'bīngxiāng', 'BingXiang']) expect(top(search, query, 1)).toEqual(['冰箱'])
    expect(top(search, 'nihao', 1)).toEqual(['你好'])
    expect(top(search, 'xiexie', 1)).toEqual(['谢谢'])
    expect(top(search, 'lv', 3)).toContain('绿')
    expect(top(search, 'lu:4', 1)).toEqual(['绿'])
  })

  test('typed tones re-rank homophones', () => {
    expect(top(search, 'bing4 xiang4', 1)).toEqual(['病象'])
  })

  test('the respelling the app shows, typed back in any case with or without hyphens and spaces', () => {
    for (const word of ['冰箱', '谢谢', '饺子', '你好', '水', '睡觉']) {
      const respelling = core.view(word).map((token) => token.respelling).join(' ')
      const variants = [respelling, respelling.replace(/-/g, ''), respelling.replace(/-/g, ' '), respelling.toUpperCase(), plainLetters(respelling)]
      for (const variant of variants) expect(top(search, variant, 5)).toContain(word)
    }
  })

  test('a syllable still being typed matches by prefix', () => {
    expect(top(search, 'bingxia', 3)).toContain('冰箱')
  })
})

describe('search: knowledge, home, saving', () => {
  test('words heard at home carry where and when they were heard, and rank higher', () => {
    const { core, clock, search } = setup()
    const before = top(search, 'xie', 10)
    const word = before[before.length - 1]!
    for (let i = 0; i < 3; i++) {
      clock.advance(60_000)
      core.finalizeUtterance({ id: `u${i}`, time: clock.now, speaker: i === 2 ? 'S2' : 'S1', language: 'zh', text: `你看${word}了吗` })
    }
    const result = search.search(word).results[0]!
    expect(result.text).toBe(word)
    expect(result.heard).toEqual({ speaker: 'S2', time: clock.now, utteranceId: 'u2', count: 3 })
    expect(result.state).toBe('heard')
    const after = top(search, 'xie', 10)
    expect(after.indexOf(word)).toBeLessThan(before.indexOf(word))
  })

  test('a phrase heard at home finds its latest utterance', () => {
    const { core, clock, search } = setup()
    core.finalizeUtterance({ id: 'p1', time: clock.now, speaker: 'S1', language: 'zh', text: '冰箱里还有饺子吗？' })
    const phrase = search.search('还有饺子吗').results[0]!
    expect(phrase.kind).toBe('phrase')
    expect(phrase.heard?.utteranceId).toBe('p1')
  })

  test('saving a word puts it in the review deck; saving a phrase puts it in the phrase bank', () => {
    const { core, search } = setup()
    search.save('冰箱')
    expect(search.isSaved('冰箱')).toBeTrue()
    expect(core.getState('冰箱')).toBe('practising')
    expect(search.search('冰箱').results[0]!.saved).toBeTrue()
    expect(core.dueCards().map((card) => card.id)).toContain('w:l:冰箱')

    search.save('你吃了吗')
    expect(search.isSaved('你吃了吗')).toBeTrue()
    expect(core.dueCards().map((card) => card.id)).toContain('p:l:你吃了吗')

    search.unsave('冰箱')
    search.unsave('你吃了吗')
    expect(search.isSaved('冰箱')).toBeFalse()
    expect(search.isSaved('你吃了吗')).toBeFalse()
  })
})

describe('recent searches', () => {
  test('newest first, no duplicates, capped, durable, deletable', () => {
    const { core, storage, clock, search, searchStorage } = setup()
    search.remember('fridge')
    clock.advance(1000)
    search.remember('冰箱')
    clock.advance(1000)
    search.remember('Fridge ')
    expect(search.recent().map((item) => item.query)).toEqual(['Fridge', '冰箱'])
    for (let i = 0; i < 30; i++) search.remember(`q${i}`)
    expect(search.recent()).toHaveLength(RECENT_LIMIT)

    const again = createSearch({ learning: withSaved(core, storage), storage: searchStorage })
    expect(again.recent()[0]!.query).toBe('q29')
    again.forget('q29')
    expect(again.recent()[0]!.query).toBe('q28')
    again.clearRecent()
    expect(again.recent()).toEqual([])
    expect(searchStorage.map.size).toBe(0)
  })
})

describe('translate', () => {
  const reply = (payload: unknown): FetchLike => async () => ({
    ok: true,
    status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }),
  })

  test('with no key it needs a connection and dictionary search keeps working', async () => {
    const { search } = setup()
    expect(await search.translate('can you pass the salt')).toEqual({ status: 'needs-connection', reason: 'no-key' })
    expect(top(search, 'salt', 1)).toEqual(['盐'])
  })

  test('a network failure or bad reply also needs a connection', async () => {
    const failing: FetchLike = async () => {
      throw new Error('offline')
    }
    expect(await setup({ apiKey: 'k', fetch: failing }).search.translate('hello there')).toEqual({ status: 'needs-connection', reason: 'offline' })
    expect(await setup({ apiKey: 'k', fetch: reply({ nope: 1 }) }).search.translate('hello there')).toEqual({ status: 'needs-connection', reason: 'offline' })
  })

  test('English becomes spoken Mandarin with the phrase bank fields, split and annotated', async () => {
    const calls: string[] = []
    const fetch: FetchLike = async (url, init) => {
      calls.push(init.body)
      return reply({ chinese: '能把盐递给我吗？', literal: 'can take salt pass to me?', meaning: 'Can you pass me the salt?', usage: 'At the table.' })(url, init)
    }
    const { search } = setup({ apiKey: 'k', fetch })
    const result = await search.translate('can you pass the salt')
    if (result.status !== 'ok') throw new Error('expected a translation')
    expect(result.phrase.direction).toBe('en-zh')
    expect(result.phrase.chinese).toBe('能把盐递给我吗？')
    expect(result.phrase.literal).toBe('can take salt pass to me?')
    expect(result.phrase.meaning).toBe('Can you pass me the salt?')
    expect(result.phrase.usage).toBe('At the table.')
    expect(result.phrase.words.map((word) => word.text)).toContain('盐')
    expect(result.phrase.readings.length).toBe(7)
    // The same text again is answered from memory.
    await search.translate('can you pass the salt')
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain('can you pass the salt')
  })

  test('Chinese keeps the typed text and gets English meanings', async () => {
    const { search } = setup({ apiKey: 'k', fetch: reply({ chinese: '别的', literal: 'you eat (done) ?', meaning: 'Have you eaten?', usage: 'A greeting.' }) })
    const result = await search.translate('你吃了吗')
    if (result.status !== 'ok') throw new Error('expected a translation')
    expect(result.phrase.direction).toBe('zh-en')
    expect(result.phrase.chinese).toBe('你吃了吗')
    expect(result.phrase.meaning).toBe('Have you eaten?')
  })
})

describe('search speed', () => {
  test('index build and per-keystroke query time', () => {
    const { search } = setup()
    let start = nowMs()
    search.search('a')
    const build = nowMs() - start
    const stats = search.stats()
    const queries = ['eat', 'fridge', 'how much', '冰箱', '我想吃饺子', 'bing1 xiang1', 'sheeyehsheeyeh', 'e', 'shi', 'water', 'fan', 'can you pass the salt']
    for (const query of queries) search.search(query)
    const times: number[] = []
    for (let round = 0; round < 20; round++) {
      for (const query of queries) {
        for (let end = 1; end <= query.length; end++) {
          start = nowMs()
          search.search(query.slice(0, end))
          times.push(nowMs() - start)
        }
      }
    }
    times.sort((a, b) => a - b)
    const median = times[Math.floor(times.length / 2)]!
    const p99 = times[Math.floor(times.length * 0.99)]!
    report(
      `search: first Latin query ${build.toFixed(0)} ms (sound index ${stats.soundBuildMs?.toFixed(0)} ms, meaning index ${stats.meaningBuildMs?.toFixed(0)} ms, ${(stats.typedArrayBytes / 1048576).toFixed(1)} MB typed arrays, ${stats.meaningTokens} English tokens, ${stats.soundReadings} readings); per keystroke median ${median.toFixed(2)} ms, p99 ${p99.toFixed(2)} ms, max ${times[times.length - 1]!.toFixed(2)} ms over ${times.length} keystrokes`,
    )
    expect(p99).toBeLessThan(5)
  })

  test('warmUp builds the indexes in slices', async () => {
    const { search } = setup()
    let slices = 0
    await search.warmUp(async () => {
      slices++
    }, 4)
    expect(search.stats().soundBuildMs).not.toBeNull()
    expect(search.stats().meaningBuildMs).not.toBeNull()
    expect(slices).toBeGreaterThan(1)
  })
})
