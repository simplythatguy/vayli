import { describe, expect, test } from 'bun:test'
import type { AudioRouteInfo, LatencySummary } from '../../../live/types'
import {
  bytes,
  checkGeminiKey,
  classifyKeyStatus,
  cumulative,
  keyHint,
  latencyView,
  listSpeakers,
  looksLikeKey,
  maskKey,
  outputModeAvailability,
  renameSpeaker,
  seconds,
} from '../model'
import { at, createHistoryFixture } from '../../history/__tests__/helpers'

const AIRPODS: AudioRouteInfo = {
  output: 'airpods', outputName: 'AirPods Pro', isStereo: true, isMonoAudioEnabled: false,
  outputLatencyMs: 180, warning: 'none', activeMode: 'splitEars', isEchoCancelledInput: false,
}

function modes(route: AudioRouteInfo | undefined, requested: 'split' | 'bothEars' | 'earsAndSpeaker' = 'split') {
  return Object.fromEntries(outputModeAvailability(route, requested, 'left').map((m) => [m.mode, m]))
}

describe('output mode availability from route info', () => {
  test('stereo AirPods: all three can be chosen; the split is the one playing', () => {
    const m = modes(AIRPODS)
    expect([m.split!.available, m.bothEars!.available, m.earsAndSpeaker!.available]).toEqual([true, true, true])
    expect(m.split!.active).toBe(true)
    expect(m.split!.detail).toBe('English in your left ear, Chinese in the right')
    expect(m.earsAndSpeaker!.detail).toBe('English in the AirPods, Chinese from the phone')
  })

  test('the phone refuses AirPods + speaker: the engine falls back, and its reason shows on that row', () => {
    const refused = modes({ ...AIRPODS, warning: 'dualOutputUnavailable', activeMode: 'splitEars' }, 'earsAndSpeaker')
    expect(refused.earsAndSpeaker!.available).toBe(false)
    expect(refused.earsAndSpeaker!.detail).toBe("This iPhone won't play the AirPods and its speaker together.")
    expect(refused.split!.active).toBe(true)
    // Requested but the engine reports a different active mode: also refused, even without the warning.
    expect(modes({ ...AIRPODS, activeMode: 'splitEars' }, 'earsAndSpeaker').earsAndSpeaker!.available).toBe(false)
    expect(modes({ ...AIRPODS, activeMode: 'earsAndSpeaker' }, 'earsAndSpeaker').earsAndSpeaker!.active).toBe(true)
  })

  test('mono audio, hands-free Bluetooth and a mono output block only the split', () => {
    expect(modes({ ...AIRPODS, isMonoAudioEnabled: true, warning: 'monoAudio' }).split).toMatchObject({
      available: false,
      detail: "Mono Audio is on, so the ears can't be split.",
      active: false,
    })
    expect(modes({ ...AIRPODS, warning: 'bluetoothHandsFree' }).split!.detail).toBe('The AirPods are in hands-free mode, which is mono.')
    expect(modes({ ...AIRPODS, isStereo: false, warning: 'monoOutput' }).split!.detail).toBe("This output can't play stereo.")
    expect(modes({ ...AIRPODS, warning: 'monoAudio' }).bothEars!.available).toBe(true)
  })

  test('no AirPods: split and AirPods + speaker wait for them; both ears plays from the speaker', () => {
    const m = modes({ ...AIRPODS, output: 'speaker', warning: 'notHeadphones' })
    expect(m.split).toMatchObject({ available: false, detail: "AirPods aren't connected." })
    expect(m.earsAndSpeaker).toMatchObject({ available: false, detail: "AirPods aren't connected." })
    expect(m.bothEars!.available).toBe(true)
    const none = modes({ ...AIRPODS, output: 'none' })
    expect(none.bothEars!.available).toBe(false)
  })

  test('before the engine reports a route, nothing is claimed unavailable', () => {
    const m = modes(undefined)
    expect(Object.values(m).every((x) => x.available && !x.active)).toBe(true)
  })

  test('the right ear swaps the split description', () => {
    expect(outputModeAvailability(AIRPODS, 'split', 'right')[0]!.detail).toBe('English in your right ear, Chinese in the left')
  })
})

