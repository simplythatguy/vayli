import { describe, expect, test } from 'bun:test'
import { createTestCore } from '../../../core/__tests__/helpers'
import { expectedOf, replyColumns } from '../reply'
import {
  createFakeToneRecorder,
  fakeAttempt,
  fixtureAttempt,
  getToneRecorder,
  gradeFromFeedback,
  SURE_MATCH,
  setToneRecorder,
  toneContour,
  toneFeedback,
  type AttemptResult,
  type ExpectedSyllable,
  type Tone,
} from '../tone'

const reply: ExpectedSyllable[] = [
  { text: '吃', pinyin: 'chī', tone: 1 },
  { text: '了', pinyin: 'le', tone: 5 },
  { text: '你', pinyin: 'nǐ', tone: 3 },
  { text: '呢', pinyin: 'ne', tone: 5 },
]

function result(detected: readonly (Tone | null)[]): AttemptResult {
  return { syllables: detected.map((d) => ({ detected: d, contour: d === null ? [] : toneContour(d), confidence: 0.9 })), score: 0 }
}

describe('reply columns', () => {
  test('one column per spoken syllable, punctuation between, tones after tone changes', () => {
    const { core } = createTestCore()
    const columns = replyColumns(core.view('吃了，你呢？'))
    expect(columns.map((c) => c.text)).toEqual(['吃', '了', '，', '你', '呢', '？'])
    const expected = expectedOf(columns)
    expect(expected.map((s) => s.tone)).toEqual([1, 5, 3, 5])
    // Respellings are plain letters: tone is drawn, never written.
    for (const c of columns) if (c.kind === 'syllable') expect(c.respelling).toMatch(/^[a-z-]+$/)
  })

  test('a third tone before another third tone is spoken as a second tone', () => {
    const { core } = createTestCore()
    expect(expectedOf(replyColumns(core.view('你好'))).map((s) => s.tone)).toEqual([2, 3])
  })
})

