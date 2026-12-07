// Development fixtures: one per Live / word-sheet mockup (calm transcript), so every state can be screenshotted
// on the simulator without people talking. Open with route params `{ fixture: 'live-14-pause' }` (see
// src/app/devLaunch.ts). Each fixture is a LiveSession that never listens: a real LiveFeed fed with scripted
// transcript events on its own memory learning core (nothing touches the owner's data), and fixed engine state.
//
// The conversation and word states are the mockups' (docs/design/mockups/build.mjs, `CONVO`). The spotlight is
// preset per turn to the word the mockup marks, so a screenshot matches its mockup; the real rule is the learning
// core's (src/app/calm.ts, tested in src/app/__tests__).
import { LiveFeed } from '../../app/liveFeed'
import type { CalmCore, ReadingStage } from '../../app/calm'
import type { Activity, EarActivity, LiveSession, Store, SuggestionData } from '../../app/liveSession'
import { INITIAL_SNAPSHOT, liveView, type LiveSnapshot } from '../../app/liveStatus'
import { staticLineWords } from '../../app/lineWords'
import { createLearningCore, createMemoryStorage, loadDictionary, type LearningCore } from '../../core'
import type { AudioRouteInfo, LiveEvent } from '../../live/types'
import type { ReadingAid } from '../../theme/tokens'

export const LIVE_FIXTURES = [
  'live-01-listening-empty',
  'live-02-connecting',
  'live-03-speaking',
  'live-04-both-ears',
  'live-05-reconnecting',
  'live-06-paused',
  'live-07-demo-no-key',
  'live-08-route-problem',
  'live-09-mic-permission',
  'live-10-suggestion',
  'live-11-menu-open',
  'live-12-scrolled-back',
  'live-13-reading-aid-both',
  'live-14-pause',
  'live-15-hold-word',
  'live-16-table',
  'live-17-intermediate',
  'live-18-turn-by-turn',
  'live-19-airpod-and-speaker',
  'live-20-buds-guess',
  'sheet-01-word',
  'sheet-02-word-saved',
] as const
export type LiveFixtureName = (typeof LIVE_FIXTURES)[number]

export function isLiveFixture(name: unknown): name is LiveFixtureName {
  return typeof name === 'string' && (LIVE_FIXTURES as readonly string[]).includes(name)
}

type Level = 'beginner' | 'intermediate'

// Word states by level, from the mockups (`cw(text, pinyin, beginner, intermediate)`); anything unlisted is New.
const STATES: Readonly<Record<Level, { known: readonly string[]; heard: readonly string[]; practising: readonly string[] }>> = {
  beginner: {
    known: ['我', '你'],
    heard: ['今天', '吃饭', '吃', '好啊', '牛奶', '是', '喝'],
    practising: ['谢谢'],
  },
  intermediate: {
    known: ['我', '你', '今天', '在家', '吃饭', '做了', '做', '多了', '吃', '好啊', '想', '谢谢', '里', '牛奶', '是', '谁', '如果', '要', '明天', '就', '喝', '喝完', '对'],
    heard: ['没人', '要是'],
    practising: ['晚上', '要不要', '一点', '冰箱', '快', '的话'],
  },
}

/** The word each roommate turn's spotlight falls on in the mockups, with its meaning there. */
const SPOTLIGHT: Readonly<Record<Level, Readonly<Record<string, string>>>> = {
  beginner: { 在家: 'at home', 一点: 'a little', 牛奶: 'milk' },
  intermediate: { 红烧肉: 'braised pork', 过期: 'expire' },
}

/**
 * A learning core on memory storage with the mockups' word states. Fixtures use it instead of the app's core,
 * so screenshots never write to the owner's real learning data.
 */
export function createFixtureCore(level: Level = 'beginner'): LearningCore {
  const core = createLearningCore({ dictionary: loadDictionary(), storage: createMemoryStorage() })
  const states = STATES[level]
  for (const word of states.known) core.markKnown(word)
  for (const word of states.practising) core.practise(word)
  // Heard = heard in 3 separate final utterances.
  for (let i = 0; i < 3; i++) {
    core.finalizeUtterance({ id: `fixture-heard-${i}`, time: Date.now() - 86_400_000, speaker: 'S1', language: 'zh', text: states.heard.join('，') })
  }
  return core
}

/** The spotlight the mockups show, the meanings they use, and the stage for the level. */
function fixtureCalm(level: Level): CalmCore {
  const spots = SPOTLIGHT[level]
  const stage: ReadingStage = level === 'intermediate' ? 'reading' : 'beginner'
  return {
    spotlightFor: (words, already) => words.find((w) => spots[w.text] !== undefined && !already.has(w.text)),
    meaningIn: (word) => spots[word.text] ?? word.gloss,
    readingStage: () => stage,
  }
}

