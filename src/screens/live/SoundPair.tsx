// The kit's sound pair (13.19) connected to the app's speech service: play at normal speed or slowly,
// tap either while it plays to stop it, and the playing glyph draws its playback line at the speed of the
// audio. Every screen that plays a word or phrase uses this (or `useSpeechPair` with the kit pair).
import { memo, useCallback, useSyncExternalStore } from 'react'
import { speech, type SpeechTarget } from '../../app/services'
import { haptic, SoundPair as KitSoundPair, type SoundPairPlaying } from '../../ui'

/** What the speech service is playing for `target`, and the `onPlay(slow)` handler for a sound pair. */
export function useSpeechPair(target: SpeechTarget): { playing: SoundPairPlaying | undefined; onPlay: (slow: boolean) => void } {
  const current = useSyncExternalStore(speech.subscribe, speech.getPlaying)
  const mine = current !== undefined && current.target.text === target.text ? current : undefined
  const onPlay = useCallback(
    (slow: boolean) => {
      const now = speech.getPlaying()
      if (now !== undefined && now.target.text === target.text) {
        speech.stop()
        haptic('selection')
        return
      }
      void speech.play(target, { slow })
    },
    [target],
  )
  return { playing: mine === undefined ? undefined : { slow: mine.slow, durationMs: mine.durationMs, id: mine.id }, onPlay }
}

export interface SoundPairProps {
  readonly target: SpeechTarget
  /** `ink` by default; `inkSecondary` inside the reply suggestion. */
  readonly ink?: number
  /** Pull the pair out by its hit slack so the glyph lines up with a text edge. */
  readonly align?: 'start' | 'end'
  readonly label?: string
  /** `large` only on the front of the listening card. */
  readonly size?: 'regular' | 'large'
  /** While the microphone records on a speaking card. */
  readonly disabled?: boolean
}

export const SoundPair = memo(function SoundPair({ target, ink, align, label, size, disabled }: SoundPairProps) {
  const { playing, onPlay } = useSpeechPair(target)
  return (
    <KitSoundPair
      onPlay={onPlay}
      label={label ?? target.text}
      {...(playing === undefined ? {} : { playing })}
      {...(ink === undefined ? {} : { ink })}
      {...(align === undefined ? {} : { align })}
      {...(size === undefined ? {} : { size })}
      {...(disabled === undefined ? {} : { disabled })}
    />
  )
})
