import { describe, expect, test } from 'bun:test'
import type { PlatformSubscription, ToneAttempt, ToneRecordOptions, ToneStopReason, ToneSyllable, ToneTrace } from 'app-platform'
import { gradeFromFeedback, runAttempt, toneFeedback, type AttemptOutcome, type ExpectedSyllable } from '../../screens/learn/tone'
import { createPlatformToneRecorder, type NativeTonePractice } from '../toneRecorder'

const NI_HAO: ExpectedSyllable[] = [
  { text: '你', pinyin: 'ní', tone: 2 },
  { text: '好', pinyin: 'hǎo', tone: 3 },
]

const syllable = (expected: number, verdict: ToneSyllable['verdict'], detected: number, best = detected): ToneSyllable => ({
  expected,
  detected,
  best,
  verdict,
  confidence: 0.8,
  probabilities: [0.1, 0.1, 0.1, 0.6, 0.1],
  contour: verdict === 'silent' ? [] : [0.5, 0.4, 0.3],
  startMs: 0,
  endMs: 300,
  voicedMs: 200,
})

const attempt = (syllables: ToneSyllable[]): ToneAttempt => ({
  syllables,
  score: 0.7,
  syllablesHeard: syllables.length,
  countMismatch: false,
  nothingHeard: false,
  speechMs: 600,
  recordedMs: 1500,
  analysisMs: 3,
  stopReason: 'finish',
})

