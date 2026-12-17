import { describe, expect, test } from 'bun:test'
import {
  AUTOMATIC,
  CALL_MODE_NOTE,
  TURNS_NOTE,
  audioContext,
  audioSheet,
  audioValue,
  chooseInput,
  chooseSpot,
  choiceOfMode,
  engineAudio,
  isSupported,
  modeOfPlaces,
  parseChoice,
  spotLabel,
  type AudioChoice,
  type AudioContext,
  type InputSource,
  type Language,
  type Place,
  type RouteWithPlaces,
  type Spot,
} from '../audioRoute'
import { createSettingsStore } from '../settings'
import { createMemorySecureStore } from '../secureStore'
import type { Ear, OutputMode } from '../../live/types'

const PLACES: readonly Place[] = ['auto', 'leftEar', 'rightEar', 'bothEars', 'phone', 'none']
const INPUTS: readonly InputSource[] = ['phone', 'airpods']
const SPOTS: readonly Spot[] = ['ownBud', 'otherBud', 'buds', 'phone', 'none']
const MODES: readonly OutputMode[] = ['auto', 'earsAndSpeaker', 'splitEars', 'bothEars', 'speakerTurns']
const EARS: readonly Ear[] = ['left', 'right']

const ROUTE: RouteWithPlaces = {
  output: 'airpods', outputName: 'AirPods', isStereo: true, isMonoAudioEnabled: false, outputLatencyMs: 180,
  warning: 'none', activeMode: 'earsAndSpeaker', isEchoCancelledInput: false, speakerTier: 'simultaneous',
  budsInEar: 'one', budsConfidence: 1, requestedMode: 'earsAndSpeaker', isModeGuess: false,
}

function ctx(patch: Partial<AudioContext> = {}): AudioContext {
  return { earbuds: true, buds: 'one', airpodsMic: true, ownerEar: 'left', playing: { english: 'bothEars', chinese: 'phone' }, ...patch }
}

/** Every route the sheet can be opened on. */
const CONTEXTS: readonly AudioContext[] = EARS.flatMap((ownerEar) => [
  ctx({ ownerEar, earbuds: false, buds: 'unknown', airpodsMic: false, playing: { english: 'phone', chinese: 'phone' } }),
  ctx({ ownerEar, buds: 'unknown' }),
  ctx({ ownerEar, buds: 'one' }),
  ctx({ ownerEar, buds: 'one', airpodsMic: false }),
  ctx({ ownerEar, buds: 'two', playing: { english: ownerEar === 'left' ? 'leftEar' : 'rightEar', chinese: ownerEar === 'left' ? 'rightEar' : 'leftEar' } }),
])

const ALL_CHOICES: readonly AudioChoice[] = PLACES.flatMap((english) => PLACES.flatMap((chinese) => INPUTS.map((input) => ({ english, chinese, input }))))
const SUPPORTED = ALL_CHOICES.filter(isSupported)

const spotsOf = (choice: AudioChoice, c: AudioContext, language: Language) =>
  audioSheet(choice, c).rows.find((r) => r.language === language)!.spots.map((s) => s.spot)

describe('supported combinations (the engine contract)', () => {
  test('exactly the contract list', () => {
    const key = (c: AudioChoice) => `${c.english}/${c.chinese}/${c.input}`
    const expected = new Set<string>(['auto/auto/phone'])
    const ears: Place[] = ['leftEar', 'rightEar', 'bothEars']
    for (const e of ears) {
      expected.add(`${e}/phone/phone`)
      expected.add(`phone/${e}/phone`)
    }
    expected.add('leftEar/rightEar/phone')
    expected.add('rightEar/leftEar/phone')
    expected.add('bothEars/bothEars/phone')
    expected.add('phone/phone/phone')
    for (const p of ['leftEar', 'rightEar', 'bothEars', 'phone', 'none'] as Place[]) {
      expected.add(`none/${p}/phone`)
      expected.add(`${p}/none/phone`)
    }
    for (const e of ['bothEars', 'none'] as Place[]) for (const z of ['bothEars', 'none'] as Place[]) expected.add(`${e}/${z}/airpods`)
    expect(new Set(SUPPORTED.map(key))).toEqual(expected)
  })

  test('Automatic is both places auto with the phone microphone, nothing else', () => {
    expect(isSupported({ english: 'auto', chinese: 'phone', input: 'phone' })).toBe(false)
    expect(isSupported({ english: 'auto', chinese: 'auto', input: 'airpods' })).toBe(false)
  })
})

