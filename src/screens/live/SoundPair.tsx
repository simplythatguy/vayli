// Sound pair (design system 13.19): play at normal speed, then play slowly, as two bare icon buttons on
// one centre line. Tapping either while it plays stops it. Built here because the kit has no sound pair
// yet; exported for every screen that plays a word or phrase.
import { memo, useCallback } from 'react'
import { View } from 'nitro-ui-renderer'
import { speech, type SpeechTarget } from '../../app/services'
import { color } from '../../theme/tokens'
import { haptic, IconButton } from '../../ui'

export interface SoundPairProps {
  readonly target: SpeechTarget
  /** `ink` by default; `inkSecondary` inside the reply suggestion. */
  readonly ink?: number
  /** Pull the pair out by its hit slack so the glyph lines up with a text edge. */
  readonly align?: 'start' | 'end'
  readonly label?: string
}

/** Hit slack between a 48 hit area and its 24 glyph. */
const SLACK = (48 - 24) / 2

export const SoundPair = memo(function SoundPair({ target, ink = color.ink, align, label }: SoundPairProps) {
  const play = useCallback(
    (slow: boolean) => {
      const playing = speech.getPlaying()
      if (playing !== undefined && playing.target.text === target.text) {
        speech.stop()
        haptic('selection')
        return
      }
      void speech.play(target, { slow })
    },
    [target],
  )
  const normal = useCallback(() => play(false), [play])
  const slowly = useCallback(() => play(true), [play])
  const name = label ?? target.text
  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        ...(align === 'start' ? { marginLeft: -SLACK } : align === 'end' ? { marginRight: -SLACK } : {}),
        gap: 0,
      }}
    >
      <IconButton icon="replay" label={`Play ${name}`} hit={48} color={ink} onPress={normal} />
      <IconButton icon="slower" label={`Play ${name} slowly`} hit={48} color={ink} onPress={slowly} />
    </View>
  )
})
