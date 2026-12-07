import { describe, expect, test } from 'bun:test'
import { createLearningCore, createMemoryStorage, loadDictionary, UNDERSTANDING_MIN_WORDS, type FetchLike } from '../index'
import { play } from './calm-sim'
import { BILLS, CLEANING, DINNER, EVENING } from './fixtures/household-conversations'
import { createClock, createTestCore, manualScheduler, nowMs, report } from './helpers'

const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE

describe('practising words: dots on the first appearance in a conversation', () => {
  test('live lines', () => {
    const { core, clock } = createTestCore()
    core.practise('冰箱')
    const first = core.createLiveLine('a')
    first.update('冰箱里有冰箱贴。冰箱')
    const dotted = first.getSnapshot().words.filter((word) => word.dots)
    expect(dotted.map((word) => [word.text, word.start])).toEqual([['冰箱', 0]])
    core.finalizeUtterance({ id: 'a', time: clock.now, speaker: 'S1', language: 'zh', text: '冰箱里有冰箱贴。冰箱', line: first })
    // Its own line keeps the dots after it is logged.
    expect(first.getSnapshot().words.find((word) => word.start === 0)?.dots).toBe(true)
    clock.advance(MINUTE)
    const second = core.createLiveLine('b')
    second.update('冰箱坏了。')
    expect(second.getSnapshot().words.find((word) => word.text === '冰箱')?.dots).toBe(false)
    // After 10 minutes of silence a new conversation starts.
    clock.advance(11 * MINUTE)
    const third = core.createLiveLine('c')
    third.update('冰箱坏了。')
    expect(third.getSnapshot().words.find((word) => word.text === '冰箱')?.dots).toBe(true)
  })

  test('History draws the same marks, and the conversation is rebuilt after a restart', () => {
    const storage = createMemoryStorage()
    const clock = createClock()
    const a = createTestCore({ storage, clock })
    a.core.practise('牛奶')
    a.core.finalizeUtterance({ id: 'x', time: clock.now, speaker: 'S1', language: 'zh', text: '牛奶过期了。', translation: 'The milk expired.' })
    a.core.finalizeUtterance({ id: 'y', time: clock.now + MINUTE, speaker: 'S1', language: 'zh', text: '我去买牛奶。', translation: "I'll go buy milk." })
    a.core.flush()
    clock.advance(2 * MINUTE)
    const b = createTestCore({ storage, clock })
    const views = b.core.viewConversation(b.core.log.byDay(clock.now))
    expect(views.map((view) => view.words.filter((word) => word.dots).map((word) => word.text))).toEqual([['牛奶'], []])
    expect(views[0]!.words.filter((word) => word.spotlight).length).toBeLessThanOrEqual(1)
    expect(views[0]!.chunks[0]!.english).toBe('The milk expired.')
    const live = b.core.createLiveLine('z')
    live.update('牛奶在哪里？')
    expect(live.getSnapshot().words.find((word) => word.text === '牛奶')?.dots).toBe(false)
  })
})

describe('the logged line carries its chunks, spotlight chunk and English', () => {
  test('a streamed roommate turn', () => {
    const { core, clock } = createTestCore()
    const line = core.createLiveLine('t')
    const zh = '星期六早上我要打扫厨房和客厅，因为地板真的有点脏了。你能不能打扫一下卫生间？'
    const en = 'On Saturday morning I want to clean the kitchen and living room because the floor is really a bit dirty. Could you clean the bathroom?'
    for (let end = 3; end < zh.length; end += 3) line.update(zh.slice(0, end))
    line.updateEnglish(en.slice(0, 60))
    const utterance = core.finalizeUtterance({ id: 't', time: clock.now, speaker: 'S1', language: 'zh', text: zh, line })!
    expect(utterance.chunks?.map((chunk) => zh.slice(chunk.start, chunk.end))).toEqual(['星期六早上我要打扫厨房和客厅，', '因为地板真的有点脏了。', '你能不能打扫一下卫生间？'])
    line.updateEnglish(en, { final: true })
    expect(core.log.get('t')!.chunks!.map((chunk) => chunk.english)).toEqual([
      'On Saturday morning I want to clean the kitchen and living room',
      'because the floor is really a bit dirty.',
      'Could you clean the bathroom?',
    ])
    const spotlight = core.log.get('t')!.spotlight!
    expect(spotlight.chunk).toBe(utterance.chunks!.findIndex((chunk) => spotlight.start >= chunk.start && spotlight.start < chunk.end))
    expect(line.getSnapshot().words.find((word) => word.spotlight)?.chunk).toBe(spotlight.chunk)
    expect(core.turnGloss('t')?.chunk).toBe(spotlight.chunk)
  })
})

