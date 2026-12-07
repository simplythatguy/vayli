// Development fixtures: one per Live / word-sheet mockup, so every state can be screenshotted on the
// simulator without people talking. Open with route params `{ fixture: 'live-08-route-problem' }`
// (see src/app/devLaunch.ts). Each fixture is a LiveSession that never listens: a real LiveFeed fed with
// scripted transcript events (nothing is logged) and fixed engine state.
import { LiveFeed } from '../../app/liveFeed'
import type { EarActivity, LiveSession, Store, SuggestionData } from '../../app/liveSession'
import { INITIAL_SNAPSHOT, liveView, type LiveSnapshot } from '../../app/liveStatus'
import { staticLineWords } from '../../app/lineWords'
import type { LearningCore } from '../../core'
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
  'sheet-01-word',
  'sheet-02-word-saved',
] as const
export type LiveFixtureName = (typeof LIVE_FIXTURES)[number]

export function isLiveFixture(name: unknown): name is LiveFixtureName {
  return typeof name === 'string' && (LIVE_FIXTURES as readonly string[]).includes(name)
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
}

interface Line {
  readonly side: 'owner' | 'roommate'
  readonly zh: string
  readonly en: string
  readonly final?: boolean
}

const CONVERSATION: readonly Line[] = [
  { side: 'roommate', zh: '你今天晚上在家吃饭吗？', en: 'Are you eating at home tonight?' },
  { side: 'roommate', zh: '我做了红烧肉，做多了。', en: 'I made braised pork, and made too much.' },
  { side: 'owner', zh: '好啊，我想吃一点。谢谢！', en: 'Sure, I’d love some. Thank you!' },
  { side: 'roommate', zh: '冰箱里的牛奶是谁的？快过期了。', en: 'Whose milk is in the fridge? It’s about to expire.' },
]
const SPEAKING: Line = { side: 'roommate', zh: '周末我们一起打扫一下厨房吧', en: 'This weekend let’s clean the kitchen', final: false }

const ROUTE_OK: AudioRouteInfo = {
  output: 'airpods', outputName: 'AirPods Pro', isStereo: true, isMonoAudioEnabled: false, outputLatencyMs: 180,
  warning: 'none', activeMode: 'splitEars', isEchoCancelledInput: false,
}

function fixedStore<T>(value: T): Store<T> {
  return { get: () => value, subscribe: () => () => {} }
}

function feedOf(core: LearningCore, lines: readonly Line[]): LiveFeed {
  const feed = new LiveFeed({ core, speakerName: () => 'Lin', shouldLog: () => false })
  lines.forEach((line, i) => {
    const id = `fixture-${i + 1}`
    const zhRole = line.side === 'roommate' ? 'source' : 'translation'
    const enRole = line.side === 'roommate' ? 'translation' : 'source'
    const isFinal = line.final ?? true
    const send = (role: 'source' | 'translation', text: string, language: string) => {
      const event: LiveEvent = {
        type: 'transcript',
        event: { utteranceId: id, role, session: language === 'en' ? 'en' : 'zh-Hans', language, text, isFinal, timestampMs: 1000, speechStartMs: 0 },
      }
      feed.handle(event)
    }
    send(zhRole, line.zh, 'zh-Hans')
    send(enRole, line.en, 'en')
  })
  return feed
}

export function createFixtureSession(core: LearningCore, name: LiveFixtureName): { session: LiveSession; screen: FixtureScreen } {
  let snapshot: LiveSnapshot = { ...INITIAL_SNAPSHOT, kind: 'native', state: 'listening', route: ROUTE_OK }
  let lines: readonly Line[] = CONVERSATION
  let ears: EarActivity = { english: false, chinese: false }
  let level = 0
  let suggestion: SuggestionData | undefined
  let screen: FixtureScreen = {}

  switch (name) {
    case 'live-01-listening-empty':
      lines = []
      break
    case 'live-02-connecting':
      lines = []
      snapshot = { ...snapshot, state: 'connecting' }
      break
    case 'live-03-speaking':
      lines = [...CONVERSATION.slice(1, 3), SPEAKING]
      ears = { english: true, chinese: false }
      level = 0.7
      break
    case 'live-04-both-ears':
      ears = { english: true, chinese: true }
      level = 0.5
      break
    case 'live-05-reconnecting':
      snapshot = { ...snapshot, state: 'reconnecting' }
      break
    case 'live-06-paused':
      snapshot = { ...snapshot, state: 'idle', paused: true }
      break
    case 'live-07-demo-no-key':
      snapshot = { ...snapshot, kind: 'demo' }
      break
    case 'live-08-route-problem':
      snapshot = { ...snapshot, route: { ...ROUTE_OK, isMonoAudioEnabled: true, warning: 'monoAudio' } }
      break
    case 'live-09-mic-permission':
      lines = []
      snapshot = { ...snapshot, state: 'error', issue: 'microphonePermission' }
      break
    case 'live-10-suggestion': {
      const zh = '是我的，我明天喝完。'
      suggestion = {
        id: 'suggestion:fixture',
        reply: { zh, pinyin: '', respelling: '', en: 'It’s mine, I’ll finish it tomorrow.', source: 'builtin' },
        words: staticLineWords('suggestion:fixture', core.view(zh)),
      }
      break
    }
    case 'live-11-menu-open':
      screen = { menuOpen: true }
      break
    case 'live-12-scrolled-back':
      screen = { scrolledBack: true }
      break
    case 'live-13-reading-aid-both':
      screen = { readingAid: 'both' }
      break
    case 'sheet-01-word':
      screen = { sheetWord: '红烧肉' }
      break
    case 'sheet-02-word-saved':
      screen = { sheetWord: '红烧肉', sheetSaved: true }
      break
  }

  const feed = feedOf(core, lines)
  const noop = async () => {}
  const session: LiveSession = {
    feed,
    snapshot: fixedStore(snapshot),
    view: fixedStore(liveView(snapshot)),
    ears: fixedStore(ears),
    suggestion: fixedStore(suggestion),
    subscribeLevel: (set) => {
      set(level)
      return () => {}
    },
    start: noop,
    toggle: noop,
    allowMicrophone: noop,
    engineChanged: () => {},
    dispose: () => feed.dispose(),
  }
  return { session, screen }
}
