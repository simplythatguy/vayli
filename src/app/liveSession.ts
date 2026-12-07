// The one live session behind the Live screen: it owns the transcript feed, follows the engine's real
// state, route and per-ear activity, starts and pauses listening, and holds the reply suggestion.
// Screens read it through narrow stores so a caption never re-renders anything but its own line.
import { OWNER_SPEAKER, type ConversationLine, type LearningCore, type Reply } from '../core'
import type { LiveConfig, LiveEngine, LiveEvent } from '../live/types'
import { haptic, type LineWord, type MeterFrame } from '../ui'
import { staticLineWords } from './lineWords'
import { LiveFeed, ROOMMATE_SPEAKER, type FinalTurn } from './liveFeed'
import { INITIAL_SNAPSHOT, liveView, type LiveSnapshot, type LiveView } from './liveStatus'

declare function setTimeout(callback: () => void, ms: number): unknown
declare function clearTimeout(handle: unknown): void

/** A suggested reply at the end of the feed (design system 14.4). */
export interface SuggestionData {
  readonly id: string
  readonly reply: Reply
  readonly words: readonly LineWord[]
}

export interface EarActivity {
  readonly english: boolean
  readonly chinese: boolean
}

/** A tiny observable value: `get` and `subscribe` fit `useSyncExternalStore`. */
export interface Store<T> {
  readonly get: () => T
  readonly subscribe: (listener: () => void) => () => void
}

function createStore<T>(initial: T, equal: (a: T, b: T) => boolean = Object.is) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    set: (next: T) => {
      if (equal(value, next)) return
      value = next
      for (const listener of [...listeners]) listener()
    },
  }
}

/** Silence after a roommate's line before a reply is suggested (also the pause that brings a gloss). */
export const SUGGESTION_DELAY_MS = 1500
/** The pause the calm transcript waits for: the gloss arrives, the table size may switch. */
export const PAUSE_MS = 1500
/** Without speech this long, the conversation is over for the screen (the Learn count returns). */
export const CONVERSATION_QUIET_MS = 2 * 60 * 1000

/** What the room is doing, for what Live shows (section 1, "What shows when"). */
export interface Activity {
  /** Nobody has spoken for `PAUSE_MS` (or nobody is being listened to). */
  readonly silent: boolean
  /** A conversation is going on: speech within `CONVERSATION_QUIET_MS`, and not paused. */
  readonly conversation: boolean
}
const CONTEXT_TURNS = 6

export interface LiveSessionDeps {
  readonly engine: LiveEngine
  readonly core: LearningCore
  readonly config: () => LiveConfig
  readonly speakerName: (speakerId: string) => string
  /** False until first run is done: the session does not listen before that. */
  readonly ready: () => boolean
  readonly saveClips: () => boolean
  readonly requestMicrophonePermission: () => Promise<boolean>
  /** Wall clock (ms); tests pass their own. */
  readonly now?: () => number
}

export interface LiveSession {
  readonly feed: LiveFeed
  readonly snapshot: Store<LiveSnapshot>
  readonly view: Store<LiveView>
  readonly ears: Store<EarActivity>
  readonly suggestion: Store<SuggestionData | undefined>
  readonly activity: Store<Activity>
  /** Pushes the engine's meter feed (five bands, voice present) straight to the listen control, with no React render. */
  subscribeMeter(set: (frame: MeterFrame) => void): () => void
  /** Starts listening unless paused or not ready. Safe to call again. */
  start(): Promise<void>
  /** Pauses when listening, resumes when paused. */
  toggle(): Promise<void>
  allowMicrophone(): Promise<void>
  /**
   * The owner says both AirPods are in (the ear row's correction when the engine guessed one): one AirPod
   * each, in place, until AirPods connect or disconnect again. Settings keep `auto`.
   */
  correctBuds(): void
  /** The engine was swapped (new key): clear the demo lines and listen with the new engine. */
  engineChanged(): void
  dispose(): void
}

