import { describe, expect, test } from 'bun:test'
import { createLearningCore, createMemoryStorage, loadDictionary, phraseCandidates, type FetchLike } from '../index'
import { createClock, createTestCore, manualScheduler, report } from './helpers'
import { R9_CAN_OR_CANNOT } from './fixtures/meanings'

function geminiReturning(payload: unknown, calls: { body: string; url: string; key: string }[] = []): FetchLike {
  return async (url, init) => {
    calls.push({ body: init.body, url, key: init.headers['x-goog-api-key'] ?? '' })
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }) }
  }
}

function coreWithGemini(fetch: FetchLike, apiKey: string | undefined) {
  const clock = createClock()
  return createLearningCore({
    dictionary: loadDictionary(),
    storage: createMemoryStorage(),
    writeScheduler: manualScheduler,
    srs: { enableFuzz: false },
    now: () => clock.now,
    gemini: { apiKey: () => apiKey, fetch, timeoutMs: 200 },
  })
}

describe('phrase bank', () => {
  test('candidates are clauses and long set expressions', () => {
    const { core } = createTestCore()
    expect(phraseCandidates(core.split('你好，你吃饭了吗？不好意思，我先走了。'))).toEqual(['你好', '你吃饭了吗', '不好意思', '我先走了'])
    expect(phraseCandidates(core.split('啊！'))).toEqual([])
  })

  test('ranks phrases by how often they are heard and how many new words they hold', () => {
    const { core, clock } = createTestCore()
    let n = 0
    const say = (text: string) => core.finalizeUtterance({ id: `p${++n}`, time: clock.now, speaker: 'S1', language: 'zh', text })
    for (let i = 0; i < 4; i++) say('你吃饭了吗？')
    for (let i = 0; i < 2; i++) say('垃圾满了')
    for (let i = 0; i < 4; i++) say('我们一起收拾厨房吧')
    for (const word of ['你', '吃饭', '我们', '一起']) core.markKnown(word)
    // score = log2(1 + times heard) × weight(new words): 收拾厨房 4×, 2 new; 垃圾满了 2×, 2 new; 你吃饭了吗 4×, 0 new.
    const top = core.topPhrases(10)
    expect(top.map((entry) => entry.text)).toEqual(['我们一起收拾厨房吧', '垃圾满了', '你吃饭了吗'])
    expect(top.map((entry) => entry.newWords)).toEqual([2, 2, 0])
    expect(top[0]!.count).toBe(4)
    core.savePhrase('我们一起收拾厨房吧')
    expect(core.topPhrases(10).map((entry) => entry.text)).toEqual(['垃圾满了', '你吃饭了吗'])
  })

  test('keeps the literal meaning and the real meaning apart (你好 is "you good", means "hello")', () => {
    const { core } = createTestCore()
    const meaning = core.phraseMeaning('你好')
    expect(meaning.literal).toBe('you good')
    expect(meaning.meaning).toMatch(/^hello/)
    expect(meaning.source).toBe('dictionary')
    // Round 9 fixes (council A4): a word-by-word join is no meaning, and no "literally" either.
    expect(core.phraseMeaning('你吃饭了吗')).toMatchObject({ literal: '', meaning: '' })
  })

  test('a phrase means what the English it was heard with says for it (council round 9 A4)', () => {
    const { core, clock } = createTestCore()
    const say = (id: string, text: string, translation: string) => core.finalizeUtterance({ id, time: clock.now, speaker: 'S1', language: 'zh', text, translation })
    // Never heard with English: one sense for the whole phrase, or nothing.
    expect(core.phraseMeaning('我做多了')).toMatchObject({ literal: '', meaning: '', source: 'dictionary' })
    expect(core.phraseMeaning('一起点外卖吧').meaning).toBe('')
    expect(core.phraseMeaning('走吧').meaning).toMatch(/go|leave/)
    // Heard as a whole line: the line's English.
    say('a', '我做多了。', 'I made too much.')
    expect(core.phraseMeaning('我做多了')).toMatchObject({ meaning: 'I made too much.', source: 'translation' })
    // Heard as one clause of a line: the English under that clause.
    say('b', '菜快过期了，我们一起点外卖吧。', "The vegetables are about to expire, let's order takeout together.")
    expect(core.phraseMeaning('菜快过期了').meaning).toMatch(/expire/)
    expect(core.phraseMeaning('我们一起点外卖吧').meaning).toMatch(/order takeout/)
    // One word inside a clause: the sense the English picks.
    say('c', '不好意思我来晚了。', "Sorry, I'm late.")
    expect(core.phraseMeaning('不好意思').meaning).toBe('sorry')
    // A Gemini meaning still comes first.
    core.savePhrase('我做多了', { literal: 'I made many', meaning: 'I cooked too much' })
    expect(core.phraseMeaning('我做多了').meaning).toBe('I cooked too much')
  })

  test('a word\'s literal line reads as its parts\' own short meanings, once each, and is left out when it adds nothing', () => {
    const { core } = createTestCore()
    const literal = (word: string) => core.phraseMeaning(word).literal
    // Was "eat eat till full": a word already said is not said again.
    expect(literal('吃饱')).toBe('eat till full')
    // Was "thank thank" in effect: a doubled character says its meaning once, and then it adds nothing over "thanks".
    expect(literal('谢谢')).toBe('')
    // Adds nothing over the meaning shown ("to drink tea", "and also; still have", "table").
    expect(literal('喝茶')).toBe('')
    expect(literal('还有')).toBe('')
    expect(literal('桌子')).toBe('')
    // The surprises stay: what the parts say is not what the word means.
    expect(literal('你好')).toBe('you good')
    expect(literal('加油')).toBe('add oil')
    expect(literal('东西')).toBe('east west')
    expect(literal('不客气')).toBe('not polite')
    for (const word of ['吃饱', '饿死', '打碎', '用完', '敲门', '马上', '再见', '饺子', '一点儿', '小心']) {
      const words = literal(word).toLowerCase().split(' ').filter((w) => w.length > 2)
      expect(new Set(words).size).toBe(words.length)
    }
  })

  test('round 9: a verb + 不/得 + its result reads "can\'t" or "can", not character by character (睡不着 was "sleep not touch")', () => {
    const { core } = createTestCore()
    const misses = R9_CAN_OR_CANNOT.filter(([zh, ok]) => !ok.test(core.phraseMeaning(zh).meaning)).map(([zh]) => `${zh} → ${core.phraseMeaning(zh).meaning}`)
    report(`round-9 can or cannot: ${R9_CAN_OR_CANNOT.length - misses.length}/${R9_CAN_OR_CANNOT.length}${misses.length > 0 ? ` (misses: ${misses.join('; ')})` : ''}`)
    // 走 leads with "to go": 走不动 reads "can't go (too heavy; too tired)".
    expect(misses).toEqual(["走不动 → can't go (too heavy; too tired)"])
    expect(core.phraseMeaning('睡不着')).toMatchObject({ meaning: "can't fall asleep", literal: 'sleep not succeed' })
    // The same verb asked twice, how well something is done, and words of their own are not this.
    expect(core.phraseMeaning('来不来').meaning).not.toMatch(/can/)
    expect(core.phraseMeaning('吃得好').meaning).not.toMatch(/^can/)
    expect(core.phraseMeaning('找不到').meaning).toBe("can't find")
    expect(core.phraseMeaning('对不起').meaning).toMatch(/sorry/)
  })

  test('asks Gemini for meanings, usage and replies, and stores them', async () => {
    const calls: { body: string; url: string; key: string }[] = []
    const core = coreWithGemini(
      geminiReturning(
        {
          phrases: [
            {
              phrase: '你吃了吗',
              literal: 'you eat (done) ?',
              meaning: 'Have you eaten? (a greeting)',
              usage: 'Said as a friendly greeting around mealtimes.',
              replies: [
                { zh: '吃了', en: "I've eaten" },
                { zh: '还没呢', en: 'Not yet' },
              ],
            },
          ],
        },
        calls,
      ),
      'test-key',
    )
    const [meaning] = await core.enrichPhrases(['你吃了吗'])
    expect(meaning!.source).toBe('gemini')
    expect(meaning!.meaning).toBe('Have you eaten? (a greeting)')
    expect(meaning!.replies[1]).toEqual({ zh: '还没呢', en: 'Not yet', pinyin: 'hái méi ne', respelling: 'high may nuh', source: 'gemini' })
    expect(calls[0]!.key).toBe('test-key')
    expect(calls[0]!.url).toContain(':generateContent')
    expect(core.phraseMeaning('你吃了吗').source).toBe('gemini')
  })

  test('falls back to dictionary meanings with no key, no network or a bad reply', async () => {
    let called = false
    const noKey = coreWithGemini(async () => {
      called = true
      throw new Error('should not be called')
    }, undefined)
    expect((await noKey.enrichPhrases(['你好']))[0]!.source).toBe('dictionary')
    expect(called).toBe(false)

    const offline = coreWithGemini(async () => {
      throw new Error('network down')
    }, 'k')
    expect((await offline.enrichPhrases(['你好']))[0]!.literal).toBe('you good')

    const httpError = coreWithGemini(async () => ({ ok: false, status: 429, json: async () => ({}) }), 'k')
    expect((await httpError.enrichPhrases(['你好']))[0]!.source).toBe('dictionary')

    const garbage = coreWithGemini(async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] }) }), 'k')
    expect((await garbage.enrichPhrases(['你好']))[0]!.source).toBe('dictionary')

    const hanging = coreWithGemini(() => new Promise(() => {}), 'k')
    expect((await hanging.enrichPhrases(['你好']))[0]!.source).toBe('dictionary')
  })
})