describe('latency readout', () => {
  const summary: LatencySummary = {
    samples: 42,
    capture: { p50: 110, p95: 160 },
    model: { p50: 380, p95: 720 },
    playout: { p50: 130, p95: 190 },
    lag: { p50: 620, p95: 1040 },
    playback: { minutes: 18, underruns: 7, underrunsPerMinute: 0.39, jitterUnderruns: 5, gapMsTotal: 1900, lateChunks: 3, droppedSilentChunks: 0, stretchedChunks: 2, cushionMs: 120, schedulerLateMaxMs: 8 },
  }
  test('plain numbers with units', () => {
    const view = latencyView(summary)
    expect(view.measured).toBe(true)
    expect(view.lag).toBe('0.62 s')
    expect(view.lagWorst).toBe('1.04 s')
    expect(view.stages.map((s) => [s.label, s.typical])).toEqual([
      ['Microphone to Google', '0.11 s'],
      ['First translated audio', '0.38 s'],
      ['Audio to your ear', '0.13 s'],
    ])
    expect(view.gapsPerMinute).toBe('0.4 per min')
    expect(seconds(12_345)).toBe('12.3 s')
    expect(latencyView({ ...summary, samples: 0 }).measured).toBe(false)
  })
})

describe('Gemini key', () => {
  test('status codes', () => {
    expect(classifyKeyStatus(200)).toBe('valid')
    expect(classifyKeyStatus(429)).toBe('valid')
    expect(classifyKeyStatus(400)).toBe('rejected')
    expect(classifyKeyStatus(403)).toBe('rejected')
    expect(classifyKeyStatus(503)).toBe('offline')
  })

  test('one request, key in a header and never in the URL; network failure and timeout read as offline', async () => {
    const calls: { url: string; headers: Record<string, string> }[] = []
    const ok = await checkGeminiKey(' AIzaKEY ', (url, init) => {
      calls.push({ url, headers: init.headers })
      return Promise.resolve({ status: 200 })
    })
    expect(ok).toBe('valid')
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).not.toContain('AIzaKEY')
    expect(calls[0]!.headers['x-goog-api-key']).toBe('AIzaKEY')
    expect(await checkGeminiKey('k', () => Promise.reject(new Error('offline')))).toBe('offline')
    expect(await checkGeminiKey('k', () => new Promise(() => {}), 10)).toBe('offline')
    expect(await checkGeminiKey('k', () => Promise.resolve({ status: 400 }))).toBe('rejected')
  })

  test('shape and masking show only that a key is set', () => {
    expect(looksLikeKey('AIzaSyD4abcdefghijklmnopqrstuvwxyz0127Qx')).toBe(true)
    expect(looksLikeKey('hello there')).toBe(false)
    expect(maskKey('AIzaSyD4abcdefghijklmnopqrstuvwxyz0127Qx')).toBe('AIzaSyD4••••••••••••••7Qx')
    expect(keyHint('AIzaSyD4abcdefghijklmnopqrstuvwxyz0127Qx')).toBe('•••• 7Qx')
    expect(keyHint('')).toBe('Not set')
  })
})

describe('speakers learned passively', () => {
  test('every speaker but the owner, most recently heard first, with "Heard …"', () => {
    const f = createHistoryFixture()
    f.log('1', at(3, 9, 0), 'S3', '你好', 'Hello')
    f.log('2', at(0, 8, 0), 'S1', '早上好', 'Good morning')
    f.log('3', at(0, 9, 0), 'owner', '早', 'Morning')
    f.log('4', at(0, 7, 0), 'S2', '我走了', "I'm off")
    const rows = listSpeakers({ days: f.history.days, byDay: f.history.visibleOn }, () => true, { S1: 'Lin' }, f.now)
    expect(rows.map((r) => [r.name, r.heard])).toEqual([
      ['Lin', 'Heard today'],
      ['Speaker 2', 'Heard today'],
      ['Speaker 3', 'Heard Friday'],
    ])
  })

  test('renaming; an empty name or "Speaker N" goes back to the default', () => {
    expect(renameSpeaker({}, 'S1', ' Lin ')).toEqual({ S1: 'Lin' })
    expect(renameSpeaker({ S1: 'Lin' }, 'S1', '')).toEqual({})
    expect(renameSpeaker({ S1: 'Lin' }, 'S1', 'Speaker 1')).toEqual({})
  })
})

describe('numbers', () => {
  test('cumulative HSK counts, sizes', () => {
    expect(cumulative([150, 150, 300])).toEqual([150, 300, 600])
    expect(bytes(0)).toBe('0 B')
    expect(bytes(820_000)).toBe('820 KB')
    expect(bytes(1_400_000)).toBe('1.4 MB')
    expect(bytes(214_000_000)).toBe('214 MB')
  })
})
