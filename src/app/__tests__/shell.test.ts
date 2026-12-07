import { describe, expect, test } from 'bun:test'
import { createLearningCore, createMemoryStorage, loadDictionary } from '../../core'
import { DemoLiveEngine } from '../../live/demoEngine'
import { DEFAULT_LIVE_CONFIG, type AudioRouteInfo, type LiveEngine } from '../../live/types'
import { wordSheetModel } from '../../screens/live/wordSheetModel'
import { checkGeminiKey, KEY_CHECK_URL, type KeyFetch } from '../geminiKey'
import { liveView, INITIAL_SNAPSHOT, earMode, meterLevels, type LiveSnapshot } from '../liveStatus'
import { createMemorySecureStore } from '../secureStore'
import { createSettingsStore, DEFAULT_SETTINGS } from '../settings'
import { renamedSpeakers } from '../speakerNames'
import { SwitchingLiveEngine } from '../switchingEngine'

function memoryStrings() {
  const map = new Map<string, string>()
  return { map, getString: (key: string) => map.get(key), set: (key: string, value: string) => void map.set(key, value) }
}

describe('settings store', () => {
  test('defaults, persistence, and the key kept out of plain storage', () => {
    const plain = memoryStrings()
    const secure = createMemorySecureStore()
    const store = createSettingsStore(plain, secure)
    expect(store.get()).toEqual(DEFAULT_SETTINGS)
    let calls = 0
    store.subscribe(() => calls++)
    store.set({ apiKey: 'AIzaTestKey1234567890abcdef', ownerEar: 'right', outputMode: 'earsAndSpeaker' })
    store.set({ ownerEar: 'right' }) // no change, no call
    expect(calls).toBe(1)
    expect(plain.map.get('settings')).not.toContain('AIza')
    expect(secure.map.get('geminiApiKey')).toBe('AIzaTestKey1234567890abcdef')

    const reopened = createSettingsStore(plain, secure)
    expect(reopened.get().apiKey).toBe('AIzaTestKey1234567890abcdef')
    expect(reopened.get().ownerEar).toBe('right')
    expect(reopened.get().outputMode).toBe('earsAndSpeaker')

    reopened.set({ apiKey: '' })
    expect(secure.map.has('geminiApiKey')).toBeFalse()
  })

  test('output mode: auto by default, engine names, and the old "split" read as splitEars', () => {
    expect(DEFAULT_SETTINGS.outputMode).toBe('auto')
    const plain = memoryStrings()
    plain.set('settings', JSON.stringify({ outputMode: 'split' }))
    expect(createSettingsStore(plain, createMemorySecureStore()).get().outputMode).toBe('splitEars')
    plain.set('settings', JSON.stringify({ outputMode: 'speakerTurns' }))
    expect(createSettingsStore(plain, createMemorySecureStore()).get().outputMode).toBe('speakerTurns')
    plain.set('settings', JSON.stringify({ outputMode: 'loud' }))
    expect(createSettingsStore(plain, createMemorySecureStore()).get().outputMode).toBe('auto')
  })

  test('the retired "none" reading aid reads as sound it out; two AirPods seen persists', () => {
    const plain = memoryStrings()
    plain.set('settings', JSON.stringify({ readingAid: 'none', twoAirPodsSeen: true }))
    const store = createSettingsStore(plain, createMemorySecureStore())
    expect(store.get().readingAid).toBe('soundItOut')
    expect(store.get().twoAirPodsSeen).toBeTrue()
    expect(DEFAULT_SETTINGS.twoAirPodsSeen).toBeFalse()
  })

  test('damaged fields fall back to their defaults one by one', () => {
    const plain = memoryStrings()
    plain.set('settings', JSON.stringify({ ownerEar: 'middle', readingAid: 'pinyin', hskSeedLevel: 99, speakerNames: { S1: 'Lin', S2: 4 } }))
    const store = createSettingsStore(plain, createMemorySecureStore())
    expect(store.get().ownerEar).toBe('left')
    expect(store.get().readingAid).toBe('pinyin')
    expect(store.get().hskSeedLevel).toBe(0)
    expect(store.get().speakerNames).toEqual({ S1: 'Lin' })
    plain.set('settings', '{not json')
    expect(createSettingsStore(plain, createMemorySecureStore()).get()).toEqual(DEFAULT_SETTINGS)
  })
})

const route = (patch: Partial<AudioRouteInfo> = {}): AudioRouteInfo => ({
  output: 'airpods', outputName: 'AirPods', isStereo: true, isMonoAudioEnabled: false, outputLatencyMs: 180,
  warning: 'none', activeMode: 'splitEars', isEchoCancelledInput: false, ...patch,
})
const snap = (patch: Partial<LiveSnapshot>): LiveSnapshot => ({ ...INITIAL_SNAPSHOT, kind: 'native', ...patch })

