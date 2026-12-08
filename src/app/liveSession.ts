// The one live session behind the Live screen: it owns the transcript feed, follows the engine's real
// state, route and per-ear activity, starts and pauses listening, and holds the reply suggestion.
// Screens read it through narrow stores so a caption never re-renders anything but its own line.
import { OWNER_SPEAKER, type ConversationLine, type LearningCore, type Reply } from '../core'
import type { LiveConfig, LiveEngine, LiveEvent, SpeakerEvent } from '../live/types'
import type { SpeakerDecision } from '../speakers'
import { haptic, type LineWord, type MeterFrame } from '../ui'
import { budsDevice, GUESS_ACCEPTED_AFTER_TURNS, modeFor, type BudsMemory } from './buds'
import { staticLineWords } from './lineWords'
import type { Voices } from './voices'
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
/** How long after the last voiced moment the meter still says voice (`VoiceActivity.presenceHangoverSamples`). */
const METER_VOICE_HANGOVER_MS = 250
/** The same for the level events' `isSpeechDetected` (the detector's own end, `VoiceActivity.hangoverFrames`). */
const LEVEL_VOICE_HANGOVER_MS = 600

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
  /** How many AirPods each pair was worn with, and whether Motion access was asked for (src/app/buds.ts). */
  readonly buds?: BudsMemory
  /** Speaker recognition (src/app/voices.ts): turn sides and names from the voice. Absent or inactive: by language. */
  readonly voices?: Voices
  /** Wall clock (ms); tests pass their own. */
  readonly now?: () => number
  /** Timers for the feed (a short line's hold). Defaults to the runtime's. */
  readonly schedule?: (run: () => void, ms: number) => () => void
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
  /**
   * Tone practice needs the microphone for one attempt. When live listening holds it, the engine lends it and keeps
   * both translation sessions open (no reconnect afterwards); an engine that cannot is paused instead (it reconnects,
   * about a second, when given back). Resolves with the function that gives the microphone back, or undefined when
   * nothing was listening to it.
   */
  lendMicrophone(): Promise<(() => void) | undefined>
  allowMicrophone(): Promise<void>
  /**
   * The owner says both AirPods are in (the ear row's correction when the engine guessed one): one AirPod
   * each, in place, until AirPods connect or disconnect again. Settings keep `auto`.
   */
  correctBuds(): void
  /** "This is me" on a turn's name line: the voice of that turn (sure or not) is the owner's (docs/speaker-id.md §8.5). */
  claimTurn(turnId: string): void
  /** The name of a turn's voice ("Lin", "Speaker 2"), when speaker recognition knows it; renames go to that voice. */
  voiceName(turnId: string): string | undefined
  /** Renames the voice of a turn. False when the turn has no known voice (then the app-wide name applies). */
  renameVoice(turnId: string, name: string): boolean
  /** The engine was swapped (new key): clear the demo lines and listen with the new engine. */
  engineChanged(): void
  dispose(): void
}

