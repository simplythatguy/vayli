import { Android, iOS, type HybridObject } from 'nitro-core'
import type { PlatformSubscription } from './types/PlatformSubscription'
import type { PlaybackEnd } from './types/PlaybackEnd'
import type { PlaybackProgress } from './types/PlaybackProgress'
import type { PlaybackStart } from './types/PlaybackStart'
import type { SessionUse } from './types/SessionUse'
import type { SpeechLanguage } from './types/SpeechLanguage'
import type { VoiceInfo } from './types/VoiceInfo'

export * from '#nitro/SoundPlayer'

/**
 * Plays one word or phrase at a time: an audio file time-stretched with the pitch kept (iOS
 * AVAudioEngine + AVAudioUnitTimePitch; Android MediaPlayer PlaybackParams), or text in the
 * on-device voice. Each play stops the one before, which then reports `completed: false`.
 *
 * While a sound is audible, iOS posts `TingPlatformPlayback` (NotificationCenter) so the live
 * interpreter can keep it out of the translation (docs/platform.md).
 */
@iOS({ language: 'swift', implementation: { className: 'HybridSoundPlayer' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridSoundPlayer' } })
export declare class SoundPlayer extends HybridObject {
  public constructor()
  /**
   * Plays a WAV (or any format the platform decodes) at `rate` × speed with the pitch unchanged.
   * Opens the file before returning, so the duration is exact. Throws when it cannot be read.
   */
  playFile(path: string, rate: number, session: SessionUse): PlaybackStart
  /**
   * Speaks `text` with the best installed voice for `language` at `rate` × its normal speaking
   * rate. Throws when no voice for the language is installed.
   */
  speak(text: string, language: SpeechLanguage, rate: number, session: SessionUse): PlaybackStart
  /** Stops what is playing. Does nothing when nothing is. */
  stop(): void
  /** Where the current sound is now. Cheap; safe to read every frame. */
  getProgress(): PlaybackProgress
  /** The voice `speak` would use for `language`, or undefined when none is installed. */
  voiceFor(language: SpeechLanguage): VoiceInfo | undefined
  /**
   * Diagnostics (iOS): writes everything the player outputs, after the time-pitch unit and mixer, to a
   * WAV at `path` until called again without one. Throws on Android.
   */
  recordOutput(path?: string): void
  addOnFinishedListener(listener: (event: PlaybackEnd) => void): PlatformSubscription
  /** About ten times a second while something plays. */
  addOnProgressListener(listener: (event: PlaybackProgress) => void): PlatformSubscription
}
