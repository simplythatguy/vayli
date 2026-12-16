// Development fixtures: every state in the History and Settings mockups, reachable on the simulator
// without a real conversation. Push any History or Settings route with `{ devState: '<name>' }`
// (only in __DEV__ builds), e.g. navigation.push('History', { devState: 'populated' }).
//
// The fixture runs the real code paths: a real learning core on memory storage, a real settings store,
// a real History store. Only the engine is a stub (fixed latency numbers and audio route).

import { createVoices, fixtureVoiceBook, type VoicesFixture } from '../../app/voices'
import { createCalmStandIn } from '../../app/calm'
import { createSettingsStore, type Settings } from '../../app/settings'
import { createMemorySecureStore } from '../../app/secureStore'
import { createStubSpeech } from '../../app/speech'
import { createLearningCore, createMemoryStorage, loadDictionary, type LearningCore } from '../../core'
import type { AudioRouteInfo, LatencySummary } from '../../live/types'
import type { DataDeps, EngineLike } from './deps'
import { createHistoryStore, type ClipFiles } from './store'

export type DevState =
  // History
  | 'populated'
  | 'empty'
  | 'search'
  | 'searchNoResults'
  // Settings
  | 'noKey'
  | 'keyChecking'
  | 'keyRejected'
  | 'keyOffline'
  | 'keyNoClipboard'
  | 'deleteConfirm'
  | 'clipsDeleted'
  | 'latencyEmpty'
  | 'routeMono'
  | 'routeSpeakerRefused'
  | 'routeSpeakerSwitching'
  | 'routeAutoGuess'
  | 'twoBuds'
  | 'noHeadphones'
  // Speaker recognition (Settings › Speakers, Data): nothing learned, one voice not yet confirmed, voices known but
  // not the owner, the owner known too.
  | 'voicesUnknown'
  | 'voicesProvisional'
  | 'voicesConfirmed'
  | 'voicesOwner'

export function isDevState(value: unknown): value is DevState {
  return typeof value === 'string' && value.length > 0
}

const MIN = 60_000

interface FixtureLine {
  readonly speaker: string
  readonly zh: string
  readonly en: string
  readonly clip?: boolean
}

function at(daysAgo: number, hour: number, minute: number, base: number): number {
  const d = new Date(base)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - daysAgo, hour, minute).getTime()
}

/** The conversations from history-01 … history-03. */
function conversations(base: number): { start: number; lines: FixtureLine[]; gapMin: number }[] {
  return [
    {
      start: at(5, 20, 14, base),
      gapMin: 1,
      lines: [
        { speaker: 'S2', zh: '快递到了，在门口。', en: 'The delivery is here, at the door.' },
        { speaker: 'S2', zh: '我去买牛奶。', en: "I'm going to buy milk." },
      ],
    },
    {
      start: at(1, 19, 30, base),
      gapMin: 3,
      lines: [
        { speaker: 'S1', zh: '你今天晚上在家吃饭吗？', en: 'Are you eating at home tonight?' },
        { speaker: 'owner', zh: '在家，谢谢。', en: "Yes, I'll be home. Thanks." },
        { speaker: 'S1', zh: '好的，我做饭。', en: "Okay, I'll cook." },
      ],
    },
    {
      start: at(1, 22, 5, base),
      gapMin: 6,
      lines: [
        { speaker: 'S1', zh: '周末我们一起打扫一下厨房吧', en: "Let's clean the kitchen together this weekend" },
        { speaker: 'owner', zh: '好啊，星期六早上可以吗？', en: 'Sure, is Saturday morning okay?' },
        { speaker: 'S1', zh: '可以，地板真的有点脏了。', en: 'Yes, the floor really is a bit dirty.' },
      ],
    },
    {
      start: at(0, 8, 12, base),
      gapMin: 1,
      lines: [
        { speaker: 'S1', zh: '早上好，你要喝咖啡吗？', en: 'Good morning, do you want coffee?' },
        { speaker: 'S1', zh: '你要牛奶还是咖啡？', en: 'Do you want milk or coffee?', clip: true },
        { speaker: 'owner', zh: '咖啡，谢谢。', en: 'Coffee, thanks.' },
      ],
    },
    {
      start: at(0, 21, 40, base),
      gapMin: 2,
      lines: [
        { speaker: 'S2', zh: '冰箱里的牛奶是谁的？', en: 'Whose milk is in the fridge?', clip: true },
        { speaker: 'S1', zh: '你今天晚上在家吃饭吗？', en: 'Are you eating at home tonight?' },
        { speaker: 'S1', zh: '我做了红烧肉，做多了。', en: 'I made braised pork, and made too much.', clip: true },
        { speaker: 'owner', zh: '好啊，我想吃一点。谢谢！', en: "Sure, I'd love some. Thank you!" },
        { speaker: 'S2', zh: '冰箱里的牛奶是谁的？明天我去买。', en: "Whose milk is in the fridge? I'll buy some tomorrow." },
      ],
    },
  ]
}

const KNOWN = ['你', '今天', '吃饭', '我', '做', '好', '想', '吃', '是', '早上', '要', '喝', '谢谢', '可以', '里', '去', '买', '我们', '一起']
const PRACTISING = ['在家', '一点', '谁', '多', '咖啡']