describe('gloss', () => {
  test('the meaning in this sentence, fixed once shown', () => {
    const { core, clock } = createTestCore()
    core.finalizeUtterance({ id: 'g', time: clock.now, speaker: 'S1', language: 'zh', text: '你要早点睡。', translation: 'You should go to bed early.' })
    const gloss = core.turnGloss('g')!
    expect(gloss.word).toBe(core.log.get('g')!.spotlight!.word)
    expect(gloss.readings.length).toBe(gloss.word.length)
    expect(core.log.get('g')!.spotlight!.meaning).toBe(gloss.meaning)
    core.log.update('g', { translation: 'Something else entirely.' })
    expect(core.turnGloss('g')!.meaning).toBe(gloss.meaning)
  })
})

describe('everything one step away', () => {
  test('state, sound per syllable, meaning here, saved, where heard', () => {
    const { core, clock } = createTestCore()
    core.finalizeUtterance({ id: 'h1', time: clock.now, speaker: 'S2', language: 'zh', text: '我要喝水。', translation: 'I want to drink water.' })
    clock.advance(MINUTE)
    core.finalizeUtterance({ id: 'h2', time: clock.now, speaker: 'S1', language: 'zh', text: '明天要下雨了。', translation: "It's going to rain tomorrow." })
    core.practise('下雨')
    const want = core.wordInLine({ id: 'h2', text: '明天要下雨了。' }, 2)!
    expect([want.word, want.meaning, want.state]).toEqual(['要', 'will; going to', 'new'])
    expect(want.heard).toEqual({ count: 2, last: { utteranceId: 'h1', time: clock.now - MINUTE, speaker: 'S2' } })
    const rain = core.wordInLine({ id: 'h2', text: '明天要下雨了。' }, 4)!
    expect([rain.word, rain.saved, rain.state, rain.readings.map((r) => r.respelling)]).toEqual(['下雨', true, 'practising', ['sheeyah', 'yoo']])
    const particle = core.wordInLine({ text: '明天要下雨了。', translation: "It's going to rain tomorrow." }, 5)!
    expect([particle.word, particle.state, particle.meaning]).toEqual(['了', null, '(about to happen)']) // 要…了: going to
  })

  test('cheap enough to call on every finger move', () => {
    const { core, clock } = createTestCore()
    play(core, clock, DINNER, 'd')
    const text = '对了，冰箱里的牛奶好像过期了，你别喝了。'
    const ref = { id: 'd-14', text }
    core.wordInLine(ref, 0)
    const samples: number[] = []
    for (let round = 0; round < 50; round++) {
      for (let at = 0; at < text.length; at++) {
        const start = nowMs()
        core.wordInLine(ref, at)
        samples.push(nowMs() - start)
      }
    }
    samples.sort((a, b) => a - b)
    const median = samples[samples.length >> 1]!
    const p99 = samples[Math.floor(samples.length * 0.99)]!
    report(`wordInLine while sliding along a 20-character line: median ${(median * 1000).toFixed(1)} µs, p99 ${(p99 * 1000).toFixed(1)} µs`)
    expect(median).toBeLessThan(0.1)
  })
})

describe('how much the owner understands', () => {
  test('share over two weeks of roommate speech, stage with hysteresis, fixed during a conversation', () => {
    const { core, clock } = createTestCore()
    let words = 0
    let day = 0
    while (words < UNDERSTANDING_MIN_WORDS) {
      for (const turns of [CLEANING, BILLS, EVENING, DINNER]) play(core, clock, turns, `u${day++}`)
      clock.advance(DAY)
      words = core.understanding().words
    }
    const before = core.understanding()
    expect(before.stage).toBe('beginner')
    expect(before.share).toBeLessThan(0.2)
    // A conversation starts; the screen reads the stage once.
    core.finalizeUtterance({ id: 'mid', time: clock.now, speaker: 'S1', language: 'zh', text: '你好。' })
    expect(core.understanding().stage).toBe('beginner')
    // The owner learns most of what is said during it: the share moves, the stage holds.
    core.seedFromHsk({ levels: [1, 2, 3, 4, 5, 6] })
    for (const u of core.log.byDay(clock.now - DAY)) for (const { word } of u.words) if (core.getState(word) !== 'known') core.markKnown(word)
    const during = core.understanding()
    expect(during.share).toBeGreaterThan(0.8)
    expect(during.stage).toBe('beginner')
    // Once that conversation is over, the next reads Chinese first.
    clock.advance(30 * MINUTE)
    expect(core.understanding().stage).toBe('reading')
    let start = nowMs()
    core.understanding()
    const cached = nowMs() - start
    core.markKnown('饭') // any state change drops the cache
    start = nowMs()
    const fresh = core.understanding()
    const uncached = nowMs() - start
    report(`understanding(): ${fresh.words} running words in the window, share ${before.share.toFixed(2)} → ${during.share.toFixed(2)}; full recount ${(uncached * 1000).toFixed(0)} µs, cached ${(cached * 1000).toFixed(1)} µs`)
  })
})

