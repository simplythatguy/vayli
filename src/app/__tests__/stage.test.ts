// Settled reveal (src/app/stage.ts; docs/MOTION.md "How text arrives"): what shows when, on a fake clock.
import { describe, expect, test } from 'bun:test'
import { Cadence, leadWords, SAID_SETTLED, StagedFeed, type StageClock } from '../stage'
import { LiveFeed } from '../liveFeed'
import { RevealTrace } from '../revealTrace'
import { BACK, createFixtureCore, streamDecisions, streamParagraph, streamTurns, type StreamClock } from '../../screens/live/fixtures'
import { createVoices, fixtureVoiceBook } from '../voices'
import { transcript } from '../../theme/tokens'
import type { LineWord, TranscriptChunk, TranscriptLineData } from '../../ui/transcript/types'
import { joinEnglish, splitWords } from '../../ui/transcript/words'

const C = transcript.cadence

function fakeClock(): StageClock & { advance(ms: number): void; t: number } {
  const timers: { at: number; fn: () => void }[] = []
  const clock = {
    t: 1000,
    now: () => clock.t,
    later(fn: () => void, ms: number) {
      const timer = { at: clock.t + ms, fn }
      timers.push(timer)
      return () => {
        const i = timers.indexOf(timer)
        if (i >= 0) timers.splice(i, 1)
      }
    },
    advance(ms: number) {
      const end = clock.t + ms
      for (;;) {
        timers.sort((a, b) => a.at - b.at)
        const next = timers[0]
        if (next === undefined || next.at > end) break
        timers.shift()
        clock.t = next.at
        next.fn()
      }
      clock.t = end
    },
  }
  return clock
}

function source(initial: readonly TranscriptLineData[] = []) {
  let lines = initial
  const listeners = new Set<() => void>()
  return {
    getLines: () => lines,
    subscribe(fn: () => void) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    set(next: readonly TranscriptLineData[]) {
      lines = next
      for (const fn of listeners) fn()
    },
  }
}

const zh = (id: string, text: string, isPartial = false): LineWord => ({ id, text, state: null, isPartial })

/**
 * A roommate's chunk. `settled`: how many lead words the core says are final (default: every word but a last one still
 * arriving in the partial, like the core's settled signal on a plain stream).
 */
function chunk(id: string, words: LineWord[], english: string, partial: string, closed: boolean, settled?: number): TranscriptChunk {
  const count = splitWords(joinEnglish(english, partial)).length
  const leadSettled = settled ?? Math.max(0, count - (partial === '' ? 0 : 1))
  return { id, words, english, ...(partial === '' ? {} : { englishPartial: partial }), closed, spoken: 'zh', leadSettled }
}

function turn(id: string, chunks: TranscriptChunk[], ended = false): TranscriptLineData {
  return { id, source: 'roommate', words: chunks.flatMap((c) => c.words), english: '', startedAt: 0, chunks, ...(ended ? { endedAt: 1 } : {}) }
}

const C1 = [zh('a', '跟'), zh('b', '你'), zh('c', '说'), zh('d', '今天'), zh('e', '下午'), zh('f', '洗衣机'), zh('g', '又'), zh('h', '坏了')]
const C2 = [zh('i', '我'), zh('j', '洗到'), zh('k', '一半')]

describe('lead words', () => {
  test('only the words the core says are final for the chunk can show; all of them once it has closed', () => {
    const open = chunk('c1', C1, '', 'Listen, the washing machine broke again this aftern', false, 3)
    const lead = leadWords(turn('t', [open]), open)
    expect(lead.words.length).toBe(8)
    expect(lead.words.slice(0, lead.stable).join('')).toBe('Listen, the washing ')
    const closed = chunk('c1', C1, 'Listen, the washing machine broke again this afternoon.', '', true)
    expect(leadWords(turn('t', [closed]), closed).stable).toBe(8)
    // Never more than the line has.
    const over = chunk('c1', C1, 'Listen,', '', false, 9)
    expect(leadWords(turn('t', [over]), over).stable).toBe(1)
  })

  test("the owner's Chinese lead counts the Chinese line's words", () => {
    const own: TranscriptChunk = { id: 'o1', words: [zh('a', '我们'), zh('b', '吃'), zh('c', '什么', true)], english: 'What shall we eat?', closed: false, spoken: 'en', leadSettled: 2 }
    const lead = leadWords({ id: 'o', source: 'owner', words: own.words, english: '', startedAt: 0, chunks: [own] }, own)
    expect(lead.words).toEqual(['我们', '吃', '什么'])
    expect(lead.stable).toBe(2)
  })
})