/** What the screen does on top of the session for a fixture. */
export interface FixtureScreen {
  readonly readingAid?: ReadingAid
  readonly menuOpen?: boolean
  readonly scrolledBack?: boolean
  /** Opens the word sheet on this word of the conversation. */
  readonly sheetWord?: string
  /** The sheet shows the saved state (the word is not really saved). */
  readonly sheetSaved?: boolean
  /** Holds this word: its peek opens (live-15). */
  readonly holdWord?: string
  /** The phone lies flat: table size (live-16). */
  readonly table?: boolean
  /** The ear row shows (the route just changed). */
  readonly earRow?: boolean
}

interface Line {
  readonly side: 'owner' | 'roommate'
  readonly zh: string
  readonly en: string
  /** How much of the Chinese and English has arrived, when the turn is still being spoken. */
  readonly partial?: { readonly zh: number; readonly en: number }
  /** Its pause has come: the spotlight's gloss shows. */
  readonly gloss?: boolean
}

const DINNER: Line = { side: 'roommate', zh: '你今天晚上在家吃饭吗？', en: 'Are you eating at home tonight?', gloss: true }
const YES: Line = { side: 'owner', zh: '对，我在家。', en: 'Yes, I am.' }
const PORK: Line = { side: 'roommate', zh: '我做了红烧肉，做多了，你要不要吃一点？', en: 'I made braised pork and made too much. Do you want some?', gloss: true }
const YOU: Line = { side: 'owner', zh: '好啊，我想吃一点。谢谢！', en: 'Sure, I’d love some. Thank you!' }
const MILK_ZH = '冰箱里的牛奶是谁的？快过期了。如果没人要，我明天就扔了。你要是喝的话，今天晚上喝完吧。'
const MILK_EN = 'Whose milk is in the fridge? It’s about to expire. If nobody wants it, I’ll throw it out tomorrow. If it’s yours, finish it tonight.'
const MILK: Line = { side: 'roommate', zh: MILK_ZH, en: MILK_EN, gloss: true }
/** Lin still talking: the last sentence half heard, its English behind. */
const MILK_SPEAKING: Line = { side: 'roommate', zh: MILK_ZH, en: MILK_EN, partial: { zh: 34, en: 104 } }

const PAUSE: readonly Line[] = [PORK, YOU, MILK]

const ROUTE_OK: AudioRouteInfo = {
  output: 'airpods', outputName: 'AirPods', isStereo: true, isMonoAudioEnabled: false, outputLatencyMs: 180,
  warning: 'none', activeMode: 'earsAndSpeaker', isEchoCancelledInput: false, speakerTier: 'simultaneous',
  budsInEar: 'one', budsConfidence: 1, requestedMode: 'earsAndSpeaker', isModeGuess: false,
}
/** No AirPods: both translations from the phone, each after its speaker finishes (auto picked it). */
const ROUTE_TURNS: AudioRouteInfo = {
  ...ROUTE_OK, output: 'speaker', outputName: 'Speaker', outputLatencyMs: 20, warning: 'notHeadphones', activeMode: 'speakerTurns',
  speakerTier: 'off', budsInEar: 'none', requestedMode: 'auto',
}

function fixedStore<T>(value: T): Store<T> {
  return { get: () => value, subscribe: () => () => {} }
}

function feedOf(core: LearningCore, calm: CalmCore, lines: readonly Line[]): LiveFeed {
  const feed = new LiveFeed({ core, calm, speakerName: () => 'Lin', shouldLog: () => false })
  lines.forEach((line, i) => {
    const id = `fixture-${i + 1}`
    const zhRole = line.side === 'roommate' ? 'source' : 'translation'
    const enRole = line.side === 'roommate' ? 'translation' : 'source'
    const isFinal = line.partial === undefined
    const zh = line.partial === undefined ? line.zh : line.zh.slice(0, line.partial.zh)
    const en = line.partial === undefined ? line.en : line.en.slice(0, line.partial.en)
    const send = (role: 'source' | 'translation', text: string, language: string) => {
      const event: LiveEvent = {
        type: 'transcript',
        event: { utteranceId: id, role, session: language === 'en' ? 'en' : 'zh-Hans', language, text, isFinal, timestampMs: 1000, speechStartMs: 0 },
      }
      feed.handle(event)
    }
    send(zhRole, zh, 'zh-Hans')
    send(enRole, en, 'en')
    if (line.gloss === true) feed.revealGloss(id)
  })
  return feed
}