describe('Gemini refinement in the background', () => {
  test('stores meanings and chunk English with the line; never rejects', async () => {
    const storage = createMemoryStorage()
    let requests = 0
    const fetch: FetchLike = async (_url, init) => {
      requests++
      const body = JSON.parse(init.body) as { contents: { parts: { text: string }[] }[] }
      expect(body.contents[0]!.parts[0]!.text).toContain('chunkEnglish')
      // Lines are named by their place in the batch; the stored id is not sent.
      expect(body.contents[0]!.parts[0]!.text).toContain('id: L1')
      expect(body.contents[0]!.parts[0]!.text).not.toContain('r1')
      const reply = {
        lines: [
          {
            id: 'L1',
            meanings: [{ start: 6, meaning: 'to want' }],
            chunkEnglish: ['On Saturday morning I want to clean the kitchen and living room', 'because the floor is really a bit dirty.'],
          },
        ],
      }
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }) }
    }
    const core = createLearningCore({ dictionary: loadDictionary(), storage, writeScheduler: manualScheduler, gemini: { apiKey: () => 'k', fetch }, now: () => Date.UTC(2026, 11, 7, 9) })
    const zh = '星期六早上我要打扫厨房和客厅，因为地板真的有点脏了。'
    core.finalizeUtterance({ id: 'r1', time: Date.UTC(2026, 11, 7, 9), speaker: 'S1', language: 'zh', text: zh, translation: 'On Saturday morning I want to clean the kitchen and living room because the floor is really a bit dirty.' })
    expect(await core.refineLines()).toBe(1)
    expect(requests).toBe(1)
    expect(core.log.get('r1')!.meanings).toEqual({ '6': 'to want' })
    const refined = core.wordInLine({ id: 'r1', text: zh }, 6)!
    expect([refined.word, refined.meaning, refined.meaningSource]).toEqual(['要', 'to want', 'gemini'])
    expect(core.log.get('r1')!.chunks!.map((chunk) => chunk.english)[1]).toBe('because the floor is really a bit dirty.')
    // Nothing pending any more; no key means nothing is sent.
    expect(await core.refineLines()).toBe(0)
    const offline = createLearningCore({ dictionary: loadDictionary(), storage: createMemoryStorage() })
    offline.finalizeUtterance({ id: 'q', time: 1, speaker: 'S1', language: 'zh', text: '好的。', translation: 'OK.' })
    expect(await offline.refineLines()).toBe(0)
  })

  test('lines whose request failed are refined on the next call', async () => {
    let up = false
    let sent = 0
    const fetch: FetchLike = async () => {
      sent++
      if (!up) return { ok: false, status: 400, json: async () => ({ error: { code: 400, message: 'bad' } }) }
      const reply = { lines: [{ id: 'L1', meanings: [{ start: 0, meaning: 'OK' }], chunkEnglish: ['OK.'] }] }
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }) }
    }
    const core = createLearningCore({ dictionary: loadDictionary(), storage: createMemoryStorage(), writeScheduler: manualScheduler, gemini: { apiKey: () => 'k', fetch }, now: () => Date.UTC(2026, 11, 7, 9) })
    core.finalizeUtterance({ id: 'f1', time: Date.UTC(2026, 11, 7, 9), speaker: 'S1', language: 'zh', text: '好的。', translation: 'OK.' })
    expect(await core.refineLines()).toBe(0)
    up = true
    expect(await core.refineLines()).toBe(1)
    expect(core.log.get('f1')!.meanings).toEqual({ '0': 'OK' })
    expect(await core.refineLines()).toBe(0)
    expect(sent).toBe(2)
  })
})
