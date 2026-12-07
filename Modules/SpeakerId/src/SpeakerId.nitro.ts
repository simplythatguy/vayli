import { Android, iOS, type HybridObject } from 'nitro-core'
import type { SegmentHints } from './types/SegmentHints'
import type { SpeakerChange } from './types/SpeakerChange'
import type { SpeakerDecision } from './types/SpeakerDecision'
import type { SpeakerIdStats } from './types/SpeakerIdStats'
import type { SpeakerInfo } from './types/SpeakerInfo'
import type { SpeakerSubscription } from './types/SpeakerSubscription'

export * from '#nitro/SpeakerId'

/**
 * Passive speaker identity (docs/speaker-id.md). Learns voices from what it hears, with no
 * enrollment, and remembers them as numbers on this device only.
 *
 * Audio reaches it natively: the live engine posts each voiced segment in-process (iOS
 * `TingSpeakerSegment` notification), so no audio passes through JavaScript. `addSegment` and
 * `addSegmentFromFile` exist for tools and tests. Every instance shares one native worker.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridSpeakerId' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridSpeakerId' } })
export declare class SpeakerId extends HybridObject {
  public constructor()

  /** False on Android (not built yet) and when the model is missing; every call is then inert. */
  readonly isAvailable: boolean

  /** Loads the model and the saved voices off the main thread. Safe to call more than once. */
  prepare(): Promise<SpeakerIdStats>

  /** A listening session begins (counts toward "the owner is present in every session"). */
  beginSession(): void

  /** 16-bit little-endian mono PCM at 16 kHz. For tools and tests; the engine feeds audio natively. */
  addSegment(pcm: ArrayBuffer, startMs: number, endMs: number, hints: SegmentHints): Promise<SpeakerDecision>

  /** A 16 kHz mono 16-bit WAV, or `[fromMs, toMs)` of it. For tests on the simulator. */
  addSegmentFromFile(path: string, fromMs: number, toMs: number, hints: SegmentHints): Promise<SpeakerDecision>

  getSpeakers(): SpeakerInfo[]

  /** "This is me"; `undefined`: none of these is me (the app stops treating that voice as the owner). */
  setOwner(speakerId?: string): void
  /** A name the owner gave; `undefined` clears it. */
  rename(speakerId: string, name?: string): void
  /** "These are the same person": `fromId` joins `intoId`. */
  merge(fromId: string, intoId: string): void
  /** Deletes one voiceprint. */
  forget(speakerId: string): void
  /** Deletes every voiceprint and the file that holds them. */
  forgetAll(): Promise<void>

  getStats(): SpeakerIdStats

  addOnDecisionListener(listener: (decision: SpeakerDecision) => void): SpeakerSubscription
  addOnChangeListener(listener: (change: SpeakerChange) => void): SpeakerSubscription
}
