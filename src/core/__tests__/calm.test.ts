import { describe, expect, test } from 'bun:test'
import { createMemoryStorage, decideSpotlight, loadDictionary, nextReadingStage, sameConversation, splitConversations, SPOTLIGHT_SPACING_TURNS, spotlightCooldownMs, type SpotlightFacts, type WordState } from '../index'
import { Analyzer } from '../analyzer'
import { play } from './calm-sim'
import { BILLS, CLEANING, DINNER, EVENING } from './fixtures/household-conversations'
import { createTestCore, nowMs, report } from './helpers'

const DAY = 24 * 60 * 60 * 1000
const MINUTE = 60 * 1000
const dictionary = loadDictionary()
const analyzer = new Analyzer(dictionary)

function facts(overrides: Partial<SpotlightFacts> & { states?: Record<string, WordState>; heard?: Record<string, number> } = {}): SpotlightFacts {
  return {
    dictionary,
    state: (word) => overrides.states?.[word] ?? 'new',
    heardBefore: (word) => overrides.heard?.[word] ?? 0,
    spotlit: () => ({ times: 0, lastAt: null }),
    now: Date.UTC(2026, 11, 7, 9),
    level: 0,
    turnsSinceSpotlight: null,
    ...overrides,
  }
}

const pick = (text: string, f: SpotlightFacts = facts()) => decideSpotlight(analyzer.split(text), f).spotlight?.word ?? null

describe('spotlight rule', () => {
  test('prefers a content word, heard at home, common and short', () => {
    expect(pick('我做了红烧肉，做多了，你要不要吃一点？')).toBe('做')
    // A household word heard before outranks a more common one heard never.
    expect(pick('我做了红烧肉，做多了，你要不要吃一点？', facts({ heard: { 红烧肉: 2 } }))).toBe('红烧肉')
  })

  test('never particles, names, numbers, filler, known or practising words', () => {
    const decision = decideSpotlight(analyzer.split('嗯，那个，三百五十，苹果。'), facts({ states: { 苹果: 'known' } }))
    expect(decision.spotlight).toBeNull()
    const because = Object.fromEntries(decision.rejected.map((item) => [item.word, item.because]))
    expect(because['那个']).toBe('filler')
    expect(because['苹果']).toBe('known')
    expect(pick('你在练习吗？', facts({ states: { 练习: 'practising', 你: 'known', 在: 'known' } }))).toBeNull()
  })

  test('rare words wait until they have been heard at home', () => {
    expect(decideSpotlight(analyzer.split('骑手到了。'), facts({ states: { 到: 'known' } })).rejected.find((item) => item.word === '骑手')?.because).toBe('rare')
    expect(pick('骑手到了。', facts({ states: { 到: 'known' }, heard: { 骑手: 1 } }))).toBe('骑手')
  })

  test('a word rests after each spotlight: 1, 3, 7, then 14 days', () => {
    expect([1, 2, 3, 4, 9].map((times) => spotlightCooldownMs(times) / DAY)).toEqual([1, 3, 7, 14, 14])
    const now = Date.UTC(2026, 11, 7, 9)
    const resting = facts({ now, spotlit: (word) => (word === '做' ? { times: 1, lastAt: now - 12 * 60 * MINUTE } : { times: 0, lastAt: null }) })
    expect(pick('我做了红烧肉。', resting)).not.toBe('做')
    const rested = facts({ now, spotlit: (word) => (word === '做' ? { times: 1, lastAt: now - DAY } : { times: 0, lastAt: null }) })
    expect(pick('我做了红烧肉。', rested)).toBe('做')
  })

  test('spacing: none until enough roommate turns have passed in the conversation', () => {
    expect(decideSpotlight(analyzer.split('我做了红烧肉。'), facts({ turnsSinceSpotlight: SPOTLIGHT_SPACING_TURNS - 1 })).none).toBe('spacing')
    expect(pick('我做了红烧肉。', facts({ turnsSinceSpotlight: SPOTLIGHT_SPACING_TURNS }))).toBe('做')
  })

  test('deterministic, with a reason', () => {
    const tokens = analyzer.split('冰箱里的牛奶好像过期了，你别喝了。')
    const a = decideSpotlight(tokens, facts({ level: 3 }))
    const b = decideSpotlight(tokens, facts({ level: 3 }))
    expect(a).toEqual(b)
    expect(a.spotlight?.reason.candidates).toBeGreaterThan(1)
    expect(a.spotlight?.reason.grammar).toBe(false)
  })
})