/** The engine's speaker event as the module's decision (the same fields; `segmentId` is not passed on). */
export function decisionOf(event: SpeakerEvent): SpeakerDecision {
  const status = event.status === 'confirmed' || event.status === 'provisional' ? event.status : 'unknown'
  return {
    segmentId: 0,
    utteranceId: event.utteranceId,
    startMs: event.startMs,
    endMs: event.endMs,
    ...(event.speakerId === undefined ? {} : { speakerId: event.speakerId }),
    ...(event.likelySpeakerId === undefined ? {} : { likelySpeakerId: event.likelySpeakerId }),
    status,
    reason: event.reason as SpeakerDecision['reason'],
    confidence: event.confidence,
    isOwner: event.isOwner,
    ownerProbability: event.ownerProbability,
    speechSeconds: event.speechSeconds,
    isFinal: event.isFinal,
    revisesEarlier: event.revisesEarlier,
    decidedAtMs: event.timestampMs,
  }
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
  /** Finished turns heard while the bud count was a guess and the owner did not correct it. */
  let guessTurns = 0
  /** AirPods were seen and Motion access was never asked for: ask at the next quiet moment. */
  let motionDue = false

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

  /**
   * Head tracking is how the engine knows a bud is worn and in which ear (docs/live-engine.md §4); it needs Motion
   * access, which the engine never asks for. Asked once, the first time AirPods are on the route, when nobody is
   * speaking while Ting listens.
   */
  const askMotionAccess = () => {
    if (!motionDue || speaking || snapshot.get().state !== 'listening' || deps.buds === undefined) return
    motionDue = false
    deps.buds.markMotionAsked()
    void engine.requestHeadMotionAccess?.().catch(() => false)
  }

  /** The guessed bud count kept through a conversation: the owner wears the count it guessed (one AirPod). */
  const noteGuessKept = () => {
    const route = snapshot.get().route
    if (route?.isModeGuess !== true || snapshot.get().state !== 'listening' || deps.buds === undefined) return
    const device = budsDevice(route)
    if (device === undefined || route.activeMode !== 'earsAndSpeaker') return
    guessTurns += 1
    if (guessTurns < GUESS_ACCEPTED_AFTER_TURNS) return
    deps.buds.remember(device, 'one')
    engine.setOutputMode?.(modeFor('one'))
    update({ route: { ...route, isModeGuess: false, budsInEar: 'one' } })
  }

  /** Called on every level event and by a timer: settles silence, the conversation and due glosses. */
  const checkPause = () => {
    const quietFor = now() - lastSpeechAt
    const silent = !speaking && quietFor >= PAUSE_MS
    const conversation = !snapshot.get().paused && quietFor < CONVERSATION_QUIET_MS
    activity.set({ silent, conversation })
    if (silent) askMotionAccess()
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
    noteGuessKept()
    // The remembered pair's quiet offer lasts until the first turn has finished.
    if (snapshot.get().budsOffer === true) update({ budsOffer: false })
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

  const voices = deps.voices?.active === true ? deps.voices : undefined
  const feed = new LiveFeed({
    core,
    speakerName: deps.speakerName,
    ...(voices === undefined
      ? {}
      : { speakers: voices.turns, ownerUnknown: () => voices.ownerUnknown(), isOwnerVoice: (id: string) => voices.speakers().some((s) => s.id === id && s.isOwner) }),
    shouldLog: () => engine.kind === 'native',
    ...(deps.schedule === undefined ? {} : { schedule: deps.schedule }),
    onTurnFinal,
    onLogged: (utterance) => {
      if (!deps.saveClips() || engine.kind !== 'native') return
      engine.saveClip(utterance.id).then(
        (path) => core.log.update(utterance.id, { audioPath: path }),
        () => {},
      )
    },
    // A line decided a reaction leaves the log: its clip goes too (after its save, on the engine's queue).
    onUnlogged: (id) => {
      if (engine.kind === 'native') engine.deleteClip?.(id).catch(() => {})
    },
    // The engine holds a short line's translated voice until the feed has decided what the line is.
    onReactionDecided: (id, outcome) => engine.resolveReaction?.(id, outcome),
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
          // The detector itself: voice until 600 ms after the last voiced moment.
          feed.hear(level.isSpeechDetected, level.timestampMs, LEVEL_VOICE_HANGOVER_MS)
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
      case 'route': {
        let route = event.event
        const device = budsDevice(route)
        if (device !== undefined && deps.buds !== undefined && engine.kind === 'native') {
          if (!deps.buds.motionAsked() && engine.requestHeadMotionAccess !== undefined) motionDue = true
          // These AirPods were worn this way before: play that, with no guess to correct.
          const remembered = route.isModeGuess === true ? deps.buds.count(device) : undefined
          if (remembered !== undefined && engine.setOutputMode !== undefined) {
            engine.setOutputMode(modeFor(remembered))
            route = { ...route, isModeGuess: false, budsInEar: remembered }
            // Remembered as one AirPod and connecting again: "both are in" stays one tap away, quietly, until the first
            // turn has finished (the owner may have found the other one). Never again for the same connection.
            const before = snapshot.get().route
            if (remembered === 'one' && (before === undefined || budsDevice(before) !== device)) {
              update({ route, budsOffer: true })
            }
          }
        }
        if (device === undefined && snapshot.get().budsOffer === true) update({ budsOffer: false })
        if (route.isModeGuess !== true || budsDevice(snapshot.get().route ?? route) !== device) guessTurns = 0
        update({ route })
        checkPause()
        return
      }
      // A reaction said over the speaker leaves their text; a voice mark paces the lead line's words.
      case 'reaction':
      case 'voice':
        feed.handle(event)
        return
      case 'timing':
        return
      default:
        event satisfies never
    }
  }
  const unsubscribe = engine.subscribe(onEvent)
  // Who spoke (docs/live-engine.md §4i): the engine passes the module's early and final decisions on.
  const stopSpeakers = voices === undefined ? undefined : engine.subscribeSpeakers?.((event) => voices.addDecision(decisionOf(event)))
  const stopLabels = voices?.onLabels((updates) => feed.relabel(updates.map((u) => u.turnId)))
  // A rename or "this is me" changes names and who may be offered "This is me".
  const stopVoices = voices?.subscribe(() => feed.relabel(feed.getLines().map((line) => line.id)))
  const stopMeter = engine.subscribeMeter?.((m) => {
    const frame: MeterFrame = { bands: m.bands, voice: m.isVoice && !m.isPhoneSpeaking }
    for (const set of meterSetters) set(frame)
    // How long each line has been spoken, so that only a line short in speech is held (calm transcript 11.11).
    feed.hear(m.isVoice, m.timestampMs, METER_VOICE_HANGOVER_MS, m.isPhoneSpeaking)
  })

  const start = async () => {
    if (!deps.ready() || snapshot.get().paused) return
    update({ kind: engine.kind })
    await engine.start(deps.config())
  }

  const toggle = async () => {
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
  }

  const lendMicrophone = async (): Promise<(() => void) | undefined> => {
    const current = snapshot.get()
    // The demo engine never opens the microphone; an engine paused by the owner or not started holds nothing.
    if (engine.kind !== 'native' || current.paused) return undefined
    if (current.state !== 'listening' && current.state !== 'reconnecting' && current.state !== 'paused') return undefined
    if (engine.holdMicrophone !== undefined && (await engine.holdMicrophone(true))) {
      let given = false
      return () => {
        if (given) return
        given = true
        void engine.holdMicrophone?.(false)
      }
    }
    await toggle()
    let given = false
    return () => {
      if (given) return
      given = true
      if (snapshot.get().paused) void toggle()
    }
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
    toggle,
    lendMicrophone,
    allowMicrophone: async () => {
      const granted = await deps.requestMicrophonePermission()
      if (granted) {
        update({ issue: 'none', micRefused: false })
        await start()
      } else {
        update({ micRefused: true })
      }
    },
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
      if (id === undefined || voices === undefined) return
      haptic('selection')
      voices.setOwner(id)
    },
    correctBuds: () => {
      haptic('selection')
      const route = snapshot.get().route
      const device = route === undefined ? undefined : budsDevice(route)
      if (device !== undefined) deps.buds?.remember(device, 'two')
      guessTurns = 0
      if (snapshot.get().budsOffer === true) update({ budsOffer: false })
      engine.setOutputMode?.(modeFor('two'))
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
      stopSpeakers?.()
      stopLabels?.()
      stopVoices?.()
      feed.dispose()
      meterSetters.clear()
    },
  }
}