describe('cadence', () => {
  test('a burst is spread evenly, never two at once, never sooner than the queue time', () => {
    const cadence = new Cadence()
    const now = 5000
    const times = [0, 1, 2, 3, 4, 5].map((i) => cadence.next(now, now, 5 - i))
    expect(times[0]).toBe(now + C.queueMs)
    for (let i = 1; i < times.length; i++) {
      const gap = times[i]! - times[i - 1]!
      expect(gap).toBeGreaterThanOrEqual(C.minIntervalMs)
      expect(gap).toBeLessThanOrEqual(C.maxIntervalMs)
    }
  })

  test('a longer queue shortens the gap gently', () => {
    const steady = new Cadence()
    steady.next(0, 0, 0)
    const calm = steady.next(0, 0, 0) - (0 + C.queueMs)
    const busy = new Cadence()
    busy.next(0, 0, 8)
    const rushed = busy.next(0, 0, 8) - (0 + C.queueMs)
    expect(rushed).toBeLessThan(calm)
    expect(rushed).toBeGreaterThanOrEqual(C.minIntervalMs)
  })
})

describe('settled reveal', () => {
  test('a turn is reported presented once, when its first chunk opens (turns already there at start: at once)', () => {
    const clock = fakeClock()
    const src = source([turn('old', [chunk('o1', C2, 'It stopped halfway.', '', true)], true)])
    const presented: string[] = []
    new StagedFeed(src, { clock, stepMs: 280, onPresented: (id) => presented.push(id) })
    expect(presented).toEqual(['old'])
    const old = src.getLines()[0]!
    src.set([old, turn('t', [chunk('c1', C1, '', '', false)])])
    // Said text without a settled translation word: nothing of 't' is on screen, so it is not presented.
    expect(presented).toEqual(['old'])
    src.set([old, turn('t', [chunk('c1', C1, '', 'Listen, the washing machine broke', false)])])
    expect(presented).toEqual(['old', 't'])
    src.set([old, turn('t', [chunk('c1', C1, 'Listen, the washing machine broke again.', '', true)])])
    expect(presented).toEqual(['old', 't'])
  })

  test('lead words first, the said line once the chunk has closed, then the next chunk', () => {
    const clock = fakeClock()
    const src = source()
    const staged = new StagedFeed(src, { clock, stepMs: 280 })
    // What was said arrives first: nothing shows until its translation has a settled word.
    src.set([turn('t', [chunk('c1', C1, '', '', false)])])
    expect(staged.getLines().length).toBe(0)

    src.set([turn('t', [chunk('c1', C1, '', 'Listen, the washing machine broke', false)])])
    let shown = staged.getLines()[0]!.chunks!
    expect(shown.length).toBe(1)
    const lead = shown[0]!.stage!.lead
    expect(lead.length).toBe(4)
    // The first word waits for the column's step; then an even cadence.
    expect(lead[0]).toBeGreaterThanOrEqual(clock.t + 280)
    for (let i = 1; i < lead.length; i++) expect(lead[i]! - lead[i - 1]!).toBeGreaterThanOrEqual(C.minIntervalMs)
    expect(shown[0]!.stage!.said).toBeUndefined()

    // Chunk 2's said text and translation arrive, but chunk 1 has not closed: chunk 2 waits.
    clock.advance(400)
    src.set([turn('t', [chunk('c1', C1, 'Listen, the washing machine broke again this afternoon.', '', false), chunk('c2', C2, '', 'It stopped halfway', false)])])
    shown = staged.getLines()[0]!.chunks!
    expect(shown.length).toBe(1)
    expect(shown[0]!.stage!.lead.length).toBe(8)

    // Chunk 1 closes: its said line after its last word; chunk 2 still waits for it.
    clock.advance(100)
    src.set([turn('t', [chunk('c1', C1, 'Listen, the washing machine broke again this afternoon.', '', true), chunk('c2', C2, '', 'It stopped halfway', false)])])
    shown = staged.getLines()[0]!.chunks!
    const c1 = shown[0]!.stage!
    expect(c1.said!.at).toBeGreaterThan(c1.lead[c1.lead.length - 1]!)
    expect(shown.length).toBe(1)

    // Once the said line has resolved, chunk 2 opens below, and its first word comes after the step.
    clock.advance(c1.said!.at - clock.t + C.saidMs)
    shown = staged.getLines()[0]!.chunks!
    expect(shown.length).toBe(2)
    const c2 = shown[1]!.stage!
    expect(c2.lead[0]).toBeGreaterThanOrEqual(c1.said!.at + C.saidMs * SAID_SETTLED + 280)
    expect(c2.said).toBeUndefined()
  })

  test('released words are never taken back, and a chunk object is reused while nothing changed', () => {
    const clock = fakeClock()
    const src = source()
    const staged = new StagedFeed(src, { clock, stepMs: 280 })
    src.set([turn('t', [chunk('c1', C1, '', 'Listen, the washing machine broke', false)])])
    const first = staged.getLines()[0]!.chunks![0]!
    src.set([turn('t', [chunk('c1', C1, '', 'Listen, the washing machine broke', false)])])
    expect(staged.getLines()[0]!.chunks![0]!.stage).toBe(first.stage)
    expect(staged.revisions).toBe(0)
  })

  test('turns on screen before the stager started, and turns fully presented, are simply there', () => {
    const clock = fakeClock()
    const old = turn('old', [chunk('c0', C2, 'Me too.', '', true)], true)
    const src = source([old])
    const staged = new StagedFeed(src, { clock })
    expect(staged.getLines()[0]).toBe(old)

    const done = turn('t', [chunk('c1', C1, 'Listen, the washing machine broke again this afternoon.', '', true)], true)
    src.set([old, turn('t', [chunk('c1', C1, '', 'Listen, the washing machine broke', false)])])
    src.set([old, done])
    expect(staged.getLines()[1]).not.toBe(done)
    clock.advance(10_000)
    expect(staged.getLines()[1]).toBe(done)
  })

  test('Reduce Motion: nothing is staged', () => {
    const clock = fakeClock()
    const src = source()
    const staged = new StagedFeed(src, { clock, reduced: () => true })
    const line = turn('t', [chunk('c1', C1, '', 'Listen, the washing machine broke', false)])
    src.set([line])
    expect(staged.getLines()[0]).toBe(line)
  })
})

