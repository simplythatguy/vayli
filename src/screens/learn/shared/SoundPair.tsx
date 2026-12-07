// Sound pair (DESIGN-SYSTEM 13.19) for Learn, Phrases and Search: play, then play slowly, as two bare
// icon buttons. The regular form is the Live builder's `SoundPair` (src/screens/live/SoundPair.tsx);
// this file adds the two forms only Learn needs: the large pair on the front of the listening card
// (72 × 72, glyph 32) and the disabled pair while a speaking card records.

import { memo, useCallback } from 'react'
import { View } from 'nitro-ui-renderer'
import type { SpeechTarget } from '../../../app/services'
import { color } from '../../../theme/tokens'
import { haptic, IconButton } from '../../../ui'
import { SoundPair as LiveSoundPair } from '../../live/SoundPair'
import { useDeps } from './deps'

const LARGE = 72
const LARGE_GLYPH = 32
const SLACK = (48 - 24) / 2

export interface SoundPairProps {
  readonly target: SpeechTarget
  readonly size?: 'regular' | 'large'
  readonly disabled?: boolean
  readonly ink?: number
  readonly align?: 'start' | 'end'
  readonly label?: string
}

export const SoundPair = memo(function SoundPair(props: SoundPairProps) {
  const { target, size = 'regular', disabled = false, ink = color.ink, align, label } = props
  const { speech } = useDeps()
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
    [speech, target],
  )
  const normal = useCallback(() => play(false), [play])
  const slowly = useCallback(() => play(true), [play])

  if (size === 'regular' && !disabled) return <LiveSoundPair target={target} ink={ink} align={align} label={label} />

  const name = label ?? target.text
  if (size === 'large') {
    // IconButton's hit is 48 or 56; the large pair is two 72 squares with 32 glyphs.
    return (
      <View layout={{ flexDirection: 'row' }}>
        {[normal, slowly].map((onPress, i) => (
          <View key={i} layout={{ width: LARGE, height: LARGE, alignItems: 'center', justifyContent: 'center' }}>
            <IconButton
              icon={i === 0 ? 'replay' : 'slower'}
              label={i === 0 ? `Play ${name}` : `Play ${name} slowly`}
              hit={56}
              glyph={LARGE_GLYPH}
              color={ink}
              disabled={disabled}
              onPress={onPress}
            />
          </View>
        ))}
      </View>
    )
  }
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 4, ...(align === 'start' ? { marginLeft: -SLACK } : align === 'end' ? { marginRight: -SLACK } : {}) }}>
      <IconButton icon="replay" label={`Play ${name}`} disabled color={ink} />
      <IconButton icon="slower" label={`Play ${name} slowly`} disabled color={ink} />
    </View>
  )
})