function fakeNative(result: ToneAttempt) {
  const traces = new Set<(t: ToneTrace) => void>()
  const stops = new Set<(r: ToneStopReason) => void>()
  const sub = <T>(set: Set<T>, l: T): PlatformSubscription => {
    set.add(l)
    return { remove: () => set.delete(l) }
  }
  const fake = {
    calls: [] as string[],
    starts: [] as { tones: number[]; options: ToneRecordOptions }[],
    startError: undefined as Error | undefined,
    start(tones: number[], options: ToneRecordOptions) {
      fake.calls.push('start')
      fake.starts.push({ tones, options })
      return fake.startError === undefined ? Promise.resolve() : Promise.reject(fake.startError)
    },
    finish() {
      fake.calls.push('finish')
      return Promise.resolve(result)
    },
    cancel() {
      fake.calls.push('cancel')
    },
    addOnTraceListener: (l: (t: ToneTrace) => void) => sub(traces, l),
    addOnStopListener: (l: (r: ToneStopReason) => void) => sub(stops, l),
    trace: (t: ToneTrace) => traces.forEach((l) => l(t)),
    stop: (r: ToneStopReason) => stops.forEach((l) => l(r)),
  }
  return fake satisfies NativeTonePractice & Record<string, unknown>
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('platform tone recorder', () => {
  test('sends the spoken tones and maps verdicts onto the card result', async () => {
    const native = fakeNative(attempt([syllable(2, 'match', 2), syllable(3, 'mismatch', 4)]))
    const recorder = createPlatformToneRecorder({ native })
    const result = await recorder.recordAttempt(NI_HAO).finish()
    expect(native.starts[0]).toEqual({ tones: [2, 3], options: { autoStop: true, sourceFile: undefined } })
    expect(result.syllables.map((s) => s.detected)).toEqual([2, 4])
    const feedback = toneFeedback(NI_HAO, result)
    expect(feedback.line).toBe('1 of 2 tones sounded right. 好 dips, then rises.')
    expect(gradeFromFeedback(feedback)).toBe(2)
  })

  test('an unclear syllable is never reported as a tone the owner made', async () => {
    const native = fakeNative(attempt([syllable(2, 'unclear', 0, 3), syllable(3, 'silent', 0, 0)]))
    const result = await createPlatformToneRecorder({ native }).recordAttempt(NI_HAO).finish()
    expect(result.syllables.map((s) => [s.detected, s.verdict])).toEqual([
      [null, 'unclear'],
      [null, 'silent'],
    ])
    expect(result.syllables[1]!.contour).toEqual([])
  })

  test('passes live traces through only for the attempt in progress', async () => {
    const native = fakeNative(attempt([syllable(2, 'match', 2), syllable(3, 'match', 3)]))
    const recorder = createPlatformToneRecorder({ native })
    const seen: number[] = []
    const run = recorder.recordAttempt(NI_HAO, (t) => seen.push(t.index))
    native.trace({ index: 0, contour: [0.2, 0.8] })
    await run.finish()
    native.trace({ index: 1, contour: [0.2, 0.1] })
    expect(seen).toEqual([0])
  })

  test('pauses live listening for the attempt and resumes it after', async () => {
    const native = fakeNative(attempt([syllable(2, 'match', 2), syllable(3, 'match', 3)]))
    const log: string[] = []
    const recorder = createPlatformToneRecorder({
      native,
      pauseLive: async () => {
        log.push('pause')
        return () => log.push('resume')
      },
    })
    const run = recorder.recordAttempt(NI_HAO)
    await tick()
    expect(log).toEqual(['pause'])
    expect(native.calls).toEqual(['start'])
    // The card says "Listening paused" while this holds.
    expect(await run.livePaused).toBe(true)
    await run.finish()
    expect(log).toEqual(['pause', 'resume'])
  })

  test('nothing to pause (live listening was not running): the attempt says so', async () => {
    const native = fakeNative(attempt([syllable(2, 'match', 2), syllable(3, 'match', 3)]))
    const run = createPlatformToneRecorder({ native, pauseLive: async () => undefined }).recordAttempt(NI_HAO)
    expect(await run.livePaused).toBe(false)
    await run.finish()
  })

  test('a failed start rejects finish and still resumes live listening', async () => {
    const native = fakeNative(attempt([]))
    native.startError = new Error('Live listening holds the microphone')
    const log: string[] = []
    const recorder = createPlatformToneRecorder({ native, pauseLive: async () => () => log.push('resume') })
    const failure = await recorder.recordAttempt(NI_HAO).finish().then(
      () => undefined,
      (error: Error) => error.message,
    )
    expect(failure).toContain('microphone')
    expect(log).toEqual(['resume'])
    expect(native.calls).toEqual(['start'])
  })

  test('cancel before the start lands cancels natively once it does, and resumes once', async () => {
    const native = fakeNative(attempt([]))
    const log: string[] = []
    let release!: () => void
    const recorder = createPlatformToneRecorder({
      native,
      pauseLive: () => new Promise((resolve) => (release = () => resolve(() => log.push('resume')))),
    })
    const run = recorder.recordAttempt(NI_HAO)
    run.cancel()
    release()
    await tick()
    await tick()
    expect(native.calls).toEqual([])
    expect(log).toEqual(['resume'])
    const second = recorder.recordAttempt(NI_HAO)
    release()
    await tick()
    await tick()
    second.cancel()
    await tick()
    expect(native.calls).toEqual(['start', 'cancel'])
    expect(log).toEqual(['resume', 'resume'])
  })

  test('tells the card when the attempt stopped by itself', async () => {
    const native = fakeNative(attempt([syllable(2, 'match', 2), syllable(3, 'match', 3)]))
    const recorder = createPlatformToneRecorder({ native })
    const reasons: string[] = []
    recorder.onAutoStop((r) => reasons.push(r))
    native.stop('silence') // no attempt yet: ignored
    const run = recorder.recordAttempt(NI_HAO)
    native.stop('silence')
    await run.finish()
    expect(reasons).toEqual(['silence'])
  })

  test('a refused start reaches the card at once: an unclear result with why, the hold given back once', async () => {
    const native = fakeNative(attempt([]))
    native.startError = new Error('Microphone access is off')
    const log: string[] = []
    const recorder = createPlatformToneRecorder({ native, pauseLive: async () => () => log.push('resume') })
    const outcomes: AttemptOutcome[] = []
    // The card starts an attempt and nobody taps stop.
    runAttempt(recorder, NI_HAO, undefined, (o) => outcomes.push(o))
    for (let i = 0; i < 4; i++) await tick()
    expect(outcomes.length).toBe(1)
    expect(outcomes[0]!.failure).toBe('Microphone access is off. Turn it on in Settings.')
    const feedback = toneFeedback(NI_HAO, outcomes[0]!.result)
    expect(feedback.calls).toEqual(['unclear', 'unclear'])
    // Nothing was judged: the owner grades.
    expect(gradeFromFeedback(feedback)).toBeNull()
    expect(log).toEqual(['resume'])
  })

  test('a recording that fails or is interrupted (the native stop, then a rejected finish) ends the attempt once', async () => {
    const native = fakeNative(attempt([]))
    native.finish = () => {
      native.calls.push('finish')
      return Promise.reject(new Error('Recording was interrupted'))
    }
    const log: string[] = []
    const recorder = createPlatformToneRecorder({ native, pauseLive: async () => () => log.push('resume') })
    const outcomes: AttemptOutcome[] = []
    const run = runAttempt(recorder, NI_HAO, undefined, (o) => outcomes.push(o))
    await tick()
    // HybridTonePractice.fail sends a stop event.
    native.stop('finish')
    for (let i = 0; i < 4; i++) await tick()
    run.stop()
    run.cancel()
    await tick()
    expect(outcomes.map((o) => o.failure)).toEqual(['Recording stopped.'])
    expect(native.calls).toEqual(['start', 'finish'])
    expect(log).toEqual(['resume'])
  })
})
