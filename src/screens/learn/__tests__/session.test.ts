import { describe, expect, test } from 'bun:test'
import { createTestCore } from '../../../core/__tests__/helpers'
import type { ReviewRating } from '../../../core'
import {
  currentItem,
  grade,
  isFinished,
  nextReviewOf,
  spreadSiblings,
  startPractice,
  startReview,
  summarize,
  type SessionState,
} from '../session'

const DAY = 86_400_000

function heard(core: ReturnType<typeof createTestCore>['core'], id: string, time: number, text: string, speaker = 'S1') {
  core.finalizeUtterance({ id, time, speaker, language: 'zh', text, translation: '' })
}

describe('session order', () => {
  test('walks the scheduler order and never puts a card straight after its sibling', () => {
    const { core } = createTestCore()
    core.practise('冰箱')
    core.practise('过期')
    core.savePhrase('做多了')
    const due = core.dueCards()
    // Both cards of each text are new and due; the scheduler lists the phrase's siblings together.
    expect(due.map((c) => c.text)).toEqual(['做多了', '做多了', '冰箱', '过期', '冰箱', '过期'])

    const state = startReview(core, Date.now())
    const texts = state.items.map((i) => i.text)
    expect(texts).toEqual(['做多了', '冰箱', '做多了', '过期', '冰箱', '过期'])
    for (let i = 1; i < texts.length; i++) expect(texts[i]).not.toBe(texts[i - 1])
    // Same cards, nothing lost or duplicated.
    expect(state.items.map((i) => i.card!.id).sort()).toEqual(due.map((c) => c.id).sort())
    // Relative order of the scheduler is kept for each text's own cards (listen before speak).
    const fridge = state.items.filter((i) => i.text === '冰箱').map((i) => i.direction)
    expect(fridge).toEqual(['listen', 'speak'])
  })

  test('spreadSiblings leaves a list alone when no two neighbours share a text', () => {
    const items = [{ text: 'a' }, { text: 'b' }, { text: 'a' }]
    expect(spreadSiblings(items)).toEqual(items)
    expect(spreadSiblings([{ text: 'a' }, { text: 'a' }])).toEqual([{ text: 'a' }, { text: 'a' }])
  })
})

describe('grading', () => {
  test('each grade reaches the scheduler at once, so leaving mid-session keeps it', () => {
    const { core, clock } = createTestCore()
    core.practise('冰箱')
    core.practise('过期')
    let state = startReview(core, clock.now)
    const first = currentItem(state)!
    state = grade(core, state, 3)
    expect(state.index).toBe(1)
    expect(state.graded).toHaveLength(1)
    expect(state.graded[0]!.after.reps).toBe(1)
    expect(core.summary().reviewedToday).toBe(1)
    // A new session started now (the owner left and came back) no longer contains the graded card
    // as a new card: it is in its learning step, due later.
    const again = startReview(core, clock.now)
    expect(again.items.some((i) => i.card!.id === first.card!.id)).toBeFalse()
  })

  test('cards rated Again come back at the end once they are due', () => {
    const { core, clock } = createTestCore()
    core.practise('冰箱')
    let state = startReview(core, clock.now)
    expect(state.items).toHaveLength(2)
    state = grade(core, state, 1) // again: due a minute later
    clock.advance(2 * 60_000)
    state = grade(core, state, 3)
    // The queue ran out and the Again card is due again: it is appended, not lost.
    expect(isFinished(state)).toBeFalse()
    expect(currentItem(state)!.text).toBe('冰箱')
    expect(currentItem(state)!.direction).toBe('listen')
  })

  test('grading after the end changes nothing', () => {
    const { core } = createTestCore()
    const state = startReview(core, Date.now())
    expect(isFinished(state)).toBeTrue()
    expect(grade(core, state, 3)).toBe(state)
  })
})

describe('end-of-session summary', () => {
  test('names exactly the words that crossed into Known, and the next review', () => {
    const { core, clock } = createTestCore()
    for (const w of ['冰箱', '过期', '红烧肉']) core.practise(w)
    core.markKnown('你好')
    core.practise('你好') // marked known before the session: must not be counted
    // One Easy review leaves 冰箱 practising (stability about 8 days); one more at its due day makes it Known.
    const first = core.dueCards().find((c) => c.text === '冰箱' && c.direction === 'listen')!
    clock.now = core.review(first.id, 4).due
    expect(core.getState('冰箱')).toBe('practising')

    let state: SessionState = startReview(core, clock.now)
    const ratings: Record<string, ReviewRating> = { 冰箱: 4, 过期: 3, 红烧肉: 1, 你好: 3 }
    const seen = new Set<string>()
    let guard = 0
    while (!isFinished(state) && guard++ < 50) {
      // Let Again cards come due so the session can finish them; the second time round they are Good.
      clock.advance(2 * 60_000)
      const card = currentItem(state)!.card!
      state = grade(core, state, seen.has(card.id) ? 3 : ratings[card.text] ?? 3)
      seen.add(card.id)
    }
    expect(isFinished(state)).toBeTrue()
    const summary = summarize(core, state, clock.now)
    expect(core.getState('冰箱')).toBe('known')
    expect(summary.knownWords).toEqual([{ text: '冰箱' }])
    expect(summary.done).toBe(state.graded.length)
    expect(summary.next).not.toBeNull()
    expect(summary.next!.at).toBeGreaterThan(clock.now)
  })

  test('a word graded twice in one session is listed once', () => {
    const { core, clock } = createTestCore()
    core.practise('冰箱')
    const first = core.dueCards().find((c) => c.direction === 'listen')!
    clock.now = core.review(first.id, 4).due
    let state = startReview(core, clock.now)
    expect(state.items.map((i) => i.text)).toEqual(['冰箱', '冰箱'])
    while (!isFinished(state)) state = grade(core, state, 4)
    expect(summarize(core, state, clock.now).knownWords).toEqual([{ text: '冰箱' }])
  })

  test('next review falls back to the earliest graded due time', () => {
    const { core, clock } = createTestCore()
    core.practise('冰箱')
    let state = startReview(core, clock.now)
    state = grade(core, state, 3)
    const at = nextReviewOf(core, state.graded, clock.now)!.at
    expect(at).toBe(state.graded[0]!.after.due)
    expect(at - clock.now).toBeLessThan(DAY)
  })

  test("the core's own nextReview wins when it exists", () => {
    const { core, clock } = createTestCore()
    const withApi = Object.assign(Object.create(core) as typeof core, { nextReview: () => ({ at: 42, count: 9 }) })
    expect(nextReviewOf(withApi, [], clock.now)).toEqual({ at: 42, count: 9 })
  })
})

describe('practice', () => {
  test('speaking only, from recent phrases, and never graded', () => {
    const { core, clock } = createTestCore()
    heard(core, 'u1', clock.now, '你吃饭了吗？')
    heard(core, 'u2', clock.now + 1000, '吃了，你呢？', 'S2')
    heard(core, 'u3', clock.now + 2000, '你吃饭了吗？')
    const reviewedBefore = core.summary().reviewedToday
    let state = startPractice(core, clock.now)
    expect(state.items.length).toBeGreaterThan(0)
    expect(state.items.every((i) => i.direction === 'speak' && i.card === null)).toBeTrue()
    state = grade(core, state, 3)
    expect(state.index).toBe(1)
    expect(core.summary().reviewedToday).toBe(reviewedBefore)
    const summary = summarize(core, state, clock.now)
    expect(summary.mode).toBe('practice')
    expect(summary.next).toBeNull()
    expect(summary.done).toBe(1)
  })
})