// Never a flush (owner: "just the words fade/blur in one by one that way it doesnt look like lag but its intentional";
// never "a burst of five at once"). What the screen is handed is followed word by word (RevealTrace: a staged word
// shows at its time, or at once if the screen gets it late; a chunk or turn handed without a stage shows everything).
// One frame is 1/60 s; the said line resolving as one piece is one start.
describe('never a flush', () => {
  const FRAME = 1000 / 60

  function trace(staged: StagedFeed, clock: { t: number }): RevealTrace {
    const t = new RevealTrace()
    staged.subscribe(() => t.observe(staged.getLines(), clock.t))
    return t
  }

  test('a chunk closing with its whole translation at once, the next chunk ready and the turn ending: one word at a time', () => {
    const clock = fakeClock()
    const src = source()
    const staged = new StagedFeed(src, { clock, stepMs: 280 })
    const seen = trace(staged, clock)
    src.set([turn('t', [chunk('c1', C1, '', 'Listen,', false)])])
    clock.advance(300)
    // Everything else at once: chunk 1 complete and closed, chunk 2 complete and closed, the turn over.
    src.set([
      turn('t', [
        chunk('c1', C1, 'Listen, the washing machine broke again this afternoon, the whole thing stopped.', '', true),
        chunk('c2', C2, 'It stopped halfway through my wash with the clothes still inside.', '', true),
      ], true),
    ])
    clock.advance(30_000)
    const words = seen.words
    expect(words.length).toBe(12 + 8 + 11 + 3)
    expect(seen.most(FRAME).count).toBe(1)
    expect(seen.most(100).count).toBeLessThanOrEqual(2)
    // Order at the boundary: chunk 1's lead, its said line, then chunk 2's lead, then its said line.
    const kinds = words.map((w) => w.key.split('|').slice(1, 3).join('|'))
    const firstOf = (k: string) => kinds.indexOf(k)
    const lastOf = (k: string) => kinds.lastIndexOf(k)
    expect(lastOf('c1|lead')).toBeLessThan(firstOf('c1|said'))
    expect(lastOf('c1|said')).toBeLessThan(firstOf('c2|lead'))
    expect(lastOf('c2|lead')).toBeLessThan(firstOf('c2|said'))
  })

  test('far behind: an even, faster run of single words, never a dump', () => {
    const clock = fakeClock()
    const src = source()
    const staged = new StagedFeed(src, { clock, stepMs: 280 })
    const seen = trace(staged, clock)
    const long = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ')
    src.set([turn('t', [chunk('c1', C1, long, '', true)], true)])
    clock.advance(60_000)
    const lead = seen.words.filter((w) => w.key.includes('|lead|'))
    expect(lead.length).toBe(60)
    const gaps = lead.slice(1).map((w, i) => w.at - lead[i]!.at)
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(C.catchUpMs - 0.001)
    // It catches up: the last word starts well before 60 words at the steady gap would.
    expect(lead.at(-1)!.at - lead[0]!.at).toBeLessThan(59 * C.minIntervalMs)
    expect(seen.most(100).count).toBe(1)
  })

  test('a new turn: its speaker name, then its first word a beat later', () => {
    const clock = fakeClock()
    const src = source()
    const staged = new StagedFeed(src, { clock, stepMs: 280 })
    src.set([{ ...turn('t', [chunk('c1', C1, '', 'Listen, the washing', false)]), speaker: 'Lin' }])
    const line = staged.getLines()[0]!
    expect(line.chunks![0]!.stage!.lead[0]! - line.speakerAt!).toBeGreaterThanOrEqual(C.speakerBeatMs)
  })

  for (const which of ['paragraph', 'back-and-forth'] as const) {
    test(`the scripted ${which}: never two words in a frame, never more than two in 100 ms`, () => {
      let t = 0
      type Timer = { at: number; fn: () => void; every?: number; dead?: boolean }
      const timers: Timer[] = []
      const clock: StreamClock & StageClock & { t: number } = {
        get t() {
          return t
        },
        now: () => t,
        every(fn, ms) {
          const timer: Timer = { at: t + ms, fn, every: ms }
          timers.push(timer)
          return () => {
            timer.dead = true
          }
        },
        later(fn, ms) {
          const timer: Timer = { at: t + ms, fn }
          timers.push(timer)
          return () => {
            timer.dead = true
          }
        },
      }
      const feed = new LiveFeed({ core: createFixtureCore('beginner'), speakerName: () => 'Lin', now: () => t, schedule: (fn, ms) => (clock as StageClock).later(fn, ms) })
      const activity = { value: { silent: false, conversation: true }, get() { return this.value }, set(v: { silent: boolean; conversation: boolean }) { this.value = v } }
      const staged = new StagedFeed({ getLines: () => feed.getLines(), subscribe: (fn) => feed.subscribe(() => fn()) }, { clock, stepMs: 280 })
      const seen = trace(staged, clock)
      if (which === 'paragraph') streamParagraph(feed, activity, false, clock)
      else streamTurns(feed, BACK, activity, clock)
      for (;;) {
        timers.sort((a, b) => a.at - b.at)
        const next = timers.find((x) => !x.dead)
        if (next === undefined || next.at > 90_000) break
        t = next.at
        if (next.every !== undefined) next.at += next.every
        else next.dead = true
        next.fn()
      }
      expect(seen.words.length).toBeGreaterThan(which === 'paragraph' ? 250 : 50)
      expect(seen.most(FRAME)).toMatchObject({ count: 1 })
      expect(seen.most(100).count).toBeLessThanOrEqual(2)
    })
  }
})

