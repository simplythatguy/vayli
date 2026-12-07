import { describe, expect, test } from 'bun:test'
import { createTestCore } from '../../../core/__tests__/helpers'
import { expectedOf, replyColumns } from '../reply'
import {
  createFakeToneRecorder,
  fakeAttempt,
  getToneRecorder,
  gradeFromFeedback,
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
  test('known information first, the one thing to fix last', () => {
    const f = toneFeedback(reply, result([1, 5, 2, 5]))
    expect(f.line).toBe('3 of 4 tones. 你 dips, then rises.')
    expect(f.matched).toEqual([true, true, false, true])
    expect(gradeFromFeedback(f)).toBe(2)
  })

  test('all right is Good and says only the count', () => {
    const f = toneFeedback(reply, result([1, 5, 3, 5]))
    expect(f.line).toBe('4 of 4 tones.')
    expect(f.allMatched).toBeTrue()
    expect(gradeFromFeedback(f)).toBe(3)
  })

  test('a neutral target accepts whatever short tone was heard', () => {
    expect(toneFeedback(reply, result([1, 1, 3, 4])).allMatched).toBeTrue()
  })

  test('a syllable not heard is named; nothing heard says how to fix it', () => {
    expect(toneFeedback(reply, result([1, 5, null, 5])).line).toBe("3 of 4 tones. Ting didn't hear 你.")
    const none = toneFeedback(reply, result([null, null, null, null]))
    expect(none.nothingHeard).toBeTrue()
    expect(none.line).toBe('Nothing heard. Hold the phone closer and try again.')
    expect(gradeFromFeedback(none)).toBe(1)
  })

  test('under half right is Again', () => {
    expect(gradeFromFeedback(toneFeedback(reply, result([4, null, 2, null])))).toBe(1)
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
})