describe('tone feedback', () => {
  const judged = (calls: readonly ('match' | 'mismatch' | 'unclear' | 'silent')[], heard: readonly (Tone | null)[]): AttemptResult => ({
    syllables: calls.map((verdict, i) => ({ detected: heard[i] ?? null, contour: heard[i] == null ? [] : toneContour(heard[i]!), confidence: 0.9, verdict })),
    score: 0,
  })

  test('what sounded right first, the one tone to fix last', () => {
    const f = toneFeedback(reply, result([1, 5, 2, 5]))
    expect(f.line).toBe('3 of 4 tones sounded right. 你 dips, then rises.')
    expect(f.calls).toEqual(['right', 'right', 'different', 'right'])
    expect(gradeFromFeedback(f)).toBe(2)
  })

  test('all right is Good and says only the count', () => {
    const f = toneFeedback(reply, result([1, 5, 3, 5]))
    expect(f.line).toBe('4 of 4 tones sounded right.')
    expect(f.allMatched).toBeTrue()
    expect(gradeFromFeedback(f)).toBe(3)
  })

  test('a neutral target accepts whatever short tone was heard', () => {
    expect(toneFeedback(reply, result([1, 1, 3, 4])).allMatched).toBeTrue()
  })

  test('an unclear syllable is neither right nor wrong: named as unclear, never graded down', () => {
    const f = toneFeedback(reply, judged(['match', 'match', 'unclear', 'match'], [1, 5, null, 5]))
    expect(f.calls).toEqual(['right', 'right', 'unclear', 'right'])
    expect(f.line).toBe('3 of 4 tones sounded right, 1 unclear.')
    expect(f.allMatched).toBeFalse()
    // Ting cannot vouch for every tone: the owner grades.
    expect(gradeFromFeedback(f)).toBeNull()
    // With one clearly different as well, the fix comes last and the unclear one is not counted against.
    const both = toneFeedback(reply, judged(['mismatch', 'match', 'unclear', 'match'], [4, 5, null, 5]))
    expect(both.line).toBe('2 of 4 tones sounded right, 1 unclear. 吃 stays high and level.')
    expect(gradeFromFeedback(both)).toBe(2)
    // A syllable with nothing voiced (`silent`) is unclear too; the attempt is not "nothing heard".
    const silent = toneFeedback(reply, judged(['match', 'match', 'silent', 'match'], [1, 5, null, 5]))
    expect([silent.nothingHeard, silent.unclear]).toEqual([false, 1])
  })

  test('nothing Ting could judge says so; the wrong number of syllables has its own line', () => {
    const none = toneFeedback(reply, judged(['unclear', 'unclear', 'unclear', 'unclear'], [null, null, null, null]))
    expect([none.line, none.nothingHeard]).toEqual(["Ting couldn't tell these tones. Try again.", false])
    expect(gradeFromFeedback(none)).toBeNull()
    const count = toneFeedback(reply, { ...judged(['match', 'mismatch', 'match', 'match'], [1, 3, 3, 5]), countMismatch: true })
    expect(count.line).toBe('Say all 4 syllables once.')
    expect(count.calls.every((c) => c === 'unclear')).toBeTrue()
    expect(gradeFromFeedback(count)).toBeNull()
    expect(toneFeedback(reply.slice(0, 1), { ...judged(['unclear'], [null]), countMismatch: true }).line).toBe('Say 吃 once.')
  })

  test('one syllable reads as one tone', () => {
    const one = reply.slice(0, 1)
    expect(toneFeedback(one, judged(['match'], [1])).line).toBe('That tone sounded right.')
    expect(toneFeedback(one, judged(['mismatch'], [4])).line).toBe('吃 stays high and level.')
    expect(toneFeedback(one, judged(['unclear'], [null])).line).toBe("Ting couldn't tell this tone. Try again.")
  })

  test('the copy speaks of tones only, never of pronunciation', () => {
    const lines = [
      toneFeedback(reply, result([1, 5, 2, 5])).line,
      toneFeedback(reply, judged(['mismatch', 'match', 'unclear', 'match'], [4, 5, null, 5])).line,
      toneFeedback(reply, { ...judged(['unclear', 'unclear', 'unclear', 'unclear'], [null, null, null, null]), countMismatch: true }).line,
    ]
    for (const line of lines) expect(line).not.toMatch(/pronunc|accent|sound(s|ed)? (wrong|bad)|perfect|correct|wrong/i)
  })

  test('without verdicts (the fake), nothing detected anywhere is nothing heard', () => {
    const none = toneFeedback(reply, result([null, null, null, null]))
    expect(none.nothingHeard).toBeTrue()
    expect(none.line).toBe('Nothing heard. Hold the phone closer and try again.')
    expect(gradeFromFeedback(none)).toBeNull()
    // A syllable with nothing detected is unclear, not a mistake.
    expect(toneFeedback(reply, result([1, 5, null, 5])).line).toBe('3 of 4 tones sounded right, 1 unclear.')
  })

  test('a match on weak evidence is not graded Good: the owner grades (A2)', () => {
    const weak = (confidence: number): AttemptResult => ({
      syllables: [1, 5, 3, 5].map((t) => ({ detected: t as Tone, contour: toneContour(t as Tone), confidence, verdict: 'match' as const })),
      score: 0,
    })
    // The recogniser's confidence on a match is reliability × the expected tone's probability; at 0.10 it still says match.
    // Round 3: that is not "sounded right". The card says Ting couldn't tell, and draws each as unclear.
    const f = toneFeedback(reply, weak(0.1))
    expect(f.line).toBe("Ting couldn't tell these tones. Try again.")
    expect(f.calls).toEqual(['unclear', 'unclear', 'unclear', 'unclear'])
    expect(f.allMatched).toBe(false)
    expect(gradeFromFeedback(f)).toBeNull()
    expect(toneFeedback(reply.slice(0, 1), { ...weak(0.1), syllables: weak(0.1).syllables.slice(0, 1) }).line).toBe("Ting couldn't tell this tone. Try again.")
    expect(toneFeedback(reply, weak(SURE_MATCH)).line).toBe('4 of 4 tones sounded right.')
    expect(gradeFromFeedback(toneFeedback(reply, weak(SURE_MATCH)))).toBe(3)
  })

  test('weak matches beside a clearly different tone: worded unclear, still counted for Hard against Again', () => {
    const mixed: AttemptResult = {
      syllables: [
        { detected: 4, contour: toneContour(4), confidence: 0.8, verdict: 'mismatch' },
        { detected: 5, contour: toneContour(1), confidence: 0.1, verdict: 'match' },
        { detected: 3, contour: toneContour(3), confidence: 0.1, verdict: 'match' },
        { detected: 5, contour: toneContour(1), confidence: 0.9, verdict: 'match' },
      ],
      score: 0,
    }
    const f = toneFeedback(reply, mixed)
    expect(f.line).toBe('1 of 4 tones sounded right, 2 unclear. 吃 stays high and level.')
    expect(f.line).not.toMatch(/3 of 4/)
    expect(gradeFromFeedback(f)).toBe(2)
  })

  test('under half of the judged tones right is Again', () => {
    expect(gradeFromFeedback(toneFeedback(reply, result([4, null, 2, null])))).toBe(1)
  })

  test('the fixtures show each state', () => {
    const mixed = toneFeedback(reply, fixtureAttempt(reply, 'unclear'))
    expect(mixed.calls).toEqual(['different', 'right', 'unclear', 'right'])
    expect(mixed.line).toBe('2 of 4 tones sounded right, 1 unclear. 吃 stays high and level.')
    expect(toneFeedback(reply, fixtureAttempt(reply, 'count')).line).toBe('Say all 4 syllables once.')
  })
})

