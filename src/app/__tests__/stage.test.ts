// Settled reveal (src/app/stage.ts; docs/MOTION.md "How text arrives"): what shows when, on a fake clock.
import { describe, expect, test } from 'bun:test'
import { Cadence, leadWords, SAID_SETTLED, StagedFeed, type StageClock } from '../stage'
import { transcript } from '../../theme/tokens'
import type { LineWord, TranscriptChunk, TranscriptLineData } from '../../ui/transcript/types'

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

function chunk(id: string, words: LineWord[], english: string, partial: string, closed: boolean): TranscriptChunk {
  return { id, words, english, ...(partial === '' ? {} : { englishPartial: partial }), closed, spoken: 'zh' }
}

function turn(id: string, chunks: TranscriptChunk[], ended = false): TranscriptLineData {
  return { id, source: 'roommate', words: chunks.flatMap((c) => c.words), english: '', startedAt: 0, chunks, ...(ended ? { endedAt: 1 } : {}) }
}

// 跟你说，今天下午洗衣机又坏了。 (13 Han in its words): expected English 52 characters; while it is open, its English
// may show to the first break the aligner could take (a clause mark from 26 characters, a cue word, a plain word from 47).
const C1 = [zh('a', '跟'), zh('b', '你'), zh('c', '说'), zh('d', '今天'), zh('e', '下午'), zh('f', '洗衣机'), zh('g', '又'), zh('h', '坏了')]
const C2 = [zh('i', '我'), zh('j', '洗到'), zh('k', '一半')]

describe('lead words', () => {
  test('a word shows once complete, and arriving text only as far as it cannot move to the next chunk', () => {
    const open = chunk('c1', C1, '', 'Listen, the washing machine broke again this aftern', false)
    const lead = leadWords(turn('t', [open]), open)
    // "aftern" is not complete yet.
    expect(lead.words.slice(0, lead.stable).join('')).toBe('Listen, the washing machine broke again this ')
    // Past half the expected length, a clause mark is where the next chunk's English could start: stop after it.
    const comma = chunk('c1', C1, '', 'Listen, the washing machine broke, and then again', false)
    expect(leadWords(turn('t', [comma]), comma).words.slice(0, leadWords(turn('t', [comma]), comma).stable).join('')).toBe('Listen, the washing machine broke, ')
    // A cue for how the next chunk opens (我 → "I"): stop before it.
    const next = chunk('c2', [zh('x', '我'), zh('y', '洗到')], '', '', false)
    const cue = chunk('c1', C1, '', 'Listen the washing machine broke again I was washing', false)
    const cued = leadWords(turn('t', [cue, next]), cue, next)
    expect(cued.words.slice(0, cued.stable).join('')).toBe('Listen the washing machine broke again ')
    const closed = chunk('c1', C1, 'Listen, the washing machine broke again this afternoon.', '', true)
    expect(leadWords(turn('t', [closed]), closed).stable).toBe(8)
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
