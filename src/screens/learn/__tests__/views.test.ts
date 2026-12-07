import { describe, expect, test } from 'bun:test'
import { createTestCore } from '../../../core/__tests__/helpers'
import { color } from '../../../theme/tokens'
import { endCopy } from '../endCopy'
import { emptyLine, learnView, queueLine, wallInk } from '../queue'
import { findHeardContext, isQuestion, meaningOf } from '../shared/context'
import { contourPoints, polylineDots, polylineStrokes } from '../shared/contourGeometry'
import { heardDay, nextReviewWhen, speakerLabel } from '../shared/when'

const at = (y: number, m: number, d: number, h = 9, min = 0) => new Date(y, m - 1, d, h, min).getTime()
// Sunday 6 December 2026, 9:00 PM local.
const NOW = at(2026, 12, 6, 21)

describe('Learn home', () => {
  test('the queue: one wall item per text, ink stepping every four, the review count is every card', () => {
    const { core } = createTestCore()
    for (const w of ['冰箱', '过期', '红烧肉', '牛奶', '周末']) core.practise(w)
    core.savePhrase('做多了')
    const view = learnView(core, Date.now())
    expect(view.kind).toBe('queue')
    if (view.kind !== 'queue') return
    // The scheduler's order, one item per text.
    expect(view.wall.map((i) => i.text)).toEqual([...new Set(core.dueCards().map((c) => c.text))])
    expect(view.wall).toHaveLength(6)
    expect(view.wall.map((i) => i.ink)).toEqual([color.ink, color.ink, color.ink, color.ink, color.inkSecondary, color.inkSecondary])
    expect(view.reviews).toBe(12)
    expect(view.line).toBe('5 words and 1 phrase from this week')
  })

  test('ink steps stop at the quietest step', () => {
    expect(wallInk(0)).toBe(color.ink)
    expect(wallInk(12)).toBe(color.inkTertiary)
    expect(wallInk(40)).toBe(color.inkTertiary)
  })

  test('"from this week" only when every card is from this week', () => {
    const base = { id: 'x', direction: 'listen', due: 0, stage: 'new', stability: 0, difficulty: 0, reps: 0, lapses: 0, lastReview: null } as const
    const fresh = { ...base, kind: 'word', text: '冰箱', createdAt: NOW - 86_400_000 } as const
    const old = { ...base, kind: 'phrase', text: '做多了', createdAt: NOW - 10 * 86_400_000 } as const
    expect(queueLine([fresh], NOW)).toBe('1 word from this week')
    expect(queueLine([fresh, old], NOW)).toBe('1 word and 1 phrase')
  })

  test('nothing due: practise is offered only when there are phrases to practise', () => {
    const { core, clock } = createTestCore()
    expect(learnView(core, clock.now)).toEqual({ kind: 'empty', line: undefined, canPractise: false })
    core.finalizeUtterance({ id: 'u1', time: clock.now, speaker: 'S1', language: 'zh', text: '你吃饭了吗？', translation: 'Have you eaten?' })
    const view = learnView(core, clock.now)
    expect(view.kind === 'empty' && view.canPractise).toBeTrue()
  })

  test('the next-review line names the day and counts words when the core can', () => {
    expect(emptyLine({ at: at(2026, 12, 8), count: 9 }, NOW)).toBe('Next review on Tuesday, 9 words')
    expect(emptyLine({ at: at(2026, 12, 6, 21, 50) }, NOW)).toBe('Next review at 9:50 PM')
    expect(emptyLine(null, NOW)).toBeUndefined()
  })
})

describe('session end copy', () => {
  const next = { at: at(2026, 12, 8) }
  test('known words first, then what else was reviewed and when to come back', () => {
    expect(endCopy({ mode: 'review', knownWords: [{ text: 'a' }, { text: 'b' }, { text: 'c' }, { text: 'd' }], done: 18, next }, NOW)).toEqual({
      title: 'You know 4 more words',
      line: '14 more reviewed. Next review on Tuesday.',
    })
    expect(endCopy({ mode: 'review', knownWords: [{ text: 'a' }], done: 1, next }, NOW)).toEqual({ title: 'You know 1 more word', line: 'Next review on Tuesday.' })
  })
  test('no new known words, and practice', () => {
    expect(endCopy({ mode: 'review', knownWords: [], done: 6, next: null }, NOW)).toEqual({ title: '6 cards reviewed', line: undefined })
    expect(endCopy({ mode: 'practice', knownWords: [], done: 3, next: null }, NOW)).toEqual({ title: '3 phrases practised' })
  })
})

describe('words for times and people', () => {
  test('days are named, times are 12-hour', () => {
    expect(heardDay(at(2026, 12, 6, 8), NOW)).toBe('today')
    expect(heardDay(at(2026, 12, 5), NOW)).toBe('yesterday')
    expect(heardDay(at(2026, 12, 1), NOW)).toBe('Tuesday')
    expect(heardDay(at(2026, 11, 20), NOW)).toBe('20 November')
    expect(nextReviewWhen(at(2026, 12, 7), NOW)).toBe('on Monday')
    expect(nextReviewWhen(at(2026, 12, 20), NOW)).toBe('on Sunday, 20 December')
  })
  test('speaker names', () => {
    expect(speakerLabel('S1', { S1: 'Lin' })).toBe('Lin')
    expect(speakerLabel('S2', {})).toBe('Speaker 2')
    expect(speakerLabel('owner', {})).toBe('You')
  })
})

describe('where a card came from', () => {
  test('the line it was heard in, and what was asked just before', () => {
    const { core, clock } = createTestCore()
    const say = (id: string, dt: number, speaker: string, text: string, translation: string) =>
      core.finalizeUtterance({ id, time: clock.now + dt, speaker, language: 'zh', text, translation })
    say('a', 0, 'S1', '你吃饭了吗？', 'Have you eaten?')
    say('b', 5_000, 'S2', '吃了，你呢？', 'I have. And you?')
    say('c', 10 * 60_000, 'S2', '冰箱里的牛奶快过期了。', 'The milk is about to go off.')
    const reply = findHeardContext(core, '吃了，你呢？')
    expect(reply.source!.id).toBe('b')
    expect(reply.prompt!.id).toBe('a')
    expect(isQuestion(reply.prompt!.text)).toBeTrue()
    // Ten minutes later is another exchange: no prompt.
    const milk = findHeardContext(core, '牛奶')
    expect(milk.source!.id).toBe('c')
    expect(milk.prompt).toBeUndefined()
    expect(findHeardContext(core, '红烧肉')).toEqual({})
  })
  test('meanings keep the literal apart from the real meaning', () => {
    const { core } = createTestCore()
    expect(meaningOf(core, '冰箱', 'word').meaning).toMatch(/fridge|refrigerator/)
    const hello = meaningOf(core, '你好', 'phrase')
    expect(hello.meaning.toLowerCase()).toContain('hello')
  })
})

describe('contour geometry', () => {
  test('dots run the length of the line at an even pitch, both ends included', () => {
    const pts = contourPoints([1, 1], 40, 22, 2)
    expect(pts).toEqual([[1, 1], [39, 1]])
    const dots = polylineDots(pts, 4)
    expect(dots[0]).toEqual([1, 1])
    expect(dots.at(-1)).toEqual([39, 1])
    expect(dots.length).toBe(10)
  })
  test('strokes join and rotate with the line', () => {
    const [rise] = polylineStrokes(contourPoints([0, 1], 40, 22, 2), 2)
    expect(rise!.rotate).toBeLessThan(0)
    expect(rise!.width).toBeCloseTo(Math.hypot(38, 20) + 2)
  })
})
