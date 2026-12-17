// Development fixtures: one per Live / word-sheet mockup (calm transcript), so every state can be screenshotted
// on the simulator without people talking. Open with route params `{ fixture: 'live-14-pause' }` (see
// src/app/devLaunch.ts). Each fixture is a LiveSession that never listens: a real LiveFeed fed with scripted
// transcript events on its own memory learning core (nothing touches the owner's data), and fixed engine state.
//
// The conversation and word states are the mockups' (docs/design/mockups/build.mjs, `CONVO`). The spotlight, the
// dots, the chunks and the gloss are the learning core's own decisions on that data (its spacing rule can leave a
// later roommate turn without a spotlight where a mockup shows one).
import { createVoices, decisionFor, fixtureVoiceBook, type Voices, type VoicesFixture } from '../../app/voices'
import { LiveFeed } from '../../app/liveFeed'
import type { Activity, EarActivity, LiveSession, Store, SuggestionData } from '../../app/liveSession'
import { INITIAL_SNAPSHOT, liveView, type LiveSnapshot } from '../../app/liveStatus'
import { staticLineWords } from '../../app/lineWords'
import { createLearningCore, createMemoryStorage, loadDictionary, type LearningCore } from '../../core'
import type { SpeakerDecision } from 'app-speakerid'
import type { AudioRouteInfo, LiveEvent } from '../../live/types'
import type { ReadingAid } from '../../theme/tokens'
import type { AudioChoice, RouteWithPlaces } from '../../app/audioRoute'