export function createLiveSession(deps: LiveSessionDeps): LiveSession {
  const { engine, core } = deps
  const snapshot = createStore<LiveSnapshot>({ ...INITIAL_SNAPSHOT, kind: engine.kind })
  const view = createStore<LiveView>(liveView(snapshot.get()))
  const ears = createStore<EarActivity>({ english: false, chinese: false }, (a, b) => a.english === b.english && a.chinese === b.chinese)
  const suggestion = createStore<SuggestionData | undefined>(undefined)
  const activity = createStore<Activity>({ silent: true, conversation: false }, (a, b) => a.silent === b.silent && a.conversation === b.conversation)
  const now = deps.now ?? (() => Date.now())
  let lastSpeechAt = Number.NEGATIVE_INFINITY
  /** Roommate turns with a spotlight whose gloss waits for the next pause. */
  const glossDue = new Set<string>()
  let pauseTimer: unknown
  const meterSetters = new Set<(frame: MeterFrame) => void>()
  /**
   * The engine's meter feed (docs/live-engine.md §4g, `subscribeMeter`, its own channel). An engine without it: the one
   * input level stands in, the same height on every bar.
   */
  const meterFeed = engine.subscribeMeter !== undefined
  const recent: FinalTurn[] = []
  let pendingSuggestion: { id: string; timer: unknown; ready: boolean; reply: Reply | undefined } | undefined
  let speaking = false

  const update = (patch: Partial<LiveSnapshot>) => {
    const before = snapshot.get()
    const next = { ...before, ...patch }
    snapshot.set(next)
    view.set(liveView(next))
    if (next.state === 'reconnecting' && before.state !== 'reconnecting') haptic('warning')
    if (next.issue === 'microphonePermission' && before.issue !== 'microphonePermission') haptic('warning')
    if (next.issue !== before.issue && next.issue !== 'none' && next.state === 'error') haptic('warning')
    const warning = next.route?.warning ?? 'none'
    if (warning !== 'none' && warning !== (before.route?.warning ?? 'none')) haptic('warning')
  }

  const clearSuggestion = () => {
    if (pendingSuggestion !== undefined) clearTimeout(pendingSuggestion.timer)
    pendingSuggestion = undefined
    suggestion.set(undefined)
  }

  const showIfReady = () => {
    const pending = pendingSuggestion
    if (pending === undefined || !pending.ready || pending.reply === undefined) return
    pendingSuggestion = undefined
    const reply = pending.reply
    suggestion.set({ id: `suggestion:${pending.id}`, reply, words: staticLineWords(`suggestion:${pending.id}`, core.view(reply.zh)) })
  }

  const conversation = (): ConversationLine[] =>
    recent.map((turn) =>
      turn.side === 'owner'
        ? { text: turn.english, language: 'en', speaker: OWNER_SPEAKER }
        : { text: turn.chinese, language: 'zh', speaker: ROOMMATE_SPEAKER },
    )

  /** Called on every level event and by a timer: settles silence, the conversation and due glosses. */
  const checkPause = () => {
    const quietFor = now() - lastSpeechAt
    const silent = !speaking && quietFor >= PAUSE_MS
    const conversation = !snapshot.get().paused && quietFor < CONVERSATION_QUIET_MS
    activity.set({ silent, conversation })
    if (silent && glossDue.size > 0) {
      for (const id of glossDue) feed.revealGloss(id)
      glossDue.clear()
    }
  }
  const schedulePauseCheck = () => {
    if (pauseTimer !== undefined) clearTimeout(pauseTimer)
    pauseTimer = setTimeout(() => {
      pauseTimer = undefined
      checkPause()
    }, PAUSE_MS + 50)
  }

  // Silence inside a turn (from the level events), for the chunk rule's pauses.
  let silenceFrom: number | undefined
  let silenceSent = false
  // Gemini refines finished lines in the background (each word's meaning in its sentence, the English per chunk).
  // A free key allows about 15 requests a minute on Flash-Lite and refinement batches 12 lines a request, so it runs
  // 4 s after the last finished turn and at most every 20 s (learning-core.md, "Gemini").
  let refineTimer: ReturnType<typeof setTimeout> | undefined
  let lastRefine = 0
  const scheduleRefine = () => {
    if (refineTimer !== undefined) clearTimeout(refineTimer)
    const wait = Math.max(4000, lastRefine + 20000 - now())
    refineTimer = setTimeout(() => {
      refineTimer = undefined
      lastRefine = now()
      void core.refineLines()
    }, wait)
  }

  const onTurnFinal = (turn: FinalTurn) => {
    scheduleRefine()
    if (turn.side === 'roommate' && turn.hasSpotlight) {
      glossDue.add(turn.id)
      schedulePauseCheck()
    }
    recent.push(turn)
    if (recent.length > CONTEXT_TURNS) recent.shift()
    if (turn.side !== 'roommate' || turn.chinese.trim() === '') return
    clearSuggestion()
    const pending = { id: turn.id, timer: undefined as unknown, ready: false, reply: undefined as Reply | undefined }
    pendingSuggestion = pending
    pending.timer = setTimeout(() => {
      pending.ready = true
      showIfReady()
    }, SUGGESTION_DELAY_MS)
    void core.suggestReplies(conversation()).then((replies) => {
      if (pendingSuggestion !== pending) return
      pending.reply = replies[0]
      showIfReady()
    })
  }

  const feed = new LiveFeed({
    core,
    speakerName: deps.speakerName,
    shouldLog: () => engine.kind === 'native',
    onTurnFinal,
    onLogged: (utterance) => {
      if (!deps.saveClips() || engine.kind !== 'native') return
      engine.saveClip(utterance.id).then(
        (path) => core.log.update(utterance.id, { audioPath: path }),
        () => {},
      )
    },
  })

  const seen = new Set<string>()
  const onEvent = (event: LiveEvent) => {
    switch (event.type) {
      case 'transcript': {
        const id = event.event.utteranceId
        // Someone started speaking again: the suggestion goes.
        if (!seen.has(id)) {
          seen.add(id)
          if (seen.size > 500) seen.clear()
          if (pendingSuggestion?.id !== id) clearSuggestion()
        }
        feed.handle(event)
        return
      }
      case 'level': {
        const level = event.event
        if (!meterFeed) {
          const l = level.inputLevel
          const frame: MeterFrame = { bands: [l, l, l, l, l], voice: level.isSpeechDetected }
          for (const set of meterSetters) set(frame)
        }
        ears.set({ english: level.isOwnerEarPlaying, chinese: level.isOtherEarPlaying })
        if (level.isSpeechDetected && !speaking && (suggestion.get() !== undefined || pendingSuggestion !== undefined)) clearSuggestion()
        // Silences inside a turn, for the chunk rule's pauses (10.3): the length at a resume (250–449 ms after a
        // particle), and once at 450 ms while it lasts.
        if (speaking && !level.isSpeechDetected) {
          silenceFrom = now()
          silenceSent = false
        } else if (!speaking && level.isSpeechDetected && silenceFrom !== undefined) {
          const gap = now() - silenceFrom
          if (!silenceSent && gap >= 250) feed.pause(gap)
          silenceFrom = undefined
        } else if (!speaking && silenceFrom !== undefined && !silenceSent && now() - silenceFrom >= 450) {
          silenceSent = true
          feed.pause(now() - silenceFrom)
        }
        speaking = level.isSpeechDetected
        if (speaking) lastSpeechAt = now()
        checkPause()
        return
      }
      case 'state':
        update({ state: event.event.state, issue: event.event.issue, kind: engine.kind })
        if (event.event.state !== 'listening') ears.set({ english: false, chinese: false })
        // Listening stopped (paused, an error, the system took the audio): write what was learned now.
        if (event.event.state === 'idle' || event.event.state === 'error') core.flush()
        return
      case 'route':
        update({ route: event.event })
        return
      case 'timing':
        return
    }
  }
  const unsubscribe = engine.subscribe(onEvent)
  const stopMeter = engine.subscribeMeter?.((m) => {
    const frame: MeterFrame = { bands: m.bands, voice: m.isVoice && !m.isPhoneSpeaking }
    for (const set of meterSetters) set(frame)
  })

  const start = async () => {
    if (!deps.ready() || snapshot.get().paused) return
    update({ kind: engine.kind })
    await engine.start(deps.config())
  }

  return {
    feed,
    snapshot,
    view,
    ears,
    suggestion,
    activity,
    subscribeMeter: (set) => {
      meterSetters.add(set)
      return () => {
        meterSetters.delete(set)
      }
    },
    start,
    toggle: async () => {
      const current = snapshot.get()
      if (current.paused) {
        update({ paused: false })
        checkPause()
        await start()
        return
      }
      if (current.state === 'error') {
        await start()
        return
      }
      update({ paused: true })
      clearSuggestion()
      speaking = false
      checkPause()
      await engine.stop()
    },
    allowMicrophone: async () => {
      const granted = await deps.requestMicrophonePermission()
      if (granted) {
        update({ issue: 'none', micRefused: false })
        await start()
      } else {
        update({ micRefused: true })
      }
    },
    correctBuds: () => {
      haptic('selection')
      engine.setOutputMode?.('splitEars')
    },
    engineChanged: () => {
      clearSuggestion()
      feed.clear()
      recent.length = 0
      update({ kind: engine.kind, issue: 'none', route: undefined })
    },
    dispose: () => {
      if (pauseTimer !== undefined) clearTimeout(pauseTimer)
      if (refineTimer !== undefined) clearTimeout(refineTimer)
      clearSuggestion()
      unsubscribe()
      stopMeter?.()
      feed.dispose()
      meterSetters.clear()
    },
  }
}