describe('every tap gives a supported choice', () => {
  for (const c of CONTEXTS) {
    test(`${c.ownerEar} ear, ${c.earbuds ? `${c.buds} bud(s)${c.airpodsMic ? '' : ', no AirPod mic'}` : 'no earbuds'}`, () => {
      for (const choice of SUPPORTED) {
        for (const language of ['english', 'chinese'] as const) {
          for (const spot of spotsOf(choice, c, language)) {
            const { choice: next } = chooseSpot(choice, language, spot, c)
            expect({ choice, language, spot, ok: isSupported(next) }).toEqual({ choice, language, spot, ok: true })
            // What was tapped is what the row shows next (on the route the tap implies).
            const after = chooseSpot(choice, language, spot, c).twoBuds ? { ...c, buds: 'two' as const } : c
            expect(audioSheet(next, after).rows.find((r) => r.language === language)!.selected).toBe(spot)
          }
        }
        for (const input of INPUTS) expect(isSupported(chooseInput(choice, input, c))).toBe(true)
      }
    })
  }
})

describe('what each row offers (design B)', () => {
  const auto = AUTOMATIC
  test('one AirPod: English in the owner bud, the phone, no sound; 中文 the unseen second bud, the phone, no sound', () => {
    const sheet = audioSheet(auto, ctx({ buds: 'one' }))
    expect(sheet.rows[0].spots.map((s) => s.spot)).toEqual(['ownBud', 'phone', 'none'])
    expect(sheet.rows[1].spots).toEqual([{ spot: 'otherBud', unseen: true }, { spot: 'phone', unseen: false }, { spot: 'none', unseen: false }])
    expect(sheet.rows[0].selected).toBe('ownBud')
    expect(sheet.rows[1].selected).toBe('phone')
    expect(sheet.automatic).toBe(true)
    expect(sheet.inputs).toEqual({ options: ['phone', 'airpods'], selected: 'phone', airpodLabel: 'AirPod' })
    expect(sheet.note).toBeUndefined()
  })

  test('two AirPods: each row has its own bud and both buds', () => {
    const two = ctx({ buds: 'two', playing: { english: 'leftEar', chinese: 'rightEar' } })
    const sheet = audioSheet(auto, two)
    expect(sheet.rows[0].spots.map((s) => s.spot)).toEqual(['ownBud', 'buds', 'phone', 'none'])
    expect(sheet.rows[1].spots.map((s) => s.spot)).toEqual(['otherBud', 'buds', 'phone', 'none'])
    expect(sheet.rows[1].spots.every((s) => !s.unseen)).toBe(true)
    expect([sheet.rows[0].selected, sheet.rows[1].selected]).toEqual(['ownBud', 'otherBud'])
    expect(sheet.inputs?.airpodLabel).toBe('AirPods')
  })

  test('no AirPods: the phone and no sound, in turn, no microphone choice', () => {
    const none = ctx({ earbuds: false, airpodsMic: false, playing: { english: 'phone', chinese: 'phone' } })
    const sheet = audioSheet(auto, none)
    expect(sheet.rows.map((r) => r.spots.map((s) => s.spot))).toEqual([['phone', 'none'], ['phone', 'none']])
    expect(sheet.note).toBe(TURNS_NOTE)
    expect(sheet.inputs).toBeUndefined()
  })

  test('中文 silent: its row selects no sound and Automatic can be handed back', () => {
    const sheet = audioSheet({ english: 'bothEars', chinese: 'none', input: 'phone' }, ctx())
    expect(sheet.rows[1].selected).toBe('none')
    expect(sheet.automatic).toBe(false)
  })

  test('AirPod microphone: no phone place; English in the bud or quiet, 中文 quiet; the call-mode line', () => {
    const choice = chooseInput(AUTOMATIC, 'airpods', ctx())
    expect(choice).toEqual({ english: 'bothEars', chinese: 'none', input: 'airpods' })
    const sheet = audioSheet(choice, ctx())
    expect(sheet.rows[0].spots.map((s) => s.spot)).toEqual(['ownBud', 'none'])
    expect(sheet.rows[1].spots.map((s) => s.spot)).toEqual(['none'])
    expect(sheet.note).toBe(CALL_MODE_NOTE)
    expect(sheet.inputs?.selected).toBe('airpods')
  })

  test('the AirPod microphone row only when the AirPods are connected', () => {
    expect(audioSheet(AUTOMATIC, ctx({ airpodsMic: false })).inputs).toBeUndefined()
    // Chosen, then the AirPods leave: the phone microphone listens and nothing says call mode.
    const sheet = audioSheet({ english: 'bothEars', chinese: 'none', input: 'airpods' }, ctx({ earbuds: false, airpodsMic: false, playing: { english: 'phone', chinese: 'none' } }))
    expect(sheet.note).toBeUndefined()
    expect(sheet.rows[0].selected).toBe('phone')
  })

  test('every row draws what plays, even a place it would not offer now', () => {
    for (const c of CONTEXTS) {
      for (const choice of SUPPORTED) {
        for (const row of audioSheet(choice, c).rows) expect(row.spots.map((s) => s.spot)).toContain(row.selected)
      }
    }
  })
})