describe('tone contours', () => {
  test('shapes run start to end as heights, 1 = top', () => {
    expect(toneContour(1, 3)).toEqual([1, 1, 1])
    expect(toneContour(2, 3)).toEqual([0, 0.5, 1])
    expect(toneContour(4, 3)).toEqual([1, 0.5, 0])
    const dip = toneContour(3, 5)
    expect(Math.min(...dip)).toBe(0)
    expect(dip[0]!).toBeCloseTo(0.6)
    expect(dip[4]!).toBe(1)
    expect(toneContour(5)).toEqual([])
  })
})

describe('recorders', () => {
  test('release builds get no recorder until the native one is registered', () => {
    expect(getToneRecorder(false)).toBeNull()
    expect(getToneRecorder(true)!.kind).toBe('fake')
    const native = { kind: 'native' as const, recordAttempt: createFakeToneRecorder().recordAttempt }
    setToneRecorder(native)
    expect(getToneRecorder(false)).toBe(native)
    setToneRecorder(undefined)
  })

  test('the fake is plausible and stable for screenshots', () => {
    const a = fakeAttempt(reply, 0)
    expect(fakeAttempt(reply, 0)).toEqual(a)
    expect(a.syllables).toHaveLength(4)
    for (const s of a.syllables) {
      expect(s.detected).not.toBeNull()
      for (const y of s.contour) {
        expect(y).toBeGreaterThanOrEqual(0)
        expect(y).toBeLessThanOrEqual(1)
      }
    }
    expect(a.score).toBeGreaterThanOrEqual(0)
    expect(a.score).toBeLessThanOrEqual(1)
  })

  test('the fake streams traces, then finishes with the same result', async () => {
    const recorder = createFakeToneRecorder()
    const traces: number[] = []
    const attempt = recorder.recordAttempt(reply, (t) => traces.push(t.index))
    await new Promise<void>((r) => setTimeout(() => r(), 4 * 320 + 50))
    expect(traces).toEqual([0, 1, 2, 3])
    const done = await attempt.finish()
    expect(done.syllables).toHaveLength(4)
  })

  test('the fake stops by itself after the owner falls silent, as the native recorder does', async () => {
    const recorder = createFakeToneRecorder()
    let stops = 0
    const off = recorder.onAutoStop!(() => stops++)
    const attempt = recorder.recordAttempt(reply)
    await new Promise<void>((r) => setTimeout(() => r(), 4 * 320 + 650 + 60))
    expect(stops).toBe(1)
    await attempt.finish()
    off()
  })
})
