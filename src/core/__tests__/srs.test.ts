import { describe, expect, test } from 'bun:test'
import { createMemoryStorage, cardId } from '../index'
import { ReviewScheduler } from '../srs'
import { createTestCore } from './helpers'

const DAY = 24 * 60 * 60 * 1000
// FSRS-6 default parameters as published by open-spaced-repetition (also ts-fsrs's default_w).
const W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542]
const initialDifficulty = (grade: number) => Math.min(10, Math.max(1, W[4]! - Math.exp(W[5]! * (grade - 1)) + 1))

describe('FSRS review scheduling', () => {
  test('first review matches the published FSRS-6 formulas', () => {
    for (const grade of [1, 2, 3, 4] as const) {
      const srs = new ReviewScheduler(createMemoryStorage(), { enableFuzz: false })
      const start = Date.UTC(2026, 0, 1)
      srs.add('word', '饺子', start)
      const card = srs.review(cardId('word', 'listen', '饺子'), grade, start)
      // S0(G) = w[G-1]; D0(G) = w4 - e^(w5 (G-1)) + 1
      expect(card.stability).toBeCloseTo(W[grade - 1]!, 3)
      expect(card.difficulty).toBeCloseTo(initialDifficulty(grade), 3)
    }
  })

  test('review intervals equal stability at 90% retention', () => {
    const srs = new ReviewScheduler(createMemoryStorage(), { enableFuzz: false })
    let now = Date.UTC(2026, 0, 1)
    srs.add('word', '冰箱', now)
    const id = cardId('word', 'listen', '冰箱')
    let card = srs.review(id, 3, now)
    for (let i = 0; i < 4; i++) {
      now = card.due
      card = srs.review(id, 3, now)
      if (card.stage === 'review') {
        const intervalDays = (card.due - now) / DAY
        expect(Math.abs(intervalDays - Math.round(card.stability))).toBeLessThanOrEqual(1)
      }
    }
    expect(card.stability).toBeGreaterThan(20)
  })

  test('words and phrases get a listen card and a speak card', () => {
    const { core } = createTestCore()
    core.practise('冰箱')
    core.savePhrase('你吃了吗')
    const due = core.dueCards({ newLimit: 100 })
    expect(due.map((card) => card.id).sort()).toEqual(
      [cardId('word', 'listen', '冰箱'), cardId('word', 'speak', '冰箱'), cardId('phrase', 'listen', '你吃了吗'), cardId('phrase', 'speak', '你吃了吗')].sort(),
    )
    expect(due.every((card) => card.stage === 'new')).toBe(true)
  })

  test('the due queue puts overdue reviews before new cards and respects limits', () => {
    const { core, clock } = createTestCore()
    for (const word of ['一', '二', '三', '四']) core.practise(word)
    const first = core.dueCards({ newLimit: 100 })[0]!
    core.review(first.id, 3)
    clock.advance(30 * DAY)
    const due = core.dueCards({ newLimit: 2 })
    expect(due[0]!.id).toBe(first.id)
    expect(due.length).toBe(3)
    expect(core.dueCards({ limit: 1 }).length).toBe(1)
  })

  test('daily summary', () => {
    const { core } = createTestCore()
    core.practise('冰箱')
    core.practise('房租')
    const [a, b] = core.dueCards({ newLimit: 100 })
    core.review(a!.id, 1)
    core.review(b!.id, 3)
    core.finalizeUtterance({ id: 's1', time: Date.UTC(2026, 11, 7, 9, 0, 0), speaker: 'S1', language: 'zh', text: '房租交了吗' })
    const summary = core.summary()
    expect(summary.totalCards).toBe(4)
    expect(summary.reviewedToday).toBe(2)
    expect(summary.againToday).toBe(1)
    expect(summary.retentionToday).toBe(0.5)
    expect(summary.newCards).toBe(2)
    expect(summary.words.practising).toBe(2)
    expect(summary.utterancesToday).toBe(1)
    expect(summary.newWordsToday).toBeGreaterThanOrEqual(2)
  })

  test('cards survive a restart', () => {
    const storage = createMemoryStorage()
    const first = createTestCore({ storage })
    first.core.practise('冰箱')
    const card = first.core.dueCards()[0]!
    first.core.review(card.id, 4)
    first.core.flush()
    const second = createTestCore({ storage })
    expect(second.core.dueCards({ newLimit: 100 }).map((due) => due.id)).toEqual([cardId('word', 'speak', '冰箱')])
    expect(second.core.getState('冰箱')).toBe('practising')
  })
})

describe('nextReview', () => {
  test('null with an empty deck', () => {
    const { core } = createTestCore()
    expect(core.nextReview()).toBeNull()
  })

  test('the next time anything comes due, and how many cards are due that day', () => {
    const { core, clock } = createTestCore()
    for (const word of ['饺子', '冰箱', '牛奶']) core.practise(word)
    for (const card of core.dueCards()) core.review(card.id, card.text === '牛奶' ? 3 : 4)
    expect(core.dueCards()).toEqual([])
    const next = core.nextReview()!
    expect(next.at).toBeGreaterThan(clock.now)
    clock.now = next.at - 1
    expect(core.dueCards()).toEqual([])
    clock.now = next.at
    expect(core.dueCards().length).toBeGreaterThan(0)
    // "count" is every card due from then until that local day ends.
    const midnight = new Date(next.at)
    midnight.setHours(24, 0, 0, 0)
    clock.now = midnight.getTime() - 1
    expect(core.dueCards().length).toBe(next.count)
  })
})