describe('choosing', () => {
  test('中文 on its unseen bud says both are in: one AirPod each', () => {
    const r = chooseSpot(AUTOMATIC, 'chinese', 'otherBud', ctx({ buds: 'unknown' }))
    expect(r).toEqual({ choice: { english: 'leftEar', chinese: 'rightEar', input: 'phone' }, twoBuds: true })
    expect(chooseSpot(AUTOMATIC, 'chinese', 'otherBud', ctx({ buds: 'unknown', ownerEar: 'right' })).choice).toEqual({ english: 'rightEar', chinese: 'leftEar', input: 'phone' })
  })

  test('English on the phone with 中文 on the phone: both in turn', () => {
    expect(chooseSpot(AUTOMATIC, 'english', 'phone', ctx()).choice).toEqual({ english: 'phone', chinese: 'phone', input: 'phone' })
  })

  test('both buds for English moves 中文 off its single bud to the phone', () => {
    const split = { english: 'leftEar', chinese: 'rightEar', input: 'phone' } as const
    expect(chooseSpot(split, 'english', 'buds', ctx({ buds: 'two' })).choice).toEqual({ english: 'bothEars', chinese: 'phone', input: 'phone' })
  })

  test('the owner bud for English moves 中文 from both buds to the other bud', () => {
    const both = { english: 'bothEars', chinese: 'bothEars', input: 'phone' } as const
    expect(chooseSpot(both, 'english', 'ownBud', ctx({ buds: 'two' })).choice).toEqual({ english: 'leftEar', chinese: 'rightEar', input: 'phone' })
  })

  test('no sound for one language keeps the other where it plays', () => {
    expect(chooseSpot(AUTOMATIC, 'chinese', 'none', ctx()).choice).toEqual({ english: 'bothEars', chinese: 'none', input: 'phone' })
    expect(chooseSpot(AUTOMATIC, 'english', 'none', ctx()).choice).toEqual({ english: 'none', chinese: 'phone', input: 'phone' })
  })

  test('back to the phone microphone keeps the places', () => {
    const call = { english: 'bothEars', chinese: 'none', input: 'airpods' } as const
    expect(chooseInput(call, 'phone', ctx())).toEqual({ english: 'bothEars', chinese: 'none', input: 'phone' })
  })

  test('AirPods microphone with two buds keeps 中文 in the buds when it was there', () => {
    const split = { english: 'leftEar', chinese: 'rightEar', input: 'phone' } as const
    expect(chooseInput(split, 'airpods', ctx({ buds: 'two' }))).toEqual({ english: 'bothEars', chinese: 'bothEars', input: 'airpods' })
  })
})