export function createFixtureSession(name: LiveFixtureName): { session: LiveSession; screen: FixtureScreen; core: LearningCore } {
  let snapshot: LiveSnapshot = { ...INITIAL_SNAPSHOT, kind: 'native', state: 'listening', route: ROUTE_OK }
  let lines: readonly Line[] = PAUSE
  let ears: EarActivity = { english: false, chinese: false }
  let level = 0
  let suggestion: SuggestionData | undefined
  let screen: FixtureScreen = {}
  let learner: Level = 'beginner'
  // A conversation is going on in every state but the empty screen and paused (the Learn count shows then).
  let activity: Activity = { silent: true, conversation: true }

  switch (name) {
    case 'live-01-listening-empty':
      lines = []
      activity = { silent: true, conversation: false }
      break
    case 'live-02-connecting':
      lines = []
      snapshot = { ...snapshot, state: 'connecting' }
      activity = { silent: true, conversation: false }
      break
    case 'live-03-speaking':
      lines = [PORK, YOU, MILK_SPEAKING]
      ears = { english: true, chinese: false }
      level = 0.7
      activity = { silent: false, conversation: true }
      break
    case 'live-04-both-ears':
      learner = 'intermediate'
      ears = { english: true, chinese: false }
      level = 0.5
      screen = { earRow: true }
      break
    case 'live-05-reconnecting':
      snapshot = { ...snapshot, state: 'reconnecting' }
      break
    case 'live-06-paused':
      snapshot = { ...snapshot, state: 'idle', paused: true }
      activity = { silent: true, conversation: false }
      break
    case 'live-07-demo-no-key':
      snapshot = { ...snapshot, kind: 'demo' }
      break
    case 'live-08-route-problem':
      lines = [PORK, YOU]
      snapshot = { ...snapshot, route: { ...ROUTE_OK, activeMode: 'splitEars', isMonoAudioEnabled: true, warning: 'monoAudio' } }
      break
    case 'live-09-mic-permission':
      lines = []
      snapshot = { ...snapshot, state: 'error', issue: 'microphonePermission' }
      break
    case 'live-10-suggestion': {
      lines = [YOU, MILK]
      break
    }
    case 'live-11-menu-open':
      screen = { menuOpen: true }
      break
    case 'live-12-scrolled-back':
      lines = [DINNER, YES, PORK]
      screen = { scrolledBack: true }
      break
    case 'live-13-reading-aid-both':
      screen = { readingAid: 'both', holdWord: '过期' }
      break
    case 'live-14-pause':
      break
    case 'live-15-hold-word':
      screen = { holdWord: '过期' }
      break
    case 'live-16-table':
      lines = [YOU, MILK]
      screen = { table: true }
      break
    case 'live-17-intermediate':
      learner = 'intermediate'
      break
    case 'live-18-turn-by-turn':
      // The roommate is still talking: captions run live, the English waits for them to finish.
      lines = [PORK, YOU, MILK_SPEAKING]
      snapshot = { ...snapshot, route: ROUTE_TURNS }
      level = 0.7
      activity = { silent: false, conversation: true }
      screen = { earRow: true }
      break
    case 'live-19-airpod-and-speaker':
      ears = { english: false, chinese: true }
      level = 0.4
      screen = { earRow: true }
      break
    case 'live-20-buds-guess':
      snapshot = { ...snapshot, route: { ...ROUTE_OK, budsInEar: 'unknown', budsConfidence: 0.5, requestedMode: 'auto', isModeGuess: true } }
      break
    case 'sheet-01-word':
      lines = [DINNER, YES, PORK]
      screen = { sheetWord: '红烧肉' }
      break
    case 'sheet-02-word-saved':
      lines = [DINNER, YES, PORK]
      screen = { sheetWord: '红烧肉', sheetSaved: true }
      break
  }

  const core = createFixtureCore(learner)
  const feed = feedOf(core, fixtureCalm(learner), lines)
  if (name === 'live-10-suggestion') {
    const zh = '是我的，我今天晚上喝完。'
    suggestion = {
      id: 'suggestion:fixture',
      reply: { zh, pinyin: '', respelling: '', en: 'It’s mine, I’ll finish it tonight.', source: 'builtin' },
      words: staticLineWords('suggestion:fixture', core.view(zh)),
    }
  }
  const noop = async () => {}
  const session: LiveSession = {
    feed,
    snapshot: fixedStore(snapshot),
    view: fixedStore(liveView(snapshot)),
    ears: fixedStore(ears),
    suggestion: fixedStore(suggestion),
    activity: fixedStore(activity),
    subscribeLevel: (set) => {
      set(level)
      return () => {}
    },
    start: noop,
    toggle: noop,
    allowMicrophone: noop,
    correctBuds: () => {},
    engineChanged: () => {},
    dispose: () => feed.dispose(),
  }
  return { session, screen, core }
}
