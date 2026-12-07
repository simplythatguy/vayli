import { describe, expect, test } from 'bun:test'
import { createLearningCore, createMemoryStorage, loadDictionary } from '../../core'
import type { LiveEvent } from '../../live/types'
import { createCalmStandIn, type CalmCore } from '../calm'
import { chunkTurn, sentences } from '../chunks'
import { LiveFeed } from '../liveFeed'

const dictionary = loadDictionary()
const freshCore = () => createLearningCore({ dictionary, storage: createMemoryStorage(), writeScheduler: { schedule: () => {} } })

function say(feed: LiveFeed, id: string, side: 'owner' | 'roommate', zh: string, en: string, isFinal = true) {
  const send = (role: 'source' | 'translation', text: string, language: string) => {
    const event: LiveEvent = {
      type: 'transcript',
      event: { utteranceId: id, role, session: language === 'en' ? 'en' : 'zh-Hans', language, text, isFinal, timestampMs: 1000, speechStartMs: 0 },
    }
    feed.handle(event)
  }
  send(side === 'roommate' ? 'source' : 'translation', zh, 'zh-Hans')
  send(side === 'roommate' ? 'translation' : 'source', en, 'en')
}

/** Spotlights a fixed word so the feed's rules can be checked apart from the ranking. */
const pick = (text: string): CalmCore => ({
  spotlightFor: (words, already) => words.find((w) => w.text === text && !already.has(w.text)),
  meaningIn: (w) => w.gloss,
  readingStage: () => 'beginner',
})

describe('calm transcript in the live feed', () => {
  test('speaker names: the roommate on their first turn only; "You" never', () => {
    const feed = new LiveFeed({ core: freshCore(), calm: pick('牛奶'), speakerName: () => 'Lin', shouldLog: () => false })
    say(feed, 'u1', 'roommate', '你好。', 'Hello.')
    say(feed, 'u2', 'owner', '你好。', 'Hi.')
    say(feed, 'u3', 'roommate', '牛奶是谁的？', 'Whose milk is it?')
    const [a, b, c] = feed.getLines()
    expect(a!.speaker).toBe('Lin')
    expect(b!.speaker).toBeUndefined()
    expect(c!.speaker).toBeUndefined()
  })

  test('the spotlight is chosen at the first sentence end, once per conversation, and its gloss waits for the pause', () => {
    const feed = new LiveFeed({ core: freshCore(), calm: pick('牛奶'), speakerName: () => 'Lin', shouldLog: () => false })
    say(feed, 'u1', 'roommate', '冰箱里的牛奶', 'The milk in the fridge', false)
    expect(feed.getLines()[0]!.words.some((w) => w.spotlight === true)).toBeFalse() // no sentence end yet
    say(feed, 'u1', 'roommate', '冰箱里的牛奶是谁的？快过期了。', 'Whose milk is in the fridge? It’s about to expire.')
    const line = feed.getLines()[0]!
    const spot = line.words.filter((w) => w.spotlight === true)
    expect(spot.map((w) => w.text)).toEqual(['牛奶'])
    expect(line.gloss?.wordId).toBe(spot[0]!.id)
    expect(line.glossVisible).toBeUndefined()
    feed.revealGloss('u1')
    expect(feed.getLines()[0]!.glossVisible).toBeTrue()
    // The same word is not spotlighted twice in a conversation.
    say(feed, 'u2', 'roommate', '牛奶在冰箱里。', 'The milk is in the fridge.')
    expect(feed.getLines()[1]!.words.some((w) => w.spotlight === true)).toBeFalse()
  })

  test('a practising word is dotted on its first appearance only; owner turns have no spotlight', () => {
    const core = freshCore()
    core.practise('谢谢')
    const feed = new LiveFeed({ core, calm: pick('谢谢'), speakerName: () => 'Lin', shouldLog: () => false })
    say(feed, 'u1', 'owner', '谢谢！', 'Thanks!')
    say(feed, 'u2', 'roommate', '不用谢谢。谢谢你。', 'No need. Thank you.')
    const [owner, roommate] = feed.getLines()
    expect(owner!.words.find((w) => w.text === '谢谢')!.dots).toBeTrue()
    expect(owner!.words.some((w) => w.spotlight === true)).toBeFalse()
    expect(roommate!.words.filter((w) => w.text === '谢谢').every((w) => w.dots !== true)).toBeTrue()
  })

  test('a turn becomes chunks: each sentence with its own English; closed chunks keep their object', () => {
    const feed = new LiveFeed({ core: freshCore(), calm: pick('x'), speakerName: () => 'Lin', shouldLog: () => false })
    say(feed, 'u1', 'roommate', '冰箱里的牛奶是谁的？快过期了。如果', 'Whose milk is in the fridge? It’s about to expire. If', false)
    const before = feed.getLines()[0]!.chunks!
    expect(before.map((c) => c.closed)).toEqual([true, false, false])
    expect(before[0]!.english).toBe('Whose milk is in the fridge?')
    say(feed, 'u1', 'roommate', '冰箱里的牛奶是谁的？快过期了。如果没人要，我明天就扔了。', 'Whose milk is in the fridge? It’s about to expire. If nobody wants it, I’ll throw it out tomorrow.')
    const after = feed.getLines()[0]!.chunks!
    expect(after[0]).toBe(before[0]!) // a closed chunk is never rebuilt
    expect(after.map((c) => c.english)).toEqual(['Whose milk is in the fridge?', 'It’s about to expire.', 'If nobody wants it, I’ll throw it out tomorrow.'])
    expect(after.every((c) => c.closed)).toBeTrue()
    expect(after.map((c) => c.words.map((w) => w.text + (w.trailing ?? '')).join('')).join('')).toBe('冰箱里的牛奶是谁的？快过期了。如果没人要，我明天就扔了。')
  })
})

describe('chunk stand-in', () => {
  test('sentences: complete once more text follows or the text is final; the unstable tail is not split', () => {
    expect(sentences('好。你呢？', '。？', false).map((s) => [s.text, s.complete])).toEqual([['好。', true], ['你呢？', false]])
    expect(sentences('好。你呢', '。？', false, 1).length).toBe(1) // the end mark sits in the revising tail
    expect(sentences('Hi. Yes.', '.', true).map((s) => s.text)).toEqual(['Hi.', 'Yes.'])
  })
  test('more Chinese sentences than English: the later chunk waits with no English', () => {
    const chunks = chunkTurn({ turnId: 't', owner: false, chinese: '好。你呢？', chineseFinal: false, chineseStable: 5, english: 'Fine.', englishFinal: false, words: [] })
    expect(chunks.map((c) => c.english + (c.englishPartial ?? ''))).toEqual(['Fine.', ''])
  })
})

describe('spotlight stand-in rule', () => {
  test('a learnable New or Heard word, short, heard most at home first; never particles or known words', () => {
    const core = freshCore()
    core.markKnown('冰箱')
    for (let i = 0; i < 2; i++) core.finalizeUtterance({ id: `h${i}`, time: 0, speaker: 'S1', language: 'zh', text: '过期了' })
    const calm = createCalmStandIn(core)
    const words = core.view('冰箱里的牛奶快过期了')
    expect(calm.spotlightFor(words, new Set())?.text).toBe('过期')
    expect(calm.spotlightFor(words, new Set(['过期']))?.text).not.toBe('冰箱')
    expect(calm.spotlightFor(core.view('的了吗'), new Set())).toBeUndefined()
  })
})
