// The app's `Speech` (src/app/speech.ts) on the native player: replaces `createStubSpeech`. Chinese
// goes through the core's speech (recording, cached natural clip, Gemini clip, device voice); English
// and explicit clips play directly. `getPlaying().durationMs` is the real length once the sound starts.
// A play that cannot make a sound (no voice for its language: an Android phone without Chinese voice data, an iPhone
// whose Mandarin voice is gone, and no clip to play instead) is not silent to the owner: `getUnplayable()` names it
// for a moment, and its sound pair says so in its own place.

import { UNPLAYABLE_SHOWN_MS, type Speech, type SpeechPlaying, type SpeechTarget, type SpeechUnplayable } from '../app/speech'
import { SLOW_RATE, type Speech as CoreSpeech } from '../core/speech'
import type { PlatformSpeechPlayer } from './speechPlayer'

export interface PlatformSpeechOptions {
  readonly player: PlatformSpeechPlayer
  /** The core's speech, built with the same player (`createSpeech({ player, cache, learning, gemini })`). */
  readonly speech: Pick<CoreSpeech, 'play' | 'stop'>
}

const MS_PER_CHINESE_CHAR = 260
const MS_PER_ENGLISH_CHAR = 65
/** Length changes smaller than this do not re-render the sound buttons. */
const DURATION_EPSILON_MS = 40

export function createPlatformSpeech({ player, speech }: PlatformSpeechOptions): Speech {
  let playing: SpeechPlaying | undefined
  let unplayable: SpeechUnplayable | undefined
  let unplayableTimer: ReturnType<typeof setTimeout> | undefined
  let pending: { id: number; target: SpeechTarget; nativeId: number | undefined; resolve: () => void } | undefined
  let plays = 0
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of [...listeners]) listener()
  }

  const finish = (id: number) => {
    if (pending?.id !== id) return
    const done = pending.resolve
    pending = undefined
    playing = undefined
    notify()
    done()
  }

  /** The play `id` made no sound: say so for a moment (the caller notifies). */
  const markUnplayable = (id: number, target: SpeechTarget) => {
    if (unplayableTimer !== undefined) clearTimeout(unplayableTimer)
    unplayable = { target, id }
    unplayableTimer = setTimeout(() => {
      unplayableTimer = undefined
      if (unplayable?.id !== id) return
      unplayable = undefined
      notify()
    }, UNPLAYABLE_SHOWN_MS)
  }

  const setDuration = (id: number, durationMs: number) => {
    if (playing === undefined || playing.id !== id) return
    if (Math.abs(playing.durationMs - durationMs) < DURATION_EPSILON_MS) return
    playing = { ...playing, durationMs }
    notify()
  }

  // A play that could not start at all (id 0) ends through `begin` resolving undefined, so a clip that cannot
  // open can still fall back to the voice.
  // A voice found missing only after the play began (Android's engine) ends it as `unplayable`; a stop or a newer
  // play never does.
  player.onEnd((end) => {
    if (pending === undefined || end.id !== pending.nativeId) return
    if (end.unplayable) markUnplayable(pending.id, pending.target)
    finish(pending.id)
  })
  player.onProgress((progress) => {
    if (pending !== undefined && progress.id === pending.nativeId) setDuration(pending.id, progress.durationMs)
  })

  const begin = async (target: SpeechTarget, slow: boolean) => {
    const rate = slow ? SLOW_RATE : 1
    if (target.audioPath !== undefined && target.audioPath.length > 0) {
      // A clip that is gone from the phone: the device voice says the text instead.
      return player.start(target.audioPath, rate) ?? player.speakIn(target.text, target.language === 'en' ? 'en-US' : 'zh-CN', rate)
    }
    if (target.language === 'en') return player.speakIn(target.text, 'en-US', rate)
    const source = await speech.play(target.text, slow ? 'slow' : 'normal')
    return source === null ? undefined : player.current()
  }

  const stop = () => {
    speech.stop()
    player.stop()
    if (pending !== undefined) finish(pending.id)
  }

  return {
    play: (input, options) => {
      if (pending !== undefined) finish(pending.id)
      const target: SpeechTarget = typeof input === 'string' ? { text: input } : input
      const slow = options?.slow === true
      plays += 1
      const id = plays
      if (unplayable !== undefined) {
        if (unplayableTimer !== undefined) clearTimeout(unplayableTimer)
        unplayableTimer = undefined
        unplayable = undefined
      }
      const perChar = (target.language ?? 'zh') === 'zh' ? MS_PER_CHINESE_CHAR : MS_PER_ENGLISH_CHAR
      playing = { target, slow, durationMs: Math.max(400, target.text.length * perChar) * (slow ? 1 / SLOW_RATE : 1), id }
      notify()
      return new Promise<void>((resolve) => {
        pending = { id, target, nativeId: undefined, resolve }
        begin(target, slow).then(
          (started) => {
            if (pending?.id !== id) return
            if (started === undefined) {
              markUnplayable(id, target)
              finish(id)
              return
            }
            pending.nativeId = started.id
            setDuration(id, started.durationMs)
          },
          () => {
            if (pending?.id !== id) return
            markUnplayable(id, target)
            finish(id)
          },
        )
      })
    },
    stop,
    getPlaying: () => playing,
    getUnplayable: () => unplayable,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
