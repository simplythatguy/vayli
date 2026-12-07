// The one live session behind the Live screen: it owns the transcript feed, follows the engine's real
// state, route and per-ear activity, starts and pauses listening, and holds the reply suggestion.
// Screens read it through narrow stores so a caption never re-renders anything but its own line.
import { OWNER_SPEAKER, type ConversationLine, type LearningCore, type Reply } from '../core'
import type { LiveConfig, LiveEngine, LiveEvent } from '../live/types'
import { haptic, type LineWord } from '../ui'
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

/** Silence after a roommate's line before a reply is suggested. */
export const SUGGESTION_DELAY_MS = 1500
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
}

export interface LiveSession {
  readonly feed: LiveFeed
  readonly snapshot: Store<LiveSnapshot>
  readonly view: Store<LiveView>
  readonly ears: Store<EarActivity>
  readonly suggestion: Store<SuggestionData | undefined>
  /** Pushes the engine's input level (0…1) straight to a meter, with no React render. */
  subscribeLevel(set: (level: number) => void): () => void
  /** Starts listening unless paused or not ready. Safe to call again. */
  start(): Promise<void>
  /** Pauses when listening, resumes when paused. */
  toggle(): Promise<void>
  allowMicrophone(): Promise<void>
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
  const levelSetters = new Set<(level: number) => void>()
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

  const onTurnFinal = (turn: FinalTurn) => {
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
        for (const set of levelSetters) set(level.inputLevel)
        ears.set({ english: level.isOwnerEarPlaying, chinese: level.isOtherEarPlaying })
        if (level.isSpeechDetected && !speaking && (suggestion.get() !== undefined || pendingSuggestion !== undefined)) clearSuggestion()
        speaking = level.isSpeechDetected
        return
      }
      case 'state':
        update({ state: event.event.state, issue: event.event.issue, kind: engine.kind })
        if (event.event.state !== 'listening') ears.set({ english: false, chinese: false })
        return
      case 'route':
        update({ route: event.event })
        return
      case 'timing':
        return
    }
  }
  const unsubscribe = engine.subscribe(onEvent)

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
    subscribeLevel: (set) => {
      levelSetters.add(set)
      return () => {
        levelSetters.delete(set)
      }
    },
    start,
    toggle: async () => {
      const current = snapshot.get()
      if (current.paused) {
        update({ paused: false })
        await start()
        return
      }
      if (current.state === 'error') {
        await start()
        return
      }
      update({ paused: true })
      clearSuggestion()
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
    engineChanged: () => {
      clearSuggestion()
      feed.clear()
      recent.length = 0
      update({ kind: engine.kind, issue: 'none', route: undefined })
    },
    dispose: () => {
      clearSuggestion()
      unsubscribe()
      feed.dispose()
      levelSetters.clear()
    },
  }
}
