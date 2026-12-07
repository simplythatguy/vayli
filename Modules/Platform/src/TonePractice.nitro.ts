import { Android, iOS, type HybridObject } from 'nitro-core'
import type { MicrophoneAccess } from './types/MicrophoneAccess'
import type { PlatformSubscription } from './types/PlatformSubscription'
import type { ToneAttempt } from './types/ToneAttempt'
import type { ToneRecordOptions } from './types/ToneRecordOptions'
import type { ToneStopReason } from './types/ToneStopReason'
import type { ToneTrace } from './types/ToneTrace'

export * from '#nitro/TonePractice'

/**
 * Records one spoken attempt at a phrase and judges each syllable's tone from its pitch shape
 * (docs/platform.md, "Tone practice"). The audio never leaves the device and is not saved. One
 * attempt at a time.
 *
 * The microphone belongs to the live interpreter while it listens: `start` rejects while its audio
 * session is active (`TingLiveSessionActive`), and an attempt in progress ends if live listening
 * starts. The app pauses live listening for the length of an attempt.
 *
 * iOS only for now. On Android every call rejects with "not built on Android".
 */
@iOS({ language: 'swift', implementation: { className: 'HybridTonePractice' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridTonePractice' } })
export declare class TonePractice extends HybridObject {
  public constructor()
  readonly microphoneAccess: MicrophoneAccess
  /** Shows the system prompt when undetermined. Resolves true when granted. */
  requestMicrophoneAccess(): Promise<boolean>
  /**
   * Starts recording an attempt at a phrase whose syllables have `tones` (spoken tones after tone
   * changes: 1–4, 5 neutral). Asks for the microphone first when undetermined. Rejects when access
   * is denied, live listening holds the microphone, an attempt is already running, or the audio
   * session cannot start.
   */
  start(tones: number[], options: ToneRecordOptions): Promise<void>
  /** Stops recording (if it has not stopped by itself) and resolves with the analysis. */
  finish(): Promise<ToneAttempt>
  /** Stops and discards the attempt. */
  cancel(): void
  /** The same analysis on a WAV file, for tests. */
  analyzeFile(path: string, tones: number[]): Promise<ToneAttempt>
  /** Forgets the learned range of the speaker's voice. */
  resetSpeaker(): void
  /** Each syllable's pitch while recording, once per syllable, as soon as it is finished. */
  addOnTraceListener(listener: (trace: ToneTrace) => void): PlatformSubscription
  /** The attempt stopped recording by itself (silence, no speech, length); `finish()` returns its result. */
  addOnStopListener(listener: (reason: ToneStopReason) => void): PlatformSubscription
}