describe('the engine config and the stored setting', () => {
  test('a mode round-trips through its places, for either ear', () => {
    for (const ear of EARS) for (const mode of MODES) expect(modeOfPlaces(choiceOfMode(mode, ear), ear)).toBe(mode)
  })

  test('engine fields: places, input, and the exact mode when there is one', () => {
    expect(engineAudio(AUTOMATIC, 'left')).toEqual({ englishPlace: 'auto', chinesePlace: 'auto', inputSource: 'phone', outputMode: 'auto', exact: true })
    expect(engineAudio({ english: 'bothEars', chinese: 'phone', input: 'phone' }, 'left').outputMode).toBe('earsAndSpeaker')
    const silent = engineAudio({ english: 'bothEars', chinese: 'none', input: 'phone' }, 'left')
    expect([silent.outputMode, silent.exact, silent.chinesePlace]).toEqual(['auto', false, 'none'])
    expect(engineAudio({ english: 'bothEars', chinese: 'none', input: 'airpods' }, 'left').inputSource).toBe('airpods')
    // The owner's ear decides which split is a mode.
    expect(modeOfPlaces({ english: 'rightEar', chinese: 'leftEar', input: 'phone' }, 'left')).toBeUndefined()
    expect(modeOfPlaces({ english: 'rightEar', chinese: 'leftEar', input: 'phone' }, 'right')).toBe('splitEars')
  })

  test('a damaged or unsupported stored choice reads as Automatic; a missing one as undefined', () => {
    expect(parseChoice('phone', 'leftEar', 'phone')).toEqual({ english: 'phone', chinese: 'leftEar', input: 'phone' })
    expect(parseChoice('leftEar', 'leftEar', 'phone')).toEqual(AUTOMATIC)
    expect(parseChoice('bothEars', 'phone', 'airpods')).toEqual(AUTOMATIC)
    expect(parseChoice('loud', 'phone', 'phone')).toBeUndefined()
    expect(parseChoice(undefined, undefined, undefined)).toBeUndefined()
  })

  test('settings saved before places migrate from the stored output mode and ear', () => {
    const cases: [object, AudioChoice, OutputMode][] = [
      [{}, AUTOMATIC, 'auto'],
      [{ outputMode: 'earsAndSpeaker' }, { english: 'bothEars', chinese: 'phone', input: 'phone' }, 'earsAndSpeaker'],
      [{ outputMode: 'split', ownerEar: 'right' }, { english: 'rightEar', chinese: 'leftEar', input: 'phone' }, 'splitEars'],
      [{ outputMode: 'bothEars' }, { english: 'bothEars', chinese: 'bothEars', input: 'phone' }, 'bothEars'],
      [{ outputMode: 'speakerTurns' }, { english: 'phone', chinese: 'phone', input: 'phone' }, 'speakerTurns'],
      [{ outputMode: 'earsAndSpeaker', englishPlace: 'none', chinesePlace: 'phone', inputSource: 'phone' }, { english: 'none', chinese: 'phone', input: 'phone' }, 'auto'],
    ]
    for (const [stored, choice, mode] of cases) {
      const map = new Map([['settings', JSON.stringify(stored)]])
      const s = createSettingsStore({ getString: (k) => map.get(k), set: (k, v) => void map.set(k, v) }, createMemorySecureStore()).get()
      expect({ stored, choice: { english: s.englishPlace, chinese: s.chinesePlace, input: s.inputSource }, mode: s.outputMode }).toEqual({ stored, choice, mode })
    }
  })

  test('older callers: a new output mode sets its places; a new ear mirrors the bud places', () => {
    const map = new Map<string, string>()
    const store = createSettingsStore({ getString: (k) => map.get(k), set: (k, v) => void map.set(k, v) }, createMemorySecureStore())
    store.set({ outputMode: 'splitEars' })
    expect([store.get().englishPlace, store.get().chinesePlace]).toEqual(['leftEar', 'rightEar'])
    store.set({ ownerEar: 'right' })
    expect([store.get().englishPlace, store.get().chinesePlace, store.get().outputMode]).toEqual(['rightEar', 'leftEar', 'splitEars'])
  })
})

describe('the route event', () => {
  test('the engine fields win; an older route falls back to its mode', () => {
    expect(audioContext(ROUTE, 'left')).toEqual({ earbuds: true, buds: 'one', airpodsMic: true, ownerEar: 'left', playing: { english: 'bothEars', chinese: 'phone' } })
    const turns: RouteWithPlaces = { ...ROUTE, output: 'speaker', warning: 'notHeadphones', activeMode: 'speakerTurns', budsInEar: 'none' }
    expect(audioContext(turns, 'left').earbuds).toBe(false)
    // The engine says the AirPods are connected while the speaker plays (the "AirPods aren't connected" bug).
    const told = audioContext({ ...turns, earbudsConnected: true, airpodsMicAvailable: true, englishPlaying: 'phone', chinesePlaying: 'none' }, 'left')
    expect(told).toMatchObject({ earbuds: true, airpodsMic: true, playing: { english: 'phone', chinese: 'none' } })
    expect(audioContext({ ...ROUTE, budsInEar: 'unknown' }, 'left').buds).toBe('unknown')
  })

  test('without a route: the usual setup, nothing connected', () => {
    expect(audioContext(undefined, 'left')).toMatchObject({ earbuds: false, playing: { english: 'bothEars', chinese: 'phone' } })
  })
})

