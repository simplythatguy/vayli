import { describe, expect, test } from 'bun:test'
import type { AudioRouteInfo, LatencySummary, OutputMode } from '../../../live/types'
import {
  bytes,
  cumulative,
  keyHint,
  latencyView,
  meaningWords,
  routeRows,
  forgetPerson,
  listSpeakers,
  mergeSpeakers,
  renamePerson,
  maskKey,
  outputModeAvailability,
  outputReason,
  renameSpeaker,
  seconds,
} from '../model'
import { checkGeminiKey, classifyKeyStatus, looksLikeKey } from '../../../app/geminiKey'
import { at, createHistoryFixture } from '../../history/__tests__/helpers'

const AIRPODS: AudioRouteInfo = {
  output: 'airpods', outputName: 'AirPods Pro', isStereo: true, isMonoAudioEnabled: false,
  outputLatencyMs: 180, warning: 'none', activeMode: 'splitEars', isEchoCancelledInput: false,
}

function modes(route: AudioRouteInfo | undefined, requested: OutputMode = 'splitEars') {
  return Object.fromEntries(outputModeAvailability(route, requested, 'left').map((m) => [m.mode, m]))
}

describe('output mode availability from route info', () => {
  test('Automatic first, then the four manual modes, in the settings order', () => {
    expect(outputModeAvailability(AIRPODS, 'auto', 'left').map((m) => m.mode)).toEqual(['auto', 'earsAndSpeaker', 'splitEars', 'bothEars', 'speakerTurns'])
  })

  test('stereo AirPods: every mode can be chosen; the split is the one playing', () => {
    const m = modes(AIRPODS)
    expect(Object.values(m).every((x) => x.available)).toBe(true)
    expect(m.splitEars!.active).toBe(true)
    expect(m.splitEars!.detail).toBe('English in your left ear, Chinese in the right')
    expect(m.earsAndSpeaker!.detail).toBe('English in AirPods, Chinese from iPhone')
  })

  test("Automatic shows what the engine picked and, in full under the list, its reason; a guess says so", () => {
    const route: AudioRouteInfo = { ...AIRPODS, activeMode: 'earsAndSpeaker', requestedMode: 'auto', isModeGuess: true, modeReason: 'AirPods connected; how many are in is unknown, so one is assumed' }
    const m = modes(route, 'auto')
    expect(m.auto!.detail).toBe('Now: AirPods and speaker, a guess')
    expect(outputReason(route, 'auto')).toBe('AirPods connected; how many are in is unknown, so one is assumed.')
    expect(outputReason(AIRPODS, 'splitEars')).toBeUndefined()
    expect(m.auto!.active).toBe(false)
    expect(m.earsAndSpeaker!.active).toBe(true)
    expect(modes(undefined, 'auto').auto!.detail).toBe('Picks by the AirPods in your ears')
  })

  test("the phone refuses AirPods + speaker: the row says so and the engine's own reason shows in full", () => {
    const route: AudioRouteInfo = { ...AIRPODS, warning: 'dualOutputUnavailable', activeMode: 'splitEars', speakerTier: 'unavailable', speakerTierDetail: 'this phone would not switch to its speaker' }
    const refused = modes(route, 'earsAndSpeaker')
    expect(refused.earsAndSpeaker!.available).toBe(false)
    expect(refused.earsAndSpeaker!.detail).toBe("This iPhone can't play both now")
    expect(outputReason(route, 'earsAndSpeaker')).toBe('This phone would not switch to its speaker.')
    expect(refused.splitEars!.active).toBe(true)
    // Without the engine's words, a plain reason still shows.
    expect(outputReason({ ...AIRPODS, warning: 'dualOutputUnavailable', activeMode: 'splitEars' }, 'earsAndSpeaker')).toBe(
      "This iPhone won't play the AirPods and its speaker together.",
    )
    // Requested but the engine reports a different active mode: also refused, even without the warning.
    expect(modes({ ...AIRPODS, activeMode: 'splitEars' }, 'earsAndSpeaker').earsAndSpeaker!.available).toBe(false)
    expect(modes({ ...AIRPODS, activeMode: 'earsAndSpeaker' }, 'earsAndSpeaker').earsAndSpeaker!.active).toBe(true)
  })

  test('one output at a time: still available, and the engine says why', () => {
    const route: AudioRouteInfo = { ...AIRPODS, activeMode: 'earsAndSpeaker', speakerTier: 'switching', speakerTierDetail: 'iOS 26.2 is needed, so the sound switches' }
    expect(modes(route, 'earsAndSpeaker').earsAndSpeaker).toMatchObject({ available: true, active: true, detail: 'One output at a time on this iPhone' })
    expect(outputReason(route, 'earsAndSpeaker')).toBe('iOS 26.2 is needed, so the sound switches.')
  })

  test('mono audio, hands-free Bluetooth and a mono output block only the split', () => {
    expect(modes({ ...AIRPODS, isMonoAudioEnabled: true, warning: 'monoAudio' }).splitEars).toMatchObject({
      available: false,
      detail: "Mono Audio is on, so the ears can't be split.",
      active: false,
    })
    expect(modes({ ...AIRPODS, warning: 'bluetoothHandsFree' }).splitEars!.detail).toBe('The AirPods are in hands-free mode, which is mono.')
    expect(modes({ ...AIRPODS, isStereo: false, warning: 'monoOutput' }).splitEars!.detail).toBe("This output can't play stereo.")
    expect(modes({ ...AIRPODS, warning: 'monoAudio' }).bothEars!.available).toBe(true)
  })

  test('no AirPods: split and AirPods + speaker wait for them; the phone speaker modes play', () => {
    const m = modes({ ...AIRPODS, output: 'speaker', warning: 'notHeadphones' })
    expect(m.splitEars).toMatchObject({ available: false, detail: "AirPods aren't connected." })
    expect(m.earsAndSpeaker).toMatchObject({ available: false, detail: "AirPods aren't connected." })
    expect(m.bothEars!.available).toBe(true)
    expect(m.speakerTurns!.available).toBe(true)
    const none = modes({ ...AIRPODS, output: 'none' })
    expect(none.bothEars!.available).toBe(false)
  })

  test('before the engine reports a route, nothing is claimed unavailable', () => {
    const m = modes(undefined)
    expect(Object.values(m).every((x) => x.available && !x.active)).toBe(true)
  })

  test('the right ear swaps the split description', () => {
    expect(modes(AIRPODS, 'splitEars').splitEars!.detail).toBe('English in your left ear, Chinese in the right')
    expect(outputModeAvailability(AIRPODS, 'splitEars', 'right').find((m) => m.mode === 'splitEars')!.detail).toBe('English in your right ear, Chinese in the left')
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
    const view = latencyView(summary, 'native')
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
    expect(latencyView({ ...summary, samples: 0 }, 'native').measured).toBe(false)
  })

  test('the demo conversation measures nothing: its timings are scripted', () => {
    expect(latencyView(summary, 'demo').measured).toBe(false)
  })

  test('the route block: mode and why, a guess, the speaker tier, switches', () => {
    const route = { ...AIRPODS, activeMode: 'earsAndSpeaker' as const, isModeGuess: true, modeReason: 'AirPods connected; how many are in is unknown, so one is assumed', speakerTier: 'switching' as const, speakerTierDetail: 'iOS 26.2 is needed to play both at once', routeSwitchMs: 240 }
    expect(routeRows(route, { ...summary.playback, routeSwitches: 12, routeSwitchMsMax: 410 })).toEqual([
      { title: 'Playing', value: 'AirPods and speaker, guessed', subtitle: 'AirPods connected; how many are in is unknown, so one is assumed.' },
      { title: 'Phone speaker', value: 'Switching', subtitle: 'iOS 26.2 is needed to play both at once.' },
      { title: 'Output switches', value: '12', subtitle: 'Slowest 0.41 s' },
    ])
    expect(routeRows({ ...AIRPODS, activeMode: 'splitEars', speakerTier: 'off' }, summary.playback)).toEqual([{ title: 'Playing', value: 'One AirPod each' }])
    expect(routeRows(undefined, undefined)).toEqual([])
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
    const key = 'AIzaSyD4abcdefghijklmnopqrstuvwxyz0127Qx'
    const calls: { url: string; headers: Record<string, string> }[] = []
    const ok = await checkGeminiKey(` ${key} `, (url, init) => {
      calls.push({ url, headers: init.headers })
      return Promise.resolve({ status: 200 })
    })
    expect(ok).toBe('valid')
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).not.toContain(key)
    expect(calls[0]!.headers['x-goog-api-key']).toBe(key)
    expect(await checkGeminiKey(key, () => Promise.reject(new Error('offline')))).toBe('offline')
    expect(await checkGeminiKey(key, () => new Promise(() => {}), 10)).toBe('offline')
    expect(await checkGeminiKey(key, () => Promise.resolve({ status: 400 }))).toBe('rejected')
    expect(
      await checkGeminiKey(key, () => {
        throw new Error('no fetch')
      }),
    ).toBe('offline')
  })

  test('Settings takes the newer AI Studio keys (longer, with dots) that first run takes', () => {
    expect(looksLikeKey('AQ.Ab8RN6Kx-newer_style.key-with-dots0123456789')).toBe(true)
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
    const rows = listSpeakers(f.core.log, { S1: 'Lin' }, f.now)
    expect(rows.map((r) => [r.name, r.heard])).toEqual([
      ['Lin', 'Heard today'],
      ['Speaker 2', 'Heard today'],
      ['Speaker 3', 'Heard Friday'],
    ])
  })

  test('merge: two voices become one person under one name, everywhere names are shown', () => {
    const f = createHistoryFixture()
    f.log('1', at(0, 21, 0), 'S1', '你好', 'Hi')
    f.log('2', at(0, 21, 5), 'S2', '吃了吗', 'Eaten?')
    f.log('3', at(1, 9, 0), 'S3', '早', 'Morning')
    let names: Record<string, string> = { S1: 'Lin' }
    const [two, lin] = [listSpeakers(f.core.log, names, f.now)[0]!, listSpeakers(f.core.log, names, f.now)[1]!]
    expect([two.name, lin.name]).toEqual(['Speaker 2', 'Lin'])
    names = mergeSpeakers(names, two, lin)
    const rows = listSpeakers(f.core.log, names, f.now)
    expect(rows.map((r) => [r.name, r.ids])).toEqual([
      ['Lin', ['S2', 'S1']],
      ['Speaker 3', ['S3']],
    ])
    // Renaming the person renames both voices.
    names = renamePerson(names, rows[0]!, 'Lin Wei')
    expect(names).toEqual({ S1: 'Lin Wei', S2: 'Lin Wei' })
    // Merging into an unnamed person keeps that default name for both.
    expect(mergeSpeakers({}, listSpeakers(f.core.log, {}, f.now)[2]!, listSpeakers(f.core.log, {}, f.now)[0]!)).toEqual({ S3: 'Speaker 2' })
  })

  test('forget: the name goes and the row leaves until that voice is heard again', () => {
    const f = createHistoryFixture()
    f.log('1', at(0, 21, 0), 'S1', '你好', 'Hi')
    f.log('2', at(0, 21, 5), 'S2', '吃了吗', 'Eaten?')
    const names = { S1: 'Lin' }
    const lin = listSpeakers(f.core.log, names, f.now).find((r) => r.name === 'Lin')!
    f.history.forget(lin.ids, f.now)
    expect(forgetPerson(names, lin)).toEqual({})
    expect(listSpeakers(f.core.log, {}, f.now, f.history.forgotten()).map((r) => r.id)).toEqual(['S2'])
    f.log('3', f.now + 60_000, 'S1', '我回来了', "I'm back")
    expect(listSpeakers(f.core.log, {}, f.now, f.history.forgotten()).map((r) => r.id)).toEqual(['S1', 'S2'])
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

describe('the reaction check on the Latency page', () => {
  test('two or three words while it cannot answer, nothing while it can', () => {
    expect(meaningWords(undefined)).toBeUndefined()
    expect(meaningWords('no-key')).toBe('No key')
    expect(meaningWords('quota')).toBe('Quota used up')
    expect(meaningWords('offline')).toBe('Offline')
    expect(meaningWords('limited')).toBe('Rate limited')
    expect(meaningWords('rejected')).toBe('Key refused')
  })
})