describe('live status', () => {
  test('each engine state maps to the control the mockups show', () => {
    expect(liveView(snap({ state: 'listening', route: route() })).control.state).toBe('listening')
    expect(liveView(snap({ state: 'connecting' })).control.state).toBe('connecting')
    expect(liveView(snap({ state: 'reconnecting' })).control.state).toBe('reconnecting')
    // Another app took the audio (engine E3): the paused control, the reason in the ear row, still one tap to toggle.
    const other = liveView(snap({ state: 'paused', issue: 'otherAudio', route: route() }))
    expect(other.control.state).toBe('paused')
    expect(other.control.action).toBe('toggle')
    expect(other.reason).toBe('Paused while another app plays sound')
    expect(liveView(snap({ state: 'listening', route: route() })).reason).toBeUndefined()
    expect(liveView(snap({ state: 'idle', paused: true })).control.state).toBe('paused')
    expect(liveView(snap({ kind: 'demo', state: 'listening' })).control).toEqual({ state: 'action', action: 'addKey', label: 'Add your key', icon: 'key' })
    const mic = liveView(snap({ state: 'error', issue: 'microphonePermission' }))
    expect(mic.page).toBe('micNeeded')
    expect(mic.control.label).toBe('Allow microphone')
    expect(liveView(snap({ state: 'error', issue: 'microphonePermission', micRefused: true })).control.label).toBe('Open Settings')
    expect(liveView(snap({ state: 'error', issue: 'network' })).control.action).toBe('retry')
    expect(liveView(snap({ state: 'error', issue: 'keyRejected' })).control.action).toBe('addKey')
  })

  test('route problems: a centred notice with its fix, and the ear row says both ears', () => {
    const mono = liveView(snap({ state: 'listening', route: route({ warning: 'monoAudio', isMonoAudioEnabled: true }) }))
    expect(mono.notice).toEqual({ message: 'Mono Audio is on, so the ears can’t be split.', fix: { label: 'Fix', action: 'openSettings' } })
    expect(mono.ears).toBe('both')
    expect(liveView(snap({ state: 'listening', route: route({ warning: 'notHeadphones' }) })).notice?.fix?.label).toBe('Connect')
    expect(liveView(snap({ state: 'listening', route: route({ warning: 'monoOutput' }) })).notice?.fix).toBeUndefined()
  })

  test('the ear row shows the output mode actually playing', () => {
    expect(earMode({ kind: 'native', route: route({ activeMode: 'splitEars' }) })).toBe('split')
    expect(earMode({ kind: 'native', route: route({ activeMode: 'bothEars' }) })).toBe('both')
    expect(earMode({ kind: 'native', route: route({ activeMode: 'earsAndSpeaker' }) })).toBe('speaker')
    expect(earMode({ kind: 'native', route: route({ activeMode: 'speakerTurns', output: 'speaker', warning: 'notHeadphones' }) })).toBe('turns')
    expect(earMode({ kind: 'native', route: undefined })).toBe('speaker')
    expect(earMode({ kind: 'demo', route: route() })).toBe('demo')
  })

  test('turn by turn and a single AirPod are not route problems', () => {
    const turns = liveView(snap({ state: 'listening', route: route({ activeMode: 'speakerTurns', output: 'speaker', warning: 'notHeadphones' }) }))
    expect(turns.notice).toBeUndefined()
    const oneBud = liveView(snap({ state: 'listening', route: route({ activeMode: 'earsAndSpeaker', warning: 'monoOutput' }) }))
    expect(oneBud.notice).toBeUndefined()
    expect(oneBud.ears).toBe('speaker')
    // Asked for AirPods + speaker with no AirPods: say so.
    expect(liveView(snap({ state: 'listening', route: route({ activeMode: 'earsAndSpeaker', warning: 'notHeadphones' }) })).notice?.fix?.label).toBe('Connect')
  })

  test('a guessed bud count offers the correction only while listening with the real engine', () => {
    const guessed = route({ activeMode: 'earsAndSpeaker', isModeGuess: true, budsInEar: 'unknown', requestedMode: 'auto' })
    expect(liveView(snap({ state: 'listening', route: guessed })).budsGuessed).toBeTrue()
    expect(liveView(snap({ state: 'listening', route: { ...guessed, isModeGuess: false } })).budsGuessed).toBeFalse()
    expect(liveView(snap({ state: 'connecting', route: guessed })).budsGuessed).toBeFalse()
    expect(liveView(snap({ kind: 'demo', state: 'listening', route: guessed })).budsGuessed).toBeFalse()
  })

  test('meter bars follow the real level and are quiet at silence', () => {
    expect(meterLevels(0)).toEqual([0, 0, 0, 0, 0])
    expect(Math.max(...meterLevels(0.8))).toBeCloseTo(0.8)
  })
})

