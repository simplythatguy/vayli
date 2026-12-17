// The core's `SpeechPlayer` on the native SoundPlayer (Modules/Platform). Adds what the sound buttons
// need: the length of what is playing, progress, and the end of each play by id.

import { SoundPlayer, type PlaybackEnd, type PlaybackProgress, type PlaybackStart, type SessionUse, type SpeechLanguage } from 'app-platform'
import type { SpeechPlayer } from '../core/speech'

export type NativeSoundPlayer = Pick<SoundPlayer, 'playFile' | 'speak' | 'stop' | 'getProgress' | 'addOnFinishedListener' | 'addOnProgressListener'>

export interface PlatformSpeechPlayer extends SpeechPlayer {
  /** `playFile` that reports what started, or undefined when the file cannot be played. */
  start(path: string, rate: number): PlaybackStart | undefined
  /** Speaks in either on-device voice; undefined when no voice for the language is installed. */
  speakIn(text: string, language: SpeechLanguage, rate: number): PlaybackStart | undefined
  /** The sound started last, until it ends. */
  current(): PlaybackStart | undefined
  /** Where the current sound is (id 0 when nothing plays). Cheap enough to read every frame. */
  progress(): PlaybackProgress
  /** About ten times a second while a sound plays. Returns unsubscribe. */
  onProgress(listener: (progress: PlaybackProgress) => void): () => void
  /** Every end, with the play's id and whether it ran to the end. Returns unsubscribe. */
  onEnd(listener: (end: PlaybackEnd) => void): () => void
}

export interface PlatformSpeechPlayerOptions {
  /** Defaults to a new native SoundPlayer. */
  readonly native?: NativeSoundPlayer
  /**
   * True while the live interpreter runs. Then sounds play through its audio session untouched
   * (`shared`); otherwise the player sets up and releases a playback session (`own`).
   */
  readonly liveActive?: () => boolean
  /** A file that cannot be opened or a missing voice. Defaults to `console.warn`. */
  readonly onError?: (error: unknown) => void
}

export function createPlatformSpeechPlayer(options: PlatformSpeechPlayerOptions = {}): PlatformSpeechPlayer {
  const native = options.native ?? new SoundPlayer()
  const session = (): SessionUse => (options.liveActive?.() === true ? 'shared' : 'own')
  const report = options.onError ?? ((error: unknown) => console.warn('[platform] sound', error))
  const ends = new Set<(end: PlaybackEnd) => void>()
  let current: PlaybackStart | undefined

  native.addOnFinishedListener((end) => {
    if (current?.id === end.id) current = undefined
    for (const listener of [...ends]) listener(end)
  })

  /** A play that could not start still ends, so a waiting caller or a playing button resets. */
  const failed = (error: unknown): undefined => {
    report(error)
    current = undefined
    const end: PlaybackEnd = { id: 0, completed: false, unplayable: true }
    for (const listener of [...ends]) listener(end)
    return undefined
  }

  const run = (begin: () => PlaybackStart): PlaybackStart | undefined => {
    try {
      current = begin()
      return current
    } catch (error) {
      return failed(error)
    }
  }

  const player: PlatformSpeechPlayer = {
    start: (path, rate) => run(() => native.playFile(path, rate, session())),
    speakIn: (text, language, rate) => run(() => native.speak(text, language, rate, session())),
    playFile: (path, rate) => {
      player.start(path, rate)
    },
    speak: (text, rate) => {
      player.speakIn(text, 'zh-CN', rate)
    },
    stop: () => native.stop(),
    current: () => current,
    progress: () => native.getProgress(),
    onProgress: (listener) => {
      const subscription = native.addOnProgressListener(listener)
      return () => subscription.remove()
    },
    onEnd: (listener) => {
      ends.add(listener)
      return () => {
        ends.delete(listener)
      }
    },
    onFinished: (listener) => player.onEnd(() => listener()),
  }
  return player
}