describe('spotlight in the core', () => {
  test('chosen at the first sentence end, locked, stored with the line, never changed', () => {
    const { core, clock } = createTestCore()
    const line = core.createLiveLine('t1')
    line.update('我做了红烧肉')
    expect(core.spotlight({ id: 't1', speaker: 'S1', text: '我做了红烧肉', line })).toBeNull() // no sentence has ended yet
    line.update('我做了红烧肉，做多了。你')
    const first = core.spotlight({ id: 't1', speaker: 'S1', text: '我做了红烧肉，做多了。你', line })
    expect(first?.word).toBe('做')
    expect(line.getSnapshot().words.filter((word) => word.spotlight).map((word) => word.text)).toEqual(['做'])
    line.update('我做了红烧肉，做多了。你要不要吃一点牛奶？')
    expect(core.spotlight({ id: 't1', speaker: 'S1', text: '我做了红烧肉，做多了。你要不要吃一点牛奶？', line })).toEqual(first)
    const logged = core.finalizeUtterance({ id: 't1', time: clock.now, speaker: 'S1', language: 'zh', text: '我做了红烧肉，做多了。你要不要吃一点牛奶？', line })
    expect(logged?.spotlight?.word).toBe('做')
    // Learning the word later does not recolour the turn.
    core.markKnown('做')
    expect(line.getSnapshot().words.find((word) => word.text === '做' && word.start === first!.start)?.spotlight).toBe(true)
    expect(core.spotlight({ id: 't1', speaker: 'S1', text: '', line })?.word).toBe('做')
  })

  test('survives a restart; the owner never gets one', () => {
    const storage = createMemoryStorage()
    const a = createTestCore({ storage })
    a.core.finalizeUtterance({ id: 'r', time: a.clock.now, speaker: 'S1', language: 'zh', text: '我们一起吃饭吧。' })
    a.core.finalizeUtterance({ id: 'o', time: a.clock.now + 1000, speaker: 'owner', language: 'en', text: 'Sure.', translation: '好的。' })
    a.core.flush()
    const b = createTestCore({ storage })
    expect(b.core.log.get('r')?.spotlight?.word).toBe('一起')
    expect(b.core.log.get('o')?.spotlight).toBeUndefined()
    expect(b.core.spotlight({ id: 'o2', speaker: 'owner', text: '好的。', final: true })).toBeNull()
  })

  test('deleting the line deletes its spotlight history', () => {
    const { core, storage, clock } = createTestCore()
    core.finalizeUtterance({ id: 'r', time: clock.now, speaker: 'S1', language: 'zh', text: '五花肉在冰箱里。' })
    const word = core.log.get('r')!.spotlight!.word
    core.log.remove(['r'])
    core.flush()
    const raw = Array.from(storage.map, ([key, value]) => key + value).join('\n')
    expect(raw).not.toContain(word)
  })

  test('30-turn household conversations: a small handful of spotlights', () => {
    const counts: string[] = []
    const all = { DINNER, CLEANING, BILLS, EVENING }
    for (const [name, turns] of Object.entries(all)) {
      const { core, clock } = createTestCore()
      const { picks, roommateTurns } = play(core, clock, turns, name)
      const words = picks.filter((p): p is string => p !== null)
      counts.push(`${name} ${words.length}/${roommateTurns} (${words.join(' ')})`)
      expect(words.length).toBeLessThanOrEqual(Math.ceil(roommateTurns / (SPOTLIGHT_SPACING_TURNS + 1)))
      expect(new Set(words).size).toBe(words.length)
    }
    report(`beginner, first conversation (spotlights / roommate turns): ${counts.join('; ')}`)

    const { core, clock } = createTestCore()
    core.seedFromHsk({ levels: [1, 2, 3] })
    for (const [d, turns] of [CLEANING, BILLS, EVENING, DINNER, CLEANING, BILLS].entries()) {
      play(core, clock, turns, `week${d}`)
      clock.advance(DAY)
    }
    const intermediate = play(core, clock, DINNER, 'after').picks.filter((p) => p !== null)
    report(`intermediate (HSK 1–3 known, a week of history), DINNER: ${intermediate.length} (${intermediate.join(' ')})`)
    expect(intermediate.length).toBeLessThanOrEqual(4)
  })

  test('cost per finished turn', () => {
    const { core, clock } = createTestCore()
    play(core, clock, CLEANING, 'warm')
    const text = '冰箱里的牛奶好像过期了，你别喝了。我明天去买新的，你还要别的东西吗？'
    const samples: number[] = []
    for (let i = 0; i < 200; i++) {
      const start = nowMs()
      core.explainSpotlight({ id: `p${i}`, speaker: 'S1', text, final: true })
      samples.push(nowMs() - start)
    }
    samples.sort((a, b) => a - b)
    const median = samples[samples.length >> 1]!
    report(`spotlight decision for a 34-character turn: median ${(median * 1000).toFixed(1)} µs, p99 ${(samples[Math.floor(samples.length * 0.99)]! * 1000).toFixed(1)} µs`)
    expect(median).toBeLessThan(1)
  })
})

describe('conversations and reading stage', () => {
  test('a conversation ends after 10 minutes of silence or at midnight', () => {
    const t = Date.UTC(2026, 11, 7, 9)
    expect(sameConversation(t, t + 10 * MINUTE)).toBe(true)
    expect(sameConversation(t, t + 10 * MINUTE + 1)).toBe(false)
    expect(splitConversations([{ time: t }, { time: t + 5 * MINUTE }, { time: t + 30 * MINUTE }]).map((group) => group.length)).toEqual([2, 1])
  })

  test('stage has hysteresis and needs enough words', () => {
    expect(nextReadingStage('beginner', 0.95, 100)).toBe('beginner')
    expect(nextReadingStage('beginner', 0.79, 1000)).toBe('beginner')
    expect(nextReadingStage('beginner', 0.8, 1000)).toBe('reading')
    expect(nextReadingStage('reading', 0.72, 1000)).toBe('reading')
    expect(nextReadingStage('reading', 0.69, 1000)).toBe('beginner')
  })
})
