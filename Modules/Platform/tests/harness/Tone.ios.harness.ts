// Runs inside the app on the iOS simulator: the real TonePractice with a file-backed input (the
// simulator's microphone is the Mac's, which nobody speaks into during a test run). The file goes
// through the same path as microphone audio: 10 ms every 10 ms, live traces, stop on trailing
// silence, analysis by the shared C++ core. Timings are written to TingAudioCache/harness-tone.json.
import { describe, expect, it, waitFor } from 'nitro-ui-harness'
import { AppFiles, TonePractice, type ToneStopReason, type ToneTrace } from 'app-platform'
import { decodeBase64 } from '../../../../src/core/speech'
import { toneFeedback, type ExpectedSyllable } from '../../../../src/screens/learn/tone'
import { createPlatformToneRecorder } from '../../../../src/platform/toneRecorder'
import { NI_HAO_WAV } from './toneFixture'

const NI_HAO: ExpectedSyllable[] = [
  { text: '你', pinyin: 'ní', tone: 2 },
  { text: '好', pinyin: 'hǎo', tone: 3 },
]
const results: Record<string, unknown> = {}

const fixture = () => AppFiles.writeCachedClip('harness-nihao.wav', decodeBase64(NI_HAO_WAV).slice().buffer)

describe('TonePractice', () => {
  it('analyses a file: both tones of 你好 match, in milliseconds', async () => {
    const path = await fixture()
    const practice = new TonePractice()
    practice.resetSpeaker()
    const attempt = await practice.analyzeFile(path, [2, 3])
    results.analyzeFile = attempt
    expect(attempt.nothingHeard).toBe(false)
    expect(attempt.syllables.map((s) => s.verdict)).toEqual(['match', 'match'])
    expect(attempt.syllables.every((s) => s.contour.length === 12)).toBe(true)
    expect(attempt.analysisMs).toBeLessThan(50)
  })

  it('never calls a syllable right when a different tone was asked for', async () => {
    const path = await fixture()
    const attempt = await new TonePractice().analyzeFile(path, [4, 1])
    results.askedOther = attempt.syllables.map((s) => [s.expected, s.best, s.verdict])
    expect(attempt.syllables.some((s) => s.verdict === 'match')).toBe(false)
  })

  it('records from the file-backed input, traces each syllable, stops on silence, then returns at once', async () => {
    const path = await fixture()
    const practice = new TonePractice()
    const traces: ToneTrace[] = []
    const stops: { reason: ToneStopReason; at: number }[] = []
    practice.addOnTraceListener((trace) => traces.push(trace))
    practice.addOnStopListener((reason) => stops.push({ reason, at: performance.now() }))
    const startedAt = performance.now()
    await practice.start([2, 3], { autoStop: true, sourceFile: path })
    await waitFor(() => expect(stops.length).toBe(1), { timeout: 8000, interval: 10 })
    const finishAt = performance.now()
    const attempt = await practice.finish()
    const finishMs = performance.now() - finishAt
    results.autoStop = {
      stopAfterStartMs: stops[0]!.at - startedAt,
      reason: stops[0]!.reason,
      finishMs,
      traces: traces.map((t) => t.index),
      attempt,
    }
    expect(stops[0]!.reason).toBe('silence')
    expect(traces.map((t) => t.index)).toEqual([0, 1])
    expect(attempt.stopReason).toBe('silence')
    expect(attempt.syllables.map((s) => s.verdict)).toEqual(['match', 'match'])
    expect(finishMs).toBeLessThan(100)
  })

  it('stop on tap: finish() while recording resolves within 300 ms', async () => {
    const path = await fixture()
    const practice = new TonePractice()
    await practice.start([2, 3], { autoStop: false, sourceFile: path })
    await new Promise<void>((resolve) => setTimeout(resolve, 1200)) // the phrase is 0.85 s; the owner taps a little after
    const tapAt = performance.now()
    const attempt = await practice.finish()
    const tapToResultMs = performance.now() - tapAt
    results.tap = { tapToResultMs, nativeMs: attempt.analysisMs, recordedMs: attempt.recordedMs, verdicts: attempt.syllables.map((s) => s.verdict) }
    expect(attempt.stopReason).toBe('finish')
    expect(attempt.syllables.map((s) => s.verdict)).toEqual(['match', 'match'])
    expect(tapToResultMs).toBeLessThan(300)
  })

  it('a second start while recording is refused; cancel frees it', async () => {
    const path = await fixture()
    const practice = new TonePractice()
    await practice.start([2, 3], { autoStop: false, sourceFile: path })
    const second = await practice.start([2, 3], { autoStop: false, sourceFile: path }).then(
      () => 'started',
      (error: Error) => error.message,
    )
    expect(second).toContain('already recording')
    practice.cancel()
    await practice.start([2, 3], { autoStop: false, sourceFile: path })
    practice.cancel()
    const after = await practice.finish().then(
      () => 'resolved',
      (error: Error) => error.message,
    )
    expect(after).toContain('No attempt')
  })

  it('the speaking card adapter: recordAttempt → finish → "2 of 2 tones."', async () => {
    const path = await fixture()
    const recorder = createPlatformToneRecorder({ sourceFile: () => path })
    const stopped: string[] = []
    recorder.onAutoStop((reason) => stopped.push(reason))
    const traced: number[] = []
    const run = recorder.recordAttempt(NI_HAO, (trace) => traced.push(trace.index))
    await waitFor(() => expect(stopped).toEqual(['silence']), { timeout: 8000, interval: 10 })
    const result = await run.finish()
    const line = toneFeedback(NI_HAO, result).line
    results.adapter = { line, traced, detected: result.syllables.map((s) => s.detected) }
    expect(line).toBe('2 of 2 tones.')
    expect(traced).toEqual([0, 1])
    const json = JSON.stringify(results, null, 2) // ASCII: verdicts, numbers and the English line
    await AppFiles.writeCachedClip('harness-tone.json', Uint8Array.from(json, (c) => c.charCodeAt(0) & 0x7f).buffer)
  })
})