describe('blocked', () => {
  test("a phone that can't play the AirPods and its speaker together says why, only where it matters", () => {
    const refused = audioContext({ ...ROUTE, warning: 'dualOutputUnavailable', speakerTier: 'unavailable', speakerTierDetail: 'this phone would not switch to its speaker' }, 'left')
    expect(audioSheet({ english: 'bothEars', chinese: 'phone', input: 'phone' }, refused).note).toBe('This phone would not switch to its speaker.')
    expect(audioSheet(AUTOMATIC, refused).note).toBe('This phone would not switch to its speaker.')
    expect(audioSheet({ english: 'bothEars', chinese: 'none', input: 'phone' }, refused).note).toBeUndefined()
    const plain = audioContext({ ...ROUTE, warning: 'dualOutputUnavailable' }, 'left')
    expect(plain.speakerBlocked).toBe('This iPhone can’t play the AirPods and its speaker together.')
  })
})

describe('the Live notice', () => {
  test("no \"AirPods aren't connected\" while the engine says they are", async () => {
    const { liveView, INITIAL_SNAPSHOT } = await import('../liveStatus')
    const route: RouteWithPlaces = { ...ROUTE, output: 'speaker', warning: 'notHeadphones', activeMode: 'earsAndSpeaker' }
    const base = { ...INITIAL_SNAPSHOT, kind: 'native' as const, state: 'listening' as const }
    expect(liveView({ ...base, route }).notice?.message).toBe('AirPods aren’t connected.')
    expect(liveView({ ...base, route: { ...route, earbudsConnected: true } as RouteWithPlaces }).notice).toBeUndefined()
  })
})

describe('words', () => {
  test('VoiceOver labels', () => {
    expect(spotLabel('english', 'ownBud')).toBe('English, plays in your AirPod')
    expect(spotLabel('chinese', 'none')).toBe('Chinese, no sound')
    expect(spotLabel('chinese', 'phone')).toBe('Chinese, plays from the iPhone')
    for (const s of SPOTS) expect(spotLabel('english', s).length).toBeGreaterThan(9)
  })

  test('the Settings value', () => {
    expect(audioValue(AUTOMATIC)).toBe('Automatic')
    expect(audioValue({ english: 'bothEars', chinese: 'none', input: 'phone' })).toBe('AirPods, off')
    expect(audioValue({ english: 'leftEar', chinese: 'phone', input: 'phone' })).toBe('AirPod, iPhone')
  })
})

describe('applying a choice while listening', () => {
  test('setPlaces applies in place and a new key restarts with the same places', async () => {
    const { SwitchingLiveEngine } = await import('../switchingEngine')
    const { DEFAULT_LIVE_CONFIG } = await import('../../live/types')
    const started: object[] = []
    const placed: string[] = []
    const fake = () => ({
      kind: 'native' as const,
      start: async (config: object) => void started.push(config),
      stop: async () => {},
      subscribe: () => () => {},
      saveClip: async () => '',
      getLatencySummary: () => { throw new Error('unused') },
      getRoute: () => ROUTE,
      requestMicrophonePermission: async () => true,
      setPlaces: (en: Place, zh: Place, input: InputSource) => void placed.push(`${en}/${zh}/${input}`),
    })
    const engine = new SwitchingLiveEngine('k1', fake as never)
    await engine.start({ ...DEFAULT_LIVE_CONFIG, apiKey: 'k1' })
    expect(engine.setPlaces('bothEars', 'none', 'airpods')).toBe(true)
    expect(placed).toEqual(['bothEars/none/airpods'])
    await engine.useKey('k2')
    expect(started[1]).toMatchObject({ apiKey: 'k2', englishPlace: 'bothEars', chinesePlace: 'none', inputSource: 'airpods' })
  })
})
