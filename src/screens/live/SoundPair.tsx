// The kit's sound pair (13.19) connected to the app's speech service: play at normal speed or slowly,
// tap either while it plays to stop it, and the playing glyph draws its playback line at the speed of the
// audio. Every screen that plays a word or phrase uses this (or `useSpeechPair` with the kit pair).
// A play that could make no sound shows "No voice" in the pair's place for a moment (`SpeechUnplayable`). Where the
// phone has a screen to add voices (Android), that moment shows "Get voice" instead, which opens it; nowhere else.
import { memo, useCallback, useSyncExternalStore } from 'react'
import { device } from '../../app/device'
import { speech, type SpeechTarget } from '../../app/services'
import { haptic, SoundPair as KitSoundPair, type SoundPairNotice, type SoundPairPlaying } from '../../ui'

export type { SoundPairNotice }

/** The system's screen for adding a voice; set by `installPlatform` (Android only). */
export interface VoiceInstallRoute {
  available(): boolean
  install(): boolean
}
let voiceInstaller: VoiceInstallRoute | undefined
export function setVoiceInstaller(installer: VoiceInstallRoute | undefined): void {
  voiceInstaller = installer
}

/** The pair's words when its play made no sound: short on screen, the whole reason to the screen reader. */
export function unplayableNotice(target: SpeechTarget, installer: VoiceInstallRoute | undefined = voiceInstaller): SoundPairNotice {
  const language = (target.language ?? 'zh') === 'zh' ? 'Chinese' : 'English'
  const missing = `No ${language} voice on this ${device.name}`
  if (installer === undefined || !installer.available()) return { text: 'No voice', spoken: missing }
  return { text: 'Get voice', spoken: `${missing}. Get voice`, action: () => void installer.install() }
}

/** What the speech service is playing for `target`, the `onPlay(slow)` handler for a sound pair, and its notice. */
export function useSpeechPair(target: SpeechTarget): { playing: SoundPairPlaying | undefined; onPlay: (slow: boolean) => void; notice: SoundPairNotice | undefined } {
  const current = useSyncExternalStore(speech.subscribe, speech.getPlaying)
  const silent = useSyncExternalStore(speech.subscribe, speech.getUnplayable)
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
  return {
    playing: mine === undefined ? undefined : { slow: mine.slow, durationMs: mine.durationMs, id: mine.id },
    onPlay,
    notice: silent !== undefined && silent.target.text === target.text ? unplayableNotice(silent.target) : undefined,
  }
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
  const { playing, onPlay, notice } = useSpeechPair(target)
  return (
    <KitSoundPair
      onPlay={onPlay}
      {...(notice === undefined ? {} : { notice })}
      label={label ?? target.text}
      {...(playing === undefined ? {} : { playing })}
      {...(ink === undefined ? {} : { ink })}
      {...(align === undefined ? {} : { align })}
      {...(size === undefined ? {} : { size })}
      {...(disabled === undefined ? {} : { disabled })}
    />
  )
})