export const LIVE_FIXTURES = [
  'live-01-listening-empty',
  'live-02-connecting',
  'live-03-speaking',
  'live-04-both-ears',
  'live-05-reconnecting',
  'live-06-paused',
  'live-28-background-audio',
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
  'live-18-back-and-forth',
  'live-19-short',
  'live-20-returned',
  'route-turn-by-turn',
  'route-airpod-and-speaker',
  'route-buds-guess',
  'live-29-ack-roommate',
  'live-32-view-toggles',
  'live-33-sound-on',
  'live-34-marks-off',
  'live-35-said-off',
  'live-para',
  'live-para-14-ack',
  'live-para-menu',
  'live-back-stream',
  'sheet-01-word',
  'sheet-02-word-saved',
  // Speaker recognition (docs/speaker-id.md): nothing learned, one voice not yet confirmed, voices known but not the
  // owner, and the owner known too.
  'voices-unknown',
  'voices-provisional',
  'voices-confirmed',
  'voices-owner',
  // Streaming with speaker recognition, for recordings: decisions arrive, change and are revised mid-stream (the
  // paragraph with the owner known; the back-and-forth with the owner not known, so "This is me" moves).
  'voices-para',
  'voices-back-stream',
  // The Audio sheet (design B, docs/design/mockups/output-visual/b-language-rows): one AirPod on Automatic (a guess),
  // two AirPods after a correction, no AirPods, 中文 set to no sound, listening with the AirPod.
  'audio-01-one-airpod-auto',
  'audio-02-two-airpods-corrected',
  'audio-03-no-airpods',
  'audio-04-chinese-silent',
  'audio-05-airpod-mic',
  // The ear row with 中文 set to no sound (the sheet closed).
  'route-chinese-silent',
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

/** What the screen does on top of the session for a fixture. */
export interface FixtureScreen {
  readonly readingAid?: ReadingAid
  /** Quick view (14): the layers this state shows. */
  readonly view?: { readonly sound: boolean; readonly marks: boolean; readonly said: boolean }
  readonly menuOpen?: boolean
  readonly scrolledBack?: boolean
  /** Opens the word sheet on this word of the conversation. */
  readonly sheetWord?: string
  /** The sheet shows the saved state (the word is not really saved). */
  readonly sheetSaved?: boolean
  /** Holds this word: its peek opens (live-15). */
  readonly holdWord?: string
  /** The ear row shows (the route just changed). */
  readonly earRow?: boolean
  /** The Audio sheet is open. */
  readonly audioOpen?: boolean
  /** The Audio choice the sheet shows (a memory store; Automatic when absent). */
  readonly audio?: AudioChoice
}

export interface Line {
  readonly side: 'owner' | 'roommate'
  readonly zh: string
  readonly en: string
  /** How much of the Chinese and English has arrived, when the turn is still being spoken. */
  readonly partial?: { readonly zh: number; readonly en: number }
  /** Its pause has come: the spotlight's gloss shows. */
  readonly gloss?: boolean
  /** What was said, when not the side's usual language (a roommate's English, the owner's Chinese). */
  readonly said?: 'en' | 'zh'
  /** The voice the speaker-recognition fixtures attribute it to. */
  readonly voice?: string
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
/** The owner's longer turn, for an acknowledgement between its chunks (live-29). */
const OWNER_LONG: Line = { side: 'owner', zh: '好啊，谢谢！我先洗个澡，十分钟以后过来。', en: 'Sure, thanks! I’ll take a quick shower first, and come over in ten minutes.' }
/** The owner's question that Lin's paragraph answers (12.1). */
const WHAT: Line = { side: 'owner', zh: '怎么了？', en: 'What happened?' }

/** A quick back-and-forth of short turns (live-18). */
export const BACK: readonly Line[] = [
  { side: 'roommate', zh: '你吃饭了吗？', en: 'Have you eaten?' },
  { side: 'owner', zh: '还没。', en: 'Not yet.' },
  { side: 'roommate', zh: '那一起吃吧！', en: 'Then let’s eat together!' },
  { side: 'owner', zh: '好。我们吃什么？', en: 'Sure. What are we having?' },
  { side: 'roommate', zh: '饺子，我自己包的。', en: 'Dumplings, I made them myself.', gloss: true },
  { side: 'owner', zh: '哇，谢谢你！', en: 'Wow, thank you!' },
  { side: 'roommate', zh: '不客气。快来！', en: 'You’re welcome. Come and eat!' },
]
/** Lin starts the next thing just after the view returned to live (live-20). */
const NEXT: Line = { side: 'roommate', zh: '周末我们一起打扫一下厨房吧。', en: 'Let’s clean the kitchen together this weekend.', partial: { zh: 6, en: 23 } }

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

/** A route with the engine contract's newer fields (2026-12-16): AirPods connected and where each language plays. */
function withPlaces(route: AudioRouteInfo, english: RouteWithPlaces['englishPlaying'], chinese: RouteWithPlaces['chinesePlaying']): RouteWithPlaces {
  const buds = route.output === 'airpods'
  return { ...route, earbudsConnected: buds, airpodsMicAvailable: buds, englishPlaying: english, chinesePlaying: chinese }
}

function fixedStore<T>(value: T): Store<T> {
  return { get: () => value, subscribe: () => () => {} }
}

/** Lin, the owner and Speaker 2 in both directions and in each other's language (calm transcript 11.5, 11.6). */
const VOICE_LINES: readonly Line[] = [
  { ...DINNER, voice: 'v1' },
  { ...YES, voice: 'v3' },
  { side: 'roommate', said: 'en', zh: '你看到我的钥匙了吗？', en: 'Did you see my keys?', voice: 'v1' },
  { side: 'owner', said: 'zh', zh: '在桌子上。', en: 'On the table.', voice: 'v3' },
  { side: 'roommate', zh: '我先走了，晚上见。', en: 'I’m heading out, see you tonight.', voice: 'v2' },
]

function feedOf(core: LearningCore, lines: readonly Line[], level: Level, voices?: { readonly voices: Voices; readonly stage: VoicesFixture }): LiveFeed {
  // Logged into the fixture's own memory core, so the core's spotlight, chunks and gloss work as they do live.
  const active = voices?.voices.active === true ? voices.voices : undefined
  const feed = new LiveFeed({
    core,
    speakerName: () => 'Lin',
    ...(active === undefined ? {} : { speakers: active.turns, ownerUnknown: () => active.ownerUnknown() }),
  })
  lines.forEach((line, i) => {
    const id = `fixture-${i + 1}`
    // The decision comes before the first transcript, as it usually does (docs/speaker-id.md §4).
    if (active !== undefined && voices !== undefined && voices.stage !== 'unknown' && line.voice !== undefined) {
      const provisional = voices.stage === 'provisional'
      const speakerId = provisional ? 'v1' : line.voice
      active.addDecision(decisionFor(id, speakerId, { status: provisional ? 'provisional' : 'confirmed', isOwner: !provisional && voices.stage === 'owner' && line.voice === 'v3' }))
    }
    const saidZh = (line.said ?? (line.side === 'roommate' ? 'zh' : 'en')) === 'zh'
    const zhRole = saidZh ? 'source' : 'translation'
    const enRole = saidZh ? 'translation' : 'source'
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

// ---- A whole paragraph (calm transcript 12): Lin's 16 chunks in one breath, with the design's timing model ----
const PARA_ZH = [
  '跟你说，今天下午洗衣机又坏了。', '我洗到一半它就停了，', '衣服和水全在里面。', '我给房东打了三次电话，', '他一直没接。',
  '后来王先生发微信说明天上午十点找人来修。', '可是我明天上午要去公司开会，', '没办法在家等。', '你明天在家吗？',
  '如果你在的话，能不能帮我开一下门，', '让他进去看看？', '修好了你给我发个消息就行，', '我中午回来再洗。',
  '对了，上次修的时候他收了我们两百块，', '这次应该不用钱，因为才过了一个月。', '要是他还要收钱，你就说等我回来跟他说。',
]
const PARA_EN = [
  'Listen, the washing machine broke again this afternoon.', 'It stopped halfway through my wash,', 'with the clothes and water still inside.',
  'I called the landlord three times,', 'and he never picked up.', 'Then Mr. Wang texted that someone will come at ten tomorrow morning to fix it.',
  'But I have a meeting at the office tomorrow morning,', 'so I can’t wait at home.', 'Will you be home tomorrow?',
  'If you are, could you open the door for me', 'and let him in to take a look?', 'Once it’s fixed, just send me a message,',
  'and I’ll come back at noon and wash again.', 'Oh, last time he fixed it he charged us two hundred,',
  'but this time it should be free, it’s only been a month.', 'If he still wants money, tell him to wait and I’ll talk to him.',
]
/** 12.1: 4.8 characters a second, 0.15 s after a comma, 0.35 s after a sentence; text 0.9 s behind; English 2 s behind. */
const PT = { cps: 4.8, clause: 0.15, sentence: 0.35, zhLag: 0.9, enLag: 2.0 }

interface ParaTimeline {
  /** Each character with the time it appears on screen. */
  readonly chars: readonly { readonly ch: string; readonly at: number }[]
  /** Each English word with the time it arrives. */
  readonly words: readonly { readonly word: string; readonly at: number }[]
  /** When each chunk's first character appears. */
  readonly opens: readonly number[]
  readonly end: number
}

function paraTimeline(start: number): ParaTimeline {
  const chars: { ch: string; at: number }[] = []
  const words: { word: string; at: number }[] = []
  const opens: number[] = []
  let t = start
  PARA_ZH.forEach((zh, k) => {
    const s0 = t
    let first = true
    for (const ch of zh) {
      if (/[，。？！]/.test(ch)) {
        chars.push({ ch, at: t + PT.zhLag })
        t += ch === '，' ? PT.clause : PT.sentence
        continue
      }
      t += 1 / PT.cps
      if (first) opens.push(t + PT.zhLag)
      first = false
      chars.push({ ch, at: t + PT.zhLag })
    }
    const s1 = t
    const en = PARA_EN[k]!.split(' ')
    en.forEach((word, i) => words.push({ word, at: s0 + PT.enLag + ((s1 - s0) * (i + 1)) / en.length }))
  })
  return { chars, words, opens, end: Math.max(chars.at(-1)!.at, words.at(-1)!.at) }
}

function mutableStore<T>(initial: T): Store<T> & { set(value: T): void } {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set: (next: T) => {
      value = next
      for (const l of [...listeners]) l()
    },
    subscribe: (l: () => void) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
  }
}

/** What a scripted stream needs from time: milliseconds now, and a repeating tick (returns its stop function). */
export interface StreamClock {
  now(): number
  every(fn: () => void, ms: number): () => void
  later(fn: () => void, ms: number): void
}

const realClock: StreamClock = {
  now: () => performance.now(),
  every: (fn, ms) => {
    const timer = setInterval(fn, ms)
    return () => clearInterval(timer)
  },
  later: (fn, ms) => {
    setTimeout(fn, ms)
  },
}

/**
 * Streams the paragraph into the feed as the engine would (one utterance, partial text growing every 100 ms), then
 * the pause: silence, final text, the gloss. With `ack`, the owner's "oh no · seriously?" lands between chunks 5 and
 * 6 when chunk 6 opens (live-para-14-ack). Returns the stop function. `clock`: tools/reveal-check/simulate.ts runs it
 * on a fake clock.
 */
export function streamParagraph(
  feed: LiveFeed,
  activity: Pick<Store<Activity>, 'get'> & { set(value: Activity): void },
  ack: boolean,
  clock: StreamClock = realClock,
  /** Each tick: how far through its speech the utterance is (0–1), for decisions that arrive mid-stream. */
  onProgress?: (utteranceId: string, progress: number) => void,
): () => void {
  const id = 'fixture-para'
  const t0 = clock.now() / 1000 + 1.5
  const line = paraTimeline(0)
  let acked = false
  let done = false
  const send = (role: 'source' | 'translation', text: string, isFinal: boolean) => {
    const event: LiveEvent = {
      type: 'transcript',
      event: { utteranceId: id, role, session: role === 'source' ? 'zh-Hans' : 'en', language: role === 'source' ? 'zh-Hans' : 'en', text, isFinal, timestampMs: Math.round(clock.now()), speechStartMs: Math.round(t0 * 1000) },
    }
    feed.handle(event)
  }
  let lastZh = ''
  let lastEn = ''
  const stop = clock.every(() => {
    const t = clock.now() / 1000 - t0
    if (t < 0 || done) return
    onProgress?.(id, Math.min(1, t / line.end))
    const zh = line.chars.filter((c) => c.at <= t).map((c) => c.ch).join('')
    const en = line.words.filter((w) => w.at <= t).map((w) => w.word).join(' ')
    const final = t > line.end + 0.3
    if (zh !== lastZh || final) send('source', zh, final)
    if (en !== lastEn || final) send('translation', en, final)
    lastZh = zh
    lastEn = en
    if (ack && !acked && t >= line.opens[5]!) {
      acked = true
      const chunks = feed.getLines().at(-1)?.chunks ?? []
      const after = Math.max(0, chunks.length - 2)
      feed.addAck(id, after, { id: 'ack-1', text: 'oh no', language: 'en' })
      feed.addAck(id, after, { id: 'ack-2', text: 'seriously?', language: 'en' })
    }
    if (final) {
      done = true
      clock.later(() => {
        activity.set({ silent: true, conversation: true })
        feed.revealGloss(id)
      }, 1500)
    }
  }, 100)
  return stop
}

/** The paragraph's model (12.1), for the simulator: each English word's arrival and each chunk's speech, in seconds from the stream's start. */
export function paragraphModel(): { readonly words: readonly { readonly word: string; readonly at: number }[]; readonly chars: readonly { readonly ch: string; readonly at: number }[]; readonly start: number } {
  const line = paraTimeline(0)
  return { words: line.words, chars: line.chars, start: 1.5 }
}

/**
 * Streams the quick back-and-forth (live-18) as the engine would: each turn's source text growing every 100 ms at a
 * natural pace (Chinese 4.8 characters a second, English 2.6 words a second), its translation 2 s behind, a 1.2 s gap
 * between turns. Returns the stop function.
 */
export function streamTurns(
  feed: LiveFeed,
  lines: readonly Line[],
  activity: Pick<Store<Activity>, 'get'> & { set(value: Activity): void },
  clock: StreamClock = realClock,
  /** Each tick, for each turn being said: how far through it is (0–1). */
  onProgress?: (utteranceId: string, progress: number) => void,
): () => void {
  type Piece = { readonly text: string; readonly at: number }
  const plan = lines.map((line, k) => ({ id: `fixture-back-${k + 1}`, line, src: [] as Piece[], tr: [] as Piece[], end: 0 }))
  let t = 1.5
  for (const turn of plan) {
    const owner = turn.line.side === 'owner'
    const start = t
    if (owner) {
      for (const word of turn.line.en.split(' ')) {
        t += 1 / 2.6
        turn.src.push({ text: word, at: t + 0.9 })
      }
    } else {
      for (const ch of turn.line.zh) {
        t += /[，。？！]/.test(ch) ? (ch === '，' ? PT.clause : PT.sentence) : 1 / PT.cps
        turn.src.push({ text: ch, at: t + PT.zhLag })
      }
    }
    const pieces = owner ? [...turn.line.zh] : turn.line.en.split(' ')
    pieces.forEach((p, i) => turn.tr.push({ text: p, at: start + PT.enLag + ((t - start) * (i + 1)) / pieces.length }))
    turn.end = Math.max(turn.src.at(-1)!.at, turn.tr.at(-1)!.at) + 0.3
    t += 1.2
  }
  const t0 = clock.now() / 1000
  const sent = new Map<string, { src: string; tr: string; final: boolean }>()
  let stopped = false
  const stop = clock.every(() => {
    if (stopped) return
    const now = clock.now() / 1000 - t0
    for (const turn of plan) {
      const owner = turn.line.side === 'owner'
      const join = (pieces: Piece[], spaced: boolean) => pieces.filter((p) => p.at <= now).map((p) => p.text).join(spaced ? ' ' : '')
      const src = join(turn.src, owner)
      const tr = join(turn.tr, !owner)
      const final = now >= turn.end
      const before = sent.get(turn.id) ?? { src: '', tr: '', final: false }
      if (before.final || (src === '' && tr === '')) continue
      const first = turn.src[0]!.at
      onProgress?.(turn.id, Math.min(1, Math.max(0, (now - first) / Math.max(0.1, turn.end - first))))
      const send = (role: 'source' | 'translation', text: string) => {
        const zh = (role === 'source') !== owner
        feed.handle({
          type: 'transcript',
          event: { utteranceId: turn.id, role, session: zh ? 'zh-Hans' : 'en', language: zh ? 'zh-Hans' : 'en', text, isFinal: final, timestampMs: Math.round(clock.now()), speechStartMs: Math.round((t0 + turn.src[0]!.at) * 1000) },
        })
      }
      if (src !== before.src || final) send('source', src)
      if (tr !== '' && (tr !== before.tr || final)) send('translation', tr)
      sent.set(turn.id, { src, tr, final })
    }
    if (now > plan.at(-1)!.end + 1.5) {
      stopped = true
      activity.set({ silent: true, conversation: true })
    }
  }, 100)
  return stop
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
    case 'live-28-background-audio':
      // Another app took the audio: the engine paused by itself (E3) and says why in the ear row.
      snapshot = { ...snapshot, state: 'paused', issue: 'otherAudio' }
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
      // One transcript size now (owner, 2026-12-07); the same exchange as the table mockup.
      lines = [YOU, MILK]
      break
    case 'live-17-intermediate':
      learner = 'intermediate'
      break
    case 'live-18-back-and-forth':
      lines = BACK
      activity = { silent: false, conversation: true }
      break
    case 'live-19-short':
      lines = [DINNER, YES]
      break
    case 'live-20-returned':
      lines = [PORK, YOU, MILK, NEXT]
      activity = { silent: false, conversation: true }
      break
    case 'route-turn-by-turn':
      // The roommate is still talking: captions run live, the English waits for them to finish.
      lines = [PORK, YOU, MILK_SPEAKING]
      snapshot = { ...snapshot, route: ROUTE_TURNS }
      level = 0.7
      activity = { silent: false, conversation: true }
      screen = { earRow: true }
      break
    case 'route-airpod-and-speaker':
      ears = { english: false, chinese: true }
      level = 0.4
      screen = { earRow: true }
      break
    case 'route-buds-guess':
      snapshot = { ...snapshot, route: { ...ROUTE_OK, budsInEar: 'unknown', budsConfidence: 0.5, requestedMode: 'auto', isModeGuess: true } }
      break
    case 'live-29-ack-roommate':
      // Lin's 嗯嗯 while the owner keeps talking: one quiet line between the owner's chunks (11.11).
      lines = [PORK, OWNER_LONG]
      break
    case 'live-32-view-toggles':
      screen = { menuOpen: true }
      break
    case 'live-33-sound-on':
      screen = { view: { sound: true, marks: true, said: true } }
      break
    case 'live-34-marks-off':
      screen = { view: { sound: false, marks: false, said: true } }
      break
    case 'live-35-said-off':
      screen = { view: { sound: false, marks: true, said: false } }
      break
    case 'live-para':
    case 'live-para-14-ack':
    case 'live-para-menu':
      lines = [WHAT]
      activity = { silent: false, conversation: true }
      level = 0.6
      // The frame meter's worst case: the menu's material open over the streaming paragraph (with the bar's).
      if (name === 'live-para-menu') screen = { menuOpen: true }
      break
    case 'live-back-stream':
    case 'voices-back-stream':
      lines = []
      activity = { silent: false, conversation: true }
      level = 0.6
      break
    case 'voices-para':
      lines = [WHAT]
      activity = { silent: false, conversation: true }
      level = 0.6
      break
    case 'audio-01-one-airpod-auto':
      lines = [DINNER, YOU]
      ears = { english: true, chinese: false }
      snapshot = { ...snapshot, route: withPlaces({ ...ROUTE_OK, budsInEar: 'unknown', budsConfidence: 0.5, requestedMode: 'auto', isModeGuess: true }, 'bothEars', 'phone') }
      screen = { audioOpen: true, earRow: true }
      break
    case 'audio-02-two-airpods-corrected':
      lines = [DINNER, YOU]
      ears = { english: false, chinese: true }
      snapshot = { ...snapshot, route: withPlaces({ ...ROUTE_OK, activeMode: 'splitEars', speakerTier: 'off', budsInEar: 'two', requestedMode: 'splitEars' }, 'leftEar', 'rightEar') }
      screen = { audioOpen: true, earRow: true, audio: { english: 'leftEar', chinese: 'rightEar', input: 'phone' } }
      break
    case 'audio-03-no-airpods':
      lines = [DINNER, YOU]
      ears = { english: false, chinese: true }
      snapshot = { ...snapshot, route: { ...withPlaces(ROUTE_TURNS, 'phone', 'phone'), earbudsConnected: false, airpodsMicAvailable: false } }
      screen = { audioOpen: true, earRow: true }
      break
    case 'audio-04-chinese-silent':
      lines = [DINNER, YOU]
      ears = { english: true, chinese: false }
      snapshot = { ...snapshot, route: withPlaces({ ...ROUTE_OK, activeMode: 'earsAndSpeaker' }, 'bothEars', 'none') }
      screen = { audioOpen: true, earRow: true, audio: { english: 'bothEars', chinese: 'none', input: 'phone' } }
      break
    case 'route-chinese-silent':
      lines = [DINNER, YOU]
      ears = { english: true, chinese: false }
      snapshot = { ...snapshot, route: withPlaces({ ...ROUTE_OK, activeMode: 'earsAndSpeaker' }, 'bothEars', 'none') }
      screen = { earRow: true, audio: { english: 'bothEars', chinese: 'none', input: 'phone' } }
      break
    case 'audio-05-airpod-mic':
      lines = [DINNER, YOU]
      ears = { english: true, chinese: false }
      snapshot = { ...snapshot, route: withPlaces({ ...ROUTE_OK, activeMode: 'bothEars', warning: 'bluetoothHandsFree', isStereo: false, speakerTier: 'off' }, 'bothEars', 'none') }
      screen = { audioOpen: true, earRow: true, audio: { english: 'bothEars', chinese: 'none', input: 'airpods' } }
      break
    case 'sheet-01-word':
      lines = [DINNER, YES, PORK]
      screen = { sheetWord: '红烧肉' }
      break
    case 'sheet-02-word-saved':
      lines = [DINNER, YES, PORK]
      screen = { sheetWord: '红烧肉', sheetSaved: true }
      break
    case 'voices-unknown':
    case 'voices-provisional':
    case 'voices-confirmed':
    case 'voices-owner':
      lines = VOICE_LINES
      break
  }

  const stage: VoicesFixture | undefined = name === 'voices-para' ? 'owner' : name === 'voices-back-stream' ? 'confirmed' : name.startsWith('voices-') ? (name.slice('voices-'.length) as VoicesFixture) : undefined
  const voices = stage === undefined ? undefined : createVoices(fixtureVoiceBook(stage))
  const core = createFixtureCore(learner)
  const feed = feedOf(core, lines, learner, voices === undefined || stage === undefined ? undefined : { voices, stage })
  // A rename or "this is me" from the fixture's name line relabels its turns, as live.
  const stopLabels = voices?.onLabels((updates) => feed.relabel(updates.map((u) => u.turnId)))
  const stopVoices = voices?.subscribe(() => feed.relabel(feed.getLines().map((line) => line.id)))
  if (name === 'live-29-ack-roommate') feed.addAck('fixture-2', 0, { id: 'ack-1', text: '嗯嗯', language: 'zh' })
  const activityStore = mutableStore(activity)
  const decide = voices === undefined ? undefined : streamDecisions(name, voices)
  const stopStream =
    name === 'live-para' || name === 'live-para-14-ack' || name === 'live-para-menu' || name === 'voices-para'
      ? streamParagraph(feed, activityStore, name === 'live-para-14-ack', realClock, decide)
      : name === 'live-back-stream' || name === 'voices-back-stream'
        ? streamTurns(feed, BACK, activityStore, realClock, decide)
        : () => {}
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
    activity: activityStore,
    // A still frame for screenshots: the speaking fixtures show bars, the quiet ones dots.
    subscribeMeter: (set) => {
      set({ bands: [0.45, 0.8, 1, 0.65, 0.3].map((b) => b * level), voice: level > 0 })
      return () => {}
    },
    start: noop,
    toggle: noop,
    lendMicrophone: async () => undefined,
    allowMicrophone: noop,
    correctBuds: () => {},
    voiceName: (turnId) => voices?.turns.turn(turnId)?.label,
    renameVoice: (turnId, name) => {
      const id = voices?.turns.turn(turnId)?.speakerId
      if (id === undefined || voices === undefined) return false
      voices.rename(id, name)
      return true
    },
    claimTurn: (turnId) => {
      const turn = voices?.turns.turn(turnId)
      const id = turn?.speakerId ?? turn?.unsureId
      if (id !== undefined) voices?.setOwner(id)
    },
    engineChanged: () => {},
    dispose: () => {
      stopStream()
      stopLabels?.()
      stopVoices?.()
      voices?.dispose()
      feed.dispose()
    },
  }
  return { session, screen, core }
}

/**
 * Speaker decisions for the streaming voice fixtures, by how far through its speech each utterance is: they arrive
 * after the first words, are revised, and settle, as the module's early and final decisions do (docs/speaker-id.md §4).
 */
export function streamDecisions(name: LiveFixtureName, voices: Voices): ((utteranceId: string, progress: number) => void) | undefined {
  type Step = { readonly at: number; readonly speakerId: string; readonly options: Partial<SpeakerDecision> }
  let plan: Readonly<Record<string, readonly Step[]>>
  if (name === 'voices-para') {
    // Unsure at first (no name), then a confirmed but wrong voice (Speaker 2), then the final decision: Lin.
    plan = {
      'fixture-para': [
        // Early enough that the name line is still on screen (it leaves under the top edge after about 10 s).
        { at: 0.03, speakerId: 'v2', options: { status: 'provisional', confidence: 0.4, isFinal: false } },
        { at: 0.08, speakerId: 'v2', options: { confidence: 0.75, isFinal: false } },
        { at: 0.16, speakerId: 'v1', options: { confidence: 0.95, revisesEarlier: true } },
      ],
    }
  } else if (name === 'voices-back-stream') {
    // Roommate turns 1, 3, 5, 7: Lin; Speaker 2 at first and then Lin (the name comes and goes); Speaker 2; Lin.
    plan = {
      'fixture-back-1': [{ at: 0.35, speakerId: 'v1', options: { isFinal: false } }],
      'fixture-back-3': [
        { at: 0.2, speakerId: 'v2', options: { confidence: 0.72, isFinal: false } },
        { at: 0.7, speakerId: 'v1', options: { confidence: 0.95, revisesEarlier: true } },
      ],
      'fixture-back-5': [{ at: 0.4, speakerId: 'v2', options: { isFinal: false } }],
      'fixture-back-7': [{ at: 0.3, speakerId: 'v1', options: {} }],
    }
  } else {
    return undefined
  }
  const done = new Set<string>()
  return (utteranceId, progress) => {
    const steps = plan[utteranceId]
    if (steps === undefined) return
    steps.forEach((step, i) => {
      const key = `${utteranceId}#${i}`
      if (progress < step.at || done.has(key)) return
      done.add(key)
      voices.addDecision(decisionFor(utteranceId, step.speakerId, { isFinal: true, ...step.options }))
    })
  }
}