describe('reply suggestions', () => {
  const lines = (text: string) => [{ text, language: 'zh' as const, speaker: 'S1' }]

  test('built-in household replies work offline', () => {
    const { core } = createTestCore()
    const replies = core.suggestRepliesOffline(lines('谢谢你！'))
    expect(replies[0]).toEqual({ zh: '不客气', pinyin: 'búkèqi', respelling: 'boo-kuh-chee', en: "You're welcome", source: 'builtin' })
    expect(core.suggestRepliesOffline(lines('你吃了吗？')).map((reply) => reply.zh)).toEqual(['吃了', '还没', '还没，一起吃吧'])
  })

  test('always offers something, even for an unknown line', () => {
    const { core } = createTestCore()
    const replies = core.suggestRepliesOffline(lines('量子力学真有意思'))
    expect(replies.length).toBeGreaterThanOrEqual(1)
    expect(replies.length).toBeLessThanOrEqual(3)
    expect(core.suggestRepliesOffline([]).length).toBe(3)
  })

  test('uses stored phrase replies first, then Gemini fills the rest', async () => {
    const payloads: unknown[] = [
      { phrases: [{ phrase: '周末有空吗', literal: 'weekend have free-time ?', meaning: 'Are you free this weekend?', usage: '', replies: [{ zh: '有空', en: "I'm free" }] }] },
      { replies: [{ zh: '你想做什么？', en: 'What do you want to do?' }, { zh: '有空', en: 'Free' }, { zh: '周六可以', en: 'Saturday works' }] },
    ]
    let call = 0
    const fetch: FetchLike = async () => {
      const payload = payloads[call++]
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }) }
    }
    const core = coreWithGemini(fetch, 'k')
    await core.enrichPhrases(['周末有空吗'])
    const offline = core.suggestRepliesOffline(lines('你周末有空吗？'))
    expect(offline[0]).toEqual({ zh: '有空', en: "I'm free", pinyin: 'yǒukòng', respelling: 'yo-koong', source: 'bank' })
    const replies = await core.suggestReplies(lines('你周末有空吗？'))
    expect(replies.map((reply) => [reply.zh, reply.source])).toEqual([
      ['有空', 'bank'],
      ['你想做什么？', 'gemini'],
      ['周六可以', 'gemini'],
    ])
  })

  test('without a key, suggestReplies returns the offline replies', async () => {
    const core = coreWithGemini(async () => {
      throw new Error('should not be called')
    }, undefined)
    expect((await core.suggestReplies(lines('对不起'))).map((reply) => reply.zh)).toEqual(['没关系', '没事'])
  })
})
