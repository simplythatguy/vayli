// Drives a scripted run of the demo engine through the live pipeline (engine events → learning core →
// kit transcript lines) and checks the three hot-path promises the Live screen relies on.
import { describe, expect, test } from 'bun:test'
import { createLearningCore, createMemoryStorage, loadDictionary, type LearningCore, type Utterance } from '../../core'
import { DemoLiveEngine } from '../../live/demoEngine'
import { DEFAULT_LIVE_CONFIG, type LiveEvent, type TranscriptEvent } from '../../live/types'
import type { TranscriptLineData } from '../../ui'
import { LiveFeed, splitEnglish, type FeedChange } from '../liveFeed'

declare function setTimeout(callback: () => void, ms: number): unknown

function createCore(): LearningCore {
  return createLearningCore({ dictionary: loadDictionary(), storage: createMemoryStorage(), writeScheduler: { schedule: () => {} } })
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

interface Run {
  readonly core: LearningCore
  readonly feed: LiveFeed
  readonly logged: Utterance[]
  readonly events: TranscriptEvent[]
  /** For every transcript event: the lines before and after it. */
  readonly steps: { event: TranscriptEvent; before: readonly TranscriptLineData[]; after: readonly TranscriptLineData[] }[]
  readonly changes: FeedChange[]
}

/** Runs the whole demo script once at 1/100 speed and feeds every event to a LiveFeed. */
async function runDemo(): Promise<Run> {
  const core = createCore()
  const logged: Utterance[] = []
  const feed = new LiveFeed({ core, speakerName: () => 'Lin', onLogged: (utterance) => logged.push(utterance) })
  const engine = new DemoLiveEngine({ timeScale: 0.01, loop: false })
  const events: TranscriptEvent[] = []
  const steps: Run['steps'] = []
  const changes: FeedChange[] = []
  feed.subscribe((batch) => changes.push(...batch))
  engine.subscribe((event: LiveEvent) => {
    if (event.type !== 'transcript') {
      feed.handle(event)
      return
    }
    events.push(event.event)
    const before = feed.getLines()
    feed.handle(event)
    steps.push({ event: event.event, before, after: feed.getLines() })
  })
  await engine.start({ ...DEFAULT_LIVE_CONFIG, apiKey: '' })
  // 5 utterances; the last translation settles about 40 s of script time after the start.
  for (let i = 0; i < 200 && events.filter((event) => event.isFinal).length < 10; i++) await wait(10)
  await engine.stop()
  return { core, feed, logged, events, steps, changes }
}

describe('live feed over the demo engine', () => {
  test('(a) each final utterance is logged exactly once, also when finals repeat', async () => {
    const run = await runDemo()
    const ids = [...new Set(run.events.map((event) => event.utteranceId))]
    expect(ids).toHaveLength(5)
    expect(run.logged.map((utterance) => utterance.id)).toEqual(ids)

    // The engine repeating a final (a reconnect resend) must not log or count again.
    for (const event of run.events.filter((item) => item.isFinal)) run.feed.handle({ type: 'transcript', event })
    expect(run.logged).toHaveLength(5)
    for (const id of ids) expect(run.core.log.get(id)?.id).toBe(id)

    // Roommate lines are logged as Chinese with their English; the owner's as English with their Chinese.
    const first = run.core.log.get(ids[0]!)!
    expect(first.language).toBe('zh')
    expect(first.text).toBe('你好，今天晚上我们一起做饭吧，你想吃什么？')
    expect(first.translation).toBe("Hello, tonight let's cook together, what do you want to eat?")
    const second = run.core.log.get(ids[1]!)!
    expect(second.language).toBe('en')
    expect(second.speaker).toBe('owner')
    expect(second.translation).toBe('当然，我今晚可以做饭。来点蔬菜面怎么样？')
  })

  test('(c) a caption update never changes the data identity of any other line', async () => {
    const run = await runDemo()
    let checked = 0
    for (const { event, before, after } of run.steps) {
      for (const line of before) {
        if (line.id === event.utteranceId) continue
        const now = after.find((item) => item.id === line.id)
        expect(now).toBe(line)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(50)
  })

  test('(c) inside the line being spoken, words that did not change keep their identity', async () => {
    const run = await runDemo()
    let kept = 0
    for (const { event, before, after } of run.steps) {
      const old = before.find((line) => line.id === event.utteranceId)
      const next = after.find((line) => line.id === event.utteranceId)
      if (old === undefined || next === undefined) continue
      for (const word of next.words) {
        const previous = old.words.find((item) => item.id === word.id)
        if (previous === undefined) continue
        const same =
          previous.text === word.text &&
          previous.state === word.state &&
          previous.isPartial === word.isPartial &&
          previous.trailing === word.trailing &&
          previous.aid === word.aid
        if (same) {
          expect(word).toBe(previous)
          kept++
        }
      }
    }
    expect(kept).toBeGreaterThan(10)
  })

  test('(b) a word state change reaches only the line that shows the word', async () => {
    const run = await runDemo()
    const lines = run.feed.getLines()
    const target = '超市' // only in the third utterance
    const holders = lines.filter((line) => line.words.some((word) => word.text === target))
    expect(holders).toHaveLength(1)
    const holder = holders[0]!
    const before = run.feed.getLines()
    run.changes.length = 0

    run.core.markKnown(target)

    expect(run.changes).toHaveLength(1)
    expect(run.changes[0]!.kind).toBe('update')
    const after = run.feed.getLines()
    for (const line of before) {
      const now = after.find((item) => item.id === line.id)
      if (line.id === holder.id) {
        expect(now).not.toBe(line)
        const word = now!.words.find((item) => item.text === target)!
        expect(word.state).toBe('known')
        // The line's other words keep their objects.
        for (const other of now!.words) if (other.text !== target) expect(line.words).toContain(other)
      } else {
        expect(now).toBe(line)
      }
    }
  })

  test('turns: roommate Chinese with English under it; owner English with the Chinese the roommate heard', async () => {
    const run = await runDemo()
    const [roommate, owner] = run.feed.getLines()
    expect(roommate!.source).toBe('roommate')
    expect(roommate!.speaker).toMatch(/^Lin · /) // the time at a conversation's start (10.2)
    expect(roommate!.words.map((word) => word.text + (word.trailing ?? '')).join('')).toBe('你好，今天晚上我们一起做饭吧，你想吃什么？')
    expect(roommate!.words.every((word) => !word.isPartial)).toBeTrue()
    expect(owner!.source).toBe('owner')
    expect(owner!.speaker).toBeUndefined() // "You" is never shown (calm transcript)
    expect(owner!.english).toBe('Sure, I can cook tonight. How about noodles with some vegetables?')
    expect(owner!.words.map((word) => word.text + (word.trailing ?? '')).join('')).toBe('当然，我今晚可以做饭。来点蔬菜面怎么样？')
  })

  test('partial captions: the tail is partial, earlier words are not, and the English tail is quieter', () => {
    const core = createCore()
    const feed = new LiveFeed({ core, speakerName: () => 'Lin' })
    const event = (text: string, role: 'source' | 'translation', isFinal = false): LiveEvent => ({
      type: 'transcript',
      event: { utteranceId: 'u1', role, session: role === 'source' ? 'en' : 'en', language: role === 'source' ? 'zh-Hans' : 'en', text, isFinal, timestampMs: 2000, speechStartMs: 1000 },
    })
    feed.handle(event('我们今天晚上一起去超市', 'source'))
    feed.handle(event('Tonight we will go to the supermarket together', 'translation'))
    const line = feed.getLines()[0]!
    const partial = line.words.filter((word) => word.isPartial).map((word) => word.text)
    expect(partial).toEqual(['去', '超市'])
    expect(line.english).toBe('Tonight we will go to ')
    expect(line.englishPartial).toBe('the supermarket together')
    expect(line.speaker).toMatch(/^Lin · /)
    feed.handle(event('我们今天晚上一起去超市。', 'source', true))
    expect(feed.getLines()[0]!.words.some((word) => word.isPartial)).toBeFalse()
  })

  test("a source event with no language is placed by what was said, not by the session it came from (real-key replay)", () => {
    const feed = new LiveFeed({ core: createCore(), speakerName: () => 'Lin' })
    const source = (id: string, text: string, session: 'en' | 'zh-Hans'): LiveEvent => ({
      type: 'transcript',
      event: { utteranceId: id, role: 'source', session, language: '', text, isFinal: true, timestampMs: 2000, speechStartMs: 1000 },
    })
    feed.handle(source('u1', '嘿，你买完菜了吗？', 'en'))
    feed.handle(source('u2', 'Yes, I did.', 'zh-Hans'))
    expect(feed.getLines().map((line) => line.source)).toEqual(['roommate', 'owner'])
  })

  test('splitEnglish keeps the last three words as the revising tail', () => {
    expect(splitEnglish('one two three four five', false)).toEqual({ english: 'one two ', englishPartial: 'three four five' })
    expect(splitEnglish('one two', false)).toEqual({ english: '', englishPartial: 'one two' })
    expect(splitEnglish('one two three four', true)).toEqual({ english: 'one two three four', englishPartial: undefined })
  })
})

describe('acknowledgements (calm transcript 11.11)', () => {
  const send = (feed: LiveFeed, role: 'source' | 'translation', text: string, isFinal: boolean) =>
    feed.handle({
      type: 'transcript',
      event: { utteranceId: 'u1', role, session: role === 'source' ? 'zh-Hans' : 'en', language: role === 'source' ? 'zh-Hans' : 'en', text, isFinal, timestampMs: 1000, speechStartMs: 0 },
    })

  test("an ack sits after its chunk, joins the same gap's others once each, and never opens a turn", () => {
    const feed = new LiveFeed({ core: createCore(), speakerName: () => 'Lin' })
    send(feed, 'source', '我给房东打了三次电话，他一直没接。后来王先生发微信说明天上午十点找人来修。', true)
    send(feed, 'translation', 'I called the landlord three times, and he never picked up. Then Mr. Wang texted that someone will come at ten tomorrow.', true)
    const before = feed.getLines()
    feed.addAck('u1', 0, { id: 'a1', text: 'oh no', language: 'en' })
    feed.addAck('u1', 0, { id: 'a2', text: 'seriously?', language: 'en' })
    feed.addAck('u1', 0, { id: 'a3', text: 'oh no', language: 'en' })
    const after = feed.getLines()
    expect(after).toHaveLength(before.length)
    const chunks = after[0]!.chunks!
    expect(chunks[0]!.acks?.map((a) => a.text)).toEqual(['oh no', 'seriously?'])
    // Only the chunk it fell in is rebuilt; the others keep their objects.
    for (let i = 1; i < chunks.length; i++) expect(chunks[i]).toBe(before[0]!.chunks![i]!)
  })
})

describe('the core and engine signals the stager uses', () => {
  const ev = (role: 'source' | 'translation', session: 'en' | 'zh-Hans', language: 'en' | 'zh-Hans', text: string, isFinal: boolean, t: number): LiveEvent => ({
    type: 'transcript',
    event: { utteranceId: 'u1', role, session, language, text, isFinal, timestampMs: t, speechStartMs: 0 },
  })

  test("each session's translation is kept apart, the lead's settled words and its voice reach the chunk", () => {
    let t = 1000
    const feed = new LiveFeed({ core: createCore(), speakerName: () => 'Lin', stageNow: () => t + 5000 })
    feed.handle(ev('source', 'zh-Hans', 'zh-Hans', '跟你说，今天下午洗衣机又坏了。', false, t))
    t += 300
    feed.handle(ev('translation', 'en', 'en', 'Listen, the washing machine broke', false, t))
    // ZH's (silent) stream must not overwrite EN's English.
    t += 100
    feed.handle(ev('translation', 'zh-Hans', 'zh-Hans', '', false, t))
    let chunk = feed.getLines()[0]!.chunks![0]!
    expect(chunk.english + (chunk.englishPartial ?? '')).toContain('washing machine')
    // Some words are final for the chunk, never more than are drawn.
    expect(chunk.leadSettled).toBeGreaterThan(0)
    expect(chunk.leadSettled).toBeLessThanOrEqual(5)
    // The voice of the first 15 characters ("Listen, the was…") reaches the ear at 1600 on the engine's clock.
    feed.handle({ type: 'voice', event: { utteranceId: 'u1', language: 'en', textLength: 15, playAtMs: 1600, endMs: 1900, isEstimate: false } })
    chunk = feed.getLines()[0]!.chunks![0]!
    // On the stager's clock (engine + 5000): "Listen," and "the" end inside the first mark.
    expect(chunk.leadVoiceAt?.[0]).toBe(6600)
    expect(chunk.leadVoiceAt?.[1]).toBe(6600)
    // An estimate (a held voice) is not used.
    feed.handle({ type: 'voice', event: { utteranceId: 'u1', language: 'en', textLength: 40, playAtMs: 2600, endMs: 2900, isEstimate: true } })
    expect(feed.getLines()[0]!.chunks![0]!.leadVoiceAt).toEqual(chunk.leadVoiceAt)
  })
})
