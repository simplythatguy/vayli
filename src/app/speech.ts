// Plays a word or phrase aloud, at normal speed or slowly. The app's player is the platform module's
// (`createPlatformSpeech`, src/app/services.ts). `createStubSpeech` only tracks what is "playing" for as
// long as the audio would last; it is for tests and fixtures.

export interface SpeechTarget {
  readonly text: string
  /** Defaults to Chinese. */
  readonly language?: 'zh' | 'en'
  /** A recorded clip of the line (from the conversation log); played instead of synthesis when present. */
  readonly audioPath?: string
}

export interface SpeechPlaying {
  readonly target: SpeechTarget
  readonly slow: boolean
  /** How long it plays, so a sound button can draw its playback line at the speed of the audio. */
  readonly durationMs: number
  /** New on every play. */
  readonly id: number
}

/** A play that could make no sound (no voice for its language on this phone, and no clip to play instead). */
export interface SpeechUnplayable {
  readonly target: SpeechTarget
  /** The play's id. */
  readonly id: number
}

/** How long a sound pair shows that its play made no sound, before it comes back. */
export const UNPLAYABLE_SHOWN_MS = 4000

export interface Speech {
  /** Starts playing (stopping anything already playing); resolves when it ends or is stopped. */
  play(target: string | SpeechTarget, options?: { slow?: boolean }): Promise<void>
  stop(): void
  /** What is playing now, or undefined. */
  getPlaying(): SpeechPlaying | undefined
  /** The last play, while it could make no sound: for `UNPLAYABLE_SHOWN_MS`, or until the next play. */
  getUnplayable(): SpeechUnplayable | undefined
  subscribe(listener: () => void): () => void
}

const MS_PER_CHINESE_CHAR = 260
const MS_PER_ENGLISH_CHAR = 65
const SLOW_FACTOR = 1.8

export function createStubSpeech(): Speech {
  let playing: SpeechPlaying | undefined
  let plays = 0
  let finish: (() => void) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of [...listeners]) listener()
  }

  const stop = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    const done = finish
    finish = undefined
    if (playing === undefined) return
    playing = undefined
    notify()
    done?.()
  }

  return {
    play: (input, options) => {
      stop()
      const target = typeof input === 'string' ? { text: input } : input
      const slow = options?.slow === true
      const perChar = (target.language ?? 'zh') === 'zh' ? MS_PER_CHINESE_CHAR : MS_PER_ENGLISH_CHAR
      const duration = Math.max(400, target.text.length * perChar) * (slow ? SLOW_FACTOR : 1)
      plays += 1
      playing = { target, slow, durationMs: duration, id: plays }
      notify()
      return new Promise<void>((resolve) => {
        finish = resolve
        timer = setTimeout(stop, duration)
      })
    },
    stop,
    getPlaying: () => playing,
    getUnplayable: () => undefined,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
