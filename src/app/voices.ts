// The app's side of speaker recognition (docs/speaker-id.md §8). The native module learns voices passively and
// decides who said each utterance; this service keeps the live feed's turns in step with those decisions
// (`TurnSpeakers`: a turn's side is fixed when it opens, only its name may arrive or change later), and gives the
// Speakers page and Data page the voiceprints to rename, merge, forget and mark as the owner.
// Without the module (Android, Bun, a build without it) `active` is false and the app keeps the language rule.
import type { SpeakerChange, SpeakerDecision, SpeakerInfo, SpeakerSubscription } from 'app-speakerid'
import { TurnSpeakers, type LabelUpdate } from '../speakers/turnSpeakers'

/** The part of the native `SpeakerId` the app uses; fixtures and tests pass their own. */
export interface VoiceBook {
  readonly isAvailable: boolean
  prepare(): Promise<unknown>
  getSpeakers(): SpeakerInfo[]
  setOwner(speakerId?: string): void
  rename(speakerId: string, name?: string): void
  merge(fromId: string, intoId: string): void
  forget(speakerId: string): void
  forgetAll(): Promise<void>
  addOnDecisionListener(listener: (decision: SpeakerDecision) => void): SpeakerSubscription
  addOnChangeListener(listener: (change: SpeakerChange) => void): SpeakerSubscription
}

export interface Voices {
  /** Speaker recognition is running: turns take their side and name from the voice. */
  readonly active: boolean
  readonly turns: TurnSpeakers
  /** The voiceprints, most recently heard first. A new array after any change. */
  speakers(): readonly SpeakerInfo[]
  /** The owner is not known surely yet: a turn's name offers "this is me". */
  ownerUnknown(): boolean
  subscribe(listener: () => void): () => void
  /** A decision for an utterance (the engine passes the module's decisions on as `speaker` events). */
  addDecision(decision: SpeakerDecision): void
  /** Label changes for turns on screen; the live feed rebuilds those turns' speaker lines. */
  onLabels(listener: (updates: readonly LabelUpdate[]) => void): () => void
  rename(id: string, name: string | undefined): void
  merge(fromId: string, intoId: string): void
  forget(id: string): void
  forgetAll(): Promise<void>
  /** "This is me" (`id`) or "Not me" (undefined, on the inferred owner). */
  setOwner(id: string | undefined): void
  dispose(): void
}

const byRecent = (a: SpeakerInfo, b: SpeakerInfo) => b.lastHeardAt - a.lastHeardAt

export function createVoices(book: VoiceBook | undefined): Voices {
  const turns = new TurnSpeakers()
  const active = book?.isAvailable === true
  const listeners = new Set<() => void>()
  const labelListeners = new Set<(updates: readonly LabelUpdate[]) => void>()
  let list: readonly SpeakerInfo[] = []
  const publish = (updates: readonly LabelUpdate[]) => {
    if (updates.length > 0) for (const listener of [...labelListeners]) listener(updates)
  }
  const reload = () => {
    if (!active || book === undefined) return
    list = [...book.getSpeakers()].sort(byRecent)
    publish(turns.setSpeakers([...list]))
    for (const listener of [...listeners]) listener()
  }
  const subscriptions: SpeakerSubscription[] = []
  if (active && book !== undefined) {
    // Decisions come through the live engine (one source, in utterance order); the module's own decision events
    // are for tools.
    subscriptions.push(
      book.addOnChangeListener((change) => {
        reload()
        publish(turns.applyChange(change))
      }),
    )
    reload()
  }
  const act = (run: (b: VoiceBook) => void) => {
    if (!active || book === undefined) return
    run(book)
    // The module also sends a change event; reading now keeps the page in step even if it is late.
    reload()
  }
  return {
    active,
    turns,
    speakers: () => list,
    addDecision: (decision) => {
      if (active) publish(turns.addDecision(decision))
    },
    ownerUnknown: () => active && !list.some((s) => s.isOwner && s.ownerConfidence >= 0.8),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    onLabels: (listener) => {
      labelListeners.add(listener)
      return () => void labelListeners.delete(listener)
    },
    rename: (id, name) => act((b) => b.rename(id, name === undefined || name.trim() === '' ? undefined : name.trim())),
    merge: (fromId, intoId) => act((b) => b.merge(fromId, intoId)),
    forget: (id) => act((b) => b.forget(id)),
    forgetAll: async () => {
      if (!active || book === undefined) return
      await book.forgetAll()
      reload()
    },
    setOwner: (id) => act((b) => b.setOwner(id)),
    dispose: () => {
      for (const s of subscriptions) s.remove()
      listeners.clear()
      labelListeners.clear()
    },
  }
}

// --- Fixtures: an in-memory voice book with the module's behaviour, for development screenshots and tests. ---

export type VoicesFixture = 'unknown' | 'provisional' | 'confirmed' | 'owner'

const HOUR = 60 * 60 * 1000

function info(partial: Partial<SpeakerInfo> & Pick<SpeakerInfo, 'id'>): SpeakerInfo {
  return {
    status: 'confirmed',
    isOwner: false,
    ownerConfidence: 0,
    ownerSource: 'none',
    englishSeconds: 0,
    chineseSeconds: 0,
    totalSeconds: 0,
    firstHeardAt: 0,
    lastHeardAt: 0,
    ...partial,
  }
}