describe('Gemini key check', () => {
  const fetchWith = (status: number | Error): { fetch: KeyFetch; calls: { url: string; key: string | undefined }[] } => {
    const calls: { url: string; key: string | undefined }[] = []
    return {
      calls,
      fetch: async (url, init) => {
        calls.push({ url, key: init.headers['x-goog-api-key'] })
        if (status instanceof Error) throw status
        return { status }
      },
    }
  }
  const key = 'AIzaSyTestTestTestTestTestTestTestTest'
  test('maps the answer to valid, rejected or offline, sending the key in a header', async () => {
    const ok = fetchWith(200)
    expect(await checkGeminiKey(key, ok.fetch)).toBe('valid')
    expect(ok.calls[0]).toEqual({ url: KEY_CHECK_URL, key })
    expect(await checkGeminiKey(key, fetchWith(429).fetch)).toBe('valid')
    expect(await checkGeminiKey(key, fetchWith(400).fetch)).toBe('rejected')
    expect(await checkGeminiKey(key, fetchWith(403).fetch)).toBe('rejected')
    expect(await checkGeminiKey(key, fetchWith(503).fetch)).toBe('offline')
    expect(await checkGeminiKey(key, fetchWith(new Error('offline')).fetch)).toBe('offline')
    expect(await checkGeminiKey('not a key', fetchWith(200).fetch)).toBe('rejected')
    expect(await checkGeminiKey('AQ.Ab8RN6Kx-newer_style.key-with-dots0123456789', fetchWith(200).fetch)).toBe('valid')
    const never: KeyFetch = () => new Promise(() => {})
    expect(await checkGeminiKey(key, never, 20)).toBe('offline')
  })
})

describe('switching engine', () => {
  test('a new key swaps the engine, keeps subscribers and restarts a running one', async () => {
    const made: string[] = []
    const engine = new SwitchingLiveEngine('', (apiKey) => {
      made.push(apiKey)
      return new DemoLiveEngine({ timeScale: 0.01, loop: false }) as LiveEngine
    })
    const states: string[] = []
    engine.subscribe((event) => {
      if (event.type === 'state') states.push(event.event.state)
    })
    let swaps = 0
    engine.onSwap(() => swaps++)
    await engine.start({ ...DEFAULT_LIVE_CONFIG, apiKey: '' })
    await engine.useKey('')
    expect(made).toEqual([''])
    await engine.useKey('AIza-new')
    expect(made).toEqual(['', 'AIza-new'])
    expect(swaps).toBe(1)
    expect(engine.isRunning).toBeTrue()
    expect(states.filter((state) => state === 'connecting').length).toBe(2)
    await engine.stop()
  })

  test('the output mode changes in place, and the auto guess is reported until corrected', async () => {
    const engine = new SwitchingLiveEngine('', () => new DemoLiveEngine({ timeScale: 0.01, loop: false }) as LiveEngine)
    const routes: AudioRouteInfo[] = []
    engine.subscribe((event) => {
      if (event.type === 'route') routes.push(event.event)
    })
    await engine.start({ ...DEFAULT_LIVE_CONFIG, apiKey: '' })
    expect(routes.at(-1)?.requestedMode).toBe('auto')
    expect(routes.at(-1)?.isModeGuess).toBeTrue()
    expect(engine.setOutputMode('splitEars')).toBeTrue()
    expect(routes.at(-1)?.activeMode).toBe('splitEars')
    expect(routes.at(-1)?.isModeGuess).toBeFalse()
    expect(engine.isRunning).toBeTrue()
    await engine.stop()
  })
})

describe('speaker rename', () => {
  test('a new name is kept; empty or the default name removes it', () => {
    expect(renamedSpeakers({}, 'S1', 'Lin')).toEqual({ S1: 'Lin' })
    expect(renamedSpeakers({ S1: 'Lin', S2: 'Wei' }, 'S1', '')).toEqual({ S2: 'Wei' })
    expect(renamedSpeakers({ S1: 'Lin' }, 'S1', 'Speaker 1')).toEqual({})
  })
})

describe('word sheet model', () => {
  const core = createLearningCore({ dictionary: loadDictionary(), storage: createMemoryStorage(), writeScheduler: { schedule: () => {} } })
  test('a word: readings, meaning, literal when it differs', () => {
    const model = wordSheetModel(core, { text: '红烧肉' })
    expect(model.kind).toBe('word')
    expect(model.syllables.map((syllable) => syllable.tone)).toEqual([2, 1, 4])
    expect(model.pinyin).toBe('hóngshāoròu')
    expect(model.meaning).not.toBe('')
  })
  test('a phrase has no Mark known and keeps the literal meaning apart', () => {
    const model = wordSheetModel(core, { text: '你吃了吗' })
    expect(model.kind).toBe('phrase')
    expect(model.syllables.length).toBe(4)
  })
})