describe('names arriving and changing mid-stream (speaker recognition)', () => {
  for (const which of ['voices-para', 'voices-back-stream'] as const) {
    test(`${which}: a name may come, change or go; nothing shown changes side, lead or text, and no burst`, () => {
      let t = 0
      type Timer = { at: number; fn: () => void; every?: number; dead?: boolean }
      const timers: Timer[] = []
      const clock: StreamClock & StageClock = {
        now: () => t,
        every(fn, ms) {
          const timer: Timer = { at: t + ms, fn, every: ms }
          timers.push(timer)
          return () => void (timer.dead = true)
        },
        later(fn, ms) {
          const timer: Timer = { at: t + ms, fn }
          timers.push(timer)
          return () => void (timer.dead = true)
        },
      }
      const voices = createVoices(fixtureVoiceBook(which === 'voices-para' ? 'owner' : 'confirmed'))
      const feed = new LiveFeed({ core: createFixtureCore('beginner'), speakerName: () => 'Lin', now: () => t, speakers: voices.turns, ownerUnknown: () => voices.ownerUnknown(), schedule: (fn, ms) => (clock as StageClock).later(fn, ms) })
      voices.onLabels((updates) => feed.relabel(updates.map((u) => u.turnId)))
      const activity = { value: { silent: false, conversation: true }, get() { return this.value }, set(v: { silent: boolean; conversation: boolean }) { this.value = v } }
      const staged = new StagedFeed({ getLines: () => feed.getLines(), subscribe: (fn) => feed.subscribe(() => fn()) }, { clock, stepMs: 280, onPresented: (id) => feed.markPresented(id) })
      const seen = new RevealTrace()
      staged.subscribe(() => seen.observe(staged.getLines(), t))
      // Every value a shown turn's name line, side and chunk text took.
      const names = new Map<string, Set<string>>()
      const sides = new Map<string, Set<string>>()
      const leads = new Map<string, string>()
      staged.subscribe(() => {
        for (const line of staged.getLines()) {
          ;(names.get(line.id) ?? names.set(line.id, new Set()).get(line.id)!).add(line.speaker ?? '')
          ;(sides.get(line.id) ?? sides.set(line.id, new Set()).get(line.id)!).add(line.source)
          for (const chunk of line.chunks ?? []) {
            const lead = `${chunk.lead ?? ''}|${chunk.words.map((w) => w.text).join('')}`
            const key = `${line.id}#${chunk.id}`
            if (chunk.closed && !leads.has(key)) leads.set(key, lead)
            if (chunk.closed) expect(lead).toBe(leads.get(key)!)
          }
        }
      })
      const decide = streamDecisions(which, voices)!
      if (which === 'voices-para') streamParagraph(feed, activity, false, clock, decide)
      else streamTurns(feed, BACK, activity, clock, decide)
      for (;;) {
        timers.sort((a, b) => a.at - b.at)
        const next = timers.find((x) => !x.dead)
        if (next === undefined || next.at > 90_000) break
        t = next.at
        if (next.every !== undefined) next.at += next.every
        else next.dead = true
        next.fn()
      }
      expect(seen.most(1000 / 60)).toMatchObject({ count: 1 })
      expect(seen.most(100).count).toBeLessThanOrEqual(2)
      expect(staged.revisions).toBe(0)
      for (const set of sides.values()) expect(set.size).toBe(1)
      const changed = [...names.values()].filter((set) => set.size > 1)
      expect(changed.length).toBeGreaterThan(0)
      if (which === 'voices-para') {
        const para = [...names.get('fixture-para')!]
        expect(para.some((n) => n.startsWith('Speaker 2 · '))).toBe(true)
        expect(para.at(-1)).toMatch(/^Lin · /)
      } else {
        // The owner is not known: "This is me" sits on one turn at a time.
        expect(feed.getLines().filter((l) => l.offerIsMe === true).length).toBe(1)
      }
    })
  }
})

describe('pacing with the voice', () => {
  test('a word resolves no sooner than its voice reaches the ear, and waits a short while for a voice mark', () => {
    const clock = fakeClock()
    const src = source()
    const staged = new StagedFeed(src, { clock, stepMs: 280 })
    const voice = [clock.t + 900, clock.t + 1300, undefined]
    src.set([turn('t', [{ ...chunk('c1', C1, 'Listen, the washing', '', false, 3), leadVoiceAt: voice }])])
    const lead = staged.getLines()[0]!.chunks![0]!.stage!.lead
    // The two words with a voice time are placed at it; the third waits for its mark.
    expect(lead.length).toBe(2)
    expect(lead[0]).toBeGreaterThanOrEqual(voice[0]!)
    expect(lead[1]).toBeGreaterThanOrEqual(voice[1]!)
    // No mark comes: after the wait, the cadence releases it anyway, one gap after the word before.
    clock.advance(C.voiceWaitMs + 10)
    const later = staged.getLines()[0]!.chunks![0]!.stage!.lead
    expect(later.length).toBe(3)
    expect(later[2]! - later[1]!).toBeGreaterThanOrEqual(C.minIntervalMs)
  })
})