/**
 * The household at four stages of learning: `unknown` (nothing learned yet), `provisional` (one voice heard, not yet
 * confirmed), `confirmed` (Lin and Speaker 2 known, the owner not yet), `owner` (the owner found too).
 */
export function fixtureVoiceBook(stage: VoicesFixture, now: number = Date.now()): VoiceBook & { emitDecision(d: SpeakerDecision): void } {
  let speakers: SpeakerInfo[] = []
  if (stage === 'provisional') speakers = [info({ id: 'v1', status: 'provisional', chineseSeconds: 6, totalSeconds: 6, lastHeardAt: now - 60_000 })]
  if (stage === 'confirmed' || stage === 'owner') {
    speakers = [
      info({ id: 'v1', number: 1, name: 'Lin', chineseSeconds: 412, englishSeconds: 38, totalSeconds: 450, firstHeardAt: now - 72 * HOUR, lastHeardAt: now - 2 * 60_000 }),
      info({ id: 'v2', number: 2, chineseSeconds: 96, totalSeconds: 96, firstHeardAt: now - 30 * HOUR, lastHeardAt: now - 20 * HOUR }),
      info({
        id: 'v3',
        number: 3,
        englishSeconds: 630,
        chineseSeconds: 44,
        totalSeconds: 674,
        firstHeardAt: now - 72 * HOUR,
        lastHeardAt: now - 60_000,
        ...(stage === 'owner' ? { isOwner: true, ownerConfidence: 0.93, ownerSource: 'auto' as const } : { ownerConfidence: 0.55 }),
      }),
    ]
  }
  const decisionListeners = new Set<(d: SpeakerDecision) => void>()
  const changeListeners = new Set<(c: SpeakerChange) => void>()
  const change = (kind: SpeakerChange['kind'], speakerId?: string, intoId?: string) => {
    const owner = speakers.find((s) => s.isOwner)
    for (const l of [...changeListeners]) l({ kind, ...(speakerId === undefined ? {} : { speakerId }), ...(intoId === undefined ? {} : { intoId }), ownerConfidence: owner?.ownerConfidence ?? 0, timestampMs: Date.now() })
  }
  const edit = (id: string, patch: Partial<SpeakerInfo>) => {
    speakers = speakers.map((s) => (s.id === id ? { ...s, ...patch } : s))
  }
  return {
    isAvailable: true,
    prepare: async () => ({}),
    getSpeakers: () => speakers.map((s) => ({ ...s })),
    setOwner: (id) => {
      speakers = speakers.map((s) =>
        id === undefined
          ? s.isOwner
            ? { ...s, isOwner: false, ownerConfidence: 0, ownerSource: 'user' as const }
            : s
          : { ...s, isOwner: s.id === id, ownerConfidence: s.id === id ? 1 : 0, ownerSource: s.id === id ? ('user' as const) : s.ownerSource },
      )
      change('ownerChanged', id)
    },
    rename: (id, name) => {
      edit(id, name === undefined ? { name: undefined } : { name })
      change('renamed', id)
    },
    merge: (fromId, intoId) => {
      const from = speakers.find((s) => s.id === fromId)
      const into = speakers.find((s) => s.id === intoId)
      if (from === undefined || into === undefined) return
      edit(intoId, {
        englishSeconds: into.englishSeconds + from.englishSeconds,
        chineseSeconds: into.chineseSeconds + from.chineseSeconds,
        totalSeconds: into.totalSeconds + from.totalSeconds,
        lastHeardAt: Math.max(into.lastHeardAt, from.lastHeardAt),
        firstHeardAt: Math.min(into.firstHeardAt, from.firstHeardAt),
      })
      speakers = speakers.filter((s) => s.id !== fromId)
      change('merged', fromId, intoId)
    },
    forget: (id) => {
      speakers = speakers.filter((s) => s.id !== id)
      change('forgotten', id)
    },
    forgetAll: async () => {
      const ids = speakers.map((s) => s.id)
      speakers = []
      for (const id of ids) change('forgotten', id)
    },
    addOnDecisionListener: (l) => {
      decisionListeners.add(l)
      return { remove: () => void decisionListeners.delete(l) }
    },
    addOnChangeListener: (l) => {
      changeListeners.add(l)
      return { remove: () => void changeListeners.delete(l) }
    },
    emitDecision: (d) => {
      for (const l of [...decisionListeners]) l(d)
    },
  }
}

/** A sure decision for an utterance, as the module sends it (fixtures and tests). */
export function decisionFor(utteranceId: string, speakerId: string | undefined, options: Partial<SpeakerDecision> = {}): SpeakerDecision {
  return {
    segmentId: 0,
    utteranceId,
    startMs: 0,
    endMs: 1500,
    ...(speakerId === undefined ? {} : { speakerId }),
    status: speakerId === undefined ? 'unknown' : 'confirmed',
    reason: speakerId === undefined ? 'tooShort' : 'match',
    confidence: speakerId === undefined ? 0 : 0.86,
    isOwner: false,
    ownerProbability: 0,
    speechSeconds: 1.5,
    isFinal: true,
    revisesEarlier: false,
    decidedAtMs: 0,
    ...options,
  }
}