function fixtureCore(base: number, withHistory: boolean): LearningCore {
  const core = createLearningCore({ dictionary: loadDictionary(), storage: createMemoryStorage(), now: () => base })
  for (const w of KNOWN) core.markKnown(w)
  for (const w of PRACTISING) core.practise(w)
  if (!withHistory) return core
  let n = 0
  for (const c of conversations(base)) {
    c.lines.forEach((line, i) => {
      const time = c.start + i * c.gapMin * MIN
      const owner = line.speaker === 'owner'
      core.finalizeUtterance({
        id: `fx${++n}`,
        time,
        speaker: line.speaker,
        language: owner ? 'en' : 'zh',
        text: owner ? line.en : line.zh,
        translation: owner ? line.zh : line.en,
        ...(line.clip === true ? { audioPath: `clips/fx${n}.wav` } : {}),
      })
    })
  }
  return core
}

const SUMMARY: LatencySummary = {
  samples: 42,
  capture: { p50: 110, p95: 160 },
  model: { p50: 380, p95: 720 },
  playout: { p50: 130, p95: 190 },
  lag: { p50: 620, p95: 1040 },
  playback: {
    minutes: 18, underruns: 7, underrunsPerMinute: 0.39, jitterUnderruns: 5, gapMsTotal: 1900,
    lateChunks: 3, droppedSilentChunks: 0, stretchedChunks: 2, cushionMs: 120, schedulerLateMaxMs: 8,
  },
}

const EMPTY_SUMMARY: LatencySummary = {
  samples: 0,
  capture: { p50: 0, p95: 0 },
  model: { p50: 0, p95: 0 },
  playout: { p50: 0, p95: 0 },
  lag: { p50: 0, p95: 0 },
  playback: {
    minutes: 0, underruns: 0, underrunsPerMinute: 0, jitterUnderruns: 0, gapMsTotal: 0,
    lateChunks: 0, droppedSilentChunks: 0, stretchedChunks: 0, cushionMs: 0, schedulerLateMaxMs: 0,
  },
}

function route(state: DevState): AudioRouteInfo {
  const ok: AudioRouteInfo = {
    output: 'airpods', outputName: 'AirPods Pro', isStereo: true, isMonoAudioEnabled: false,
    outputLatencyMs: 180, warning: 'none', activeMode: 'splitEars', isEchoCancelledInput: false,
  }
  if (state === 'routeMono') return { ...ok, isMonoAudioEnabled: true, warning: 'monoAudio' }
  if (state === 'routeSpeakerRefused') {
    return {
      ...ok,
      warning: 'dualOutputUnavailable',
      activeMode: 'splitEars',
      speakerTier: 'unavailable',
      speakerTierDetail: 'This phone would not switch to its speaker (route refused): English plays in the earbud; Chinese is captions only',
    }
  }
  if (state === 'routeSpeakerSwitching') {
    return {
      ...ok,
      activeMode: 'earsAndSpeaker',
      speakerTier: 'switching',
      speakerTierDetail: 'iOS 26.2 is needed to play to the earbud and the speaker together, so the sound switches between them',
    }
  }
  if (state === 'routeAutoGuess') {
    return {
      ...ok,
      activeMode: 'earsAndSpeaker',
      speakerTier: 'simultaneous',
      budsInEar: 'one',
      budsConfidence: 0.5,
      requestedMode: 'auto',
      isModeGuess: true,
      modeReason: 'AirPods connected; how many are in is unknown, so one is assumed',
    }
  }
  if (state === 'noHeadphones') return { ...ok, output: 'speaker', outputName: 'Speaker', warning: 'notHeadphones' }
  return ok
}

function fixtureEngine(state: DevState): EngineLike {
  return {
    // Stands for the real engine: Settings shows measurements only from it.
    kind: 'native',
    subscribe: () => () => {},
    getLatencySummary: () => (state === 'latencyEmpty' ? EMPTY_SUMMARY : SUMMARY),
    getRoute: () => route(state),
  }
}

const fixtureClips: ClipFiles = {
  sizeOf: (paths) => Promise.resolve(paths.length * 1_400_000),
  remove: () => Promise.resolve(),
}

const VOICE_STAGES: Partial<Record<DevState, VoicesFixture>> = {
  voicesUnknown: 'unknown',
  voicesProvisional: 'provisional',
  voicesConfirmed: 'confirmed',
  voicesOwner: 'owner',
}

/** Fresh fixture dependencies for one dev state. */
export function createFixtureDeps(state: DevState): DataDeps {
  const base = Date.now()
  const map = new Map<string, string>()
  const secure = createMemorySecureStore()
  const settings = createSettingsStore({ getString: (k) => map.get(k), set: (k, v) => void map.set(k, v) }, secure)
  const patch: Partial<Settings> = {
    apiKey: state === 'noKey' ? '' : 'AIzaSyD4-fixture-not-a-real-key-07Qx',
    speakerNames: { S1: 'Lin' },
    hskSeedLevel: 2,
    readingAid: 'soundItOut',
    outputMode:
      state === 'routeSpeakerRefused' || state === 'routeSpeakerSwitching' ? 'earsAndSpeaker' : state === 'routeMono' ? 'splitEars' : 'auto',
    firstRunDone: true,
  }
  settings.set(patch)
  const core = fixtureCore(base, state !== 'empty')
  const historyMap = new Map<string, string>()
  const history = createHistoryStore({
    log: core.log,
    storage: { getString: (k) => historyMap.get(k), set: (k, v) => void historyMap.set(k, v) },
    now: () => base,
  })
  return {
    core,
    history,
    settings,
    engine: fixtureEngine(state),
    speech: createStubSpeech(),
    clipFiles: fixtureClips,
    calm: createCalmStandIn(core, () => 2),
    buds: { twoSeen: () => state === 'twoBuds', note: () => {} },
    voices: createVoices(VOICE_STAGES[state] === undefined ? undefined : fixtureVoiceBook(VOICE_STAGES[state]!, base)),
    now: () => base,
  }
}

