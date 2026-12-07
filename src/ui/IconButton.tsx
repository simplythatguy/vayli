// Icon button (13.3): no container; hit area 56 in bars, 48 elsewhere; glyph 24 in `ink`.
// Pressed: a white 10% circle and scale 0.97. An optional badge sits top-trailing (the Learn icon).
// While a sound plays (`playback`), a 2 pt line under the glyph draws across at the speed of the audio
// (docs/MOTION.md, "Sound controls"): normal and slow are told apart by how fast it travels.

import { memo, useMemo } from 'react'
import { View } from 'nitro-ui-renderer'
import { color, size } from '../theme/tokens'
import { a11yProps } from './a11y'
import { Badge } from './Badge'
import { Icon, type IconName } from './Icon'
import { haptic } from './haptics'
import { MotionViewHost } from './motion/native'
import { entranceOf } from './motion/timing'
import { isReducedMotion } from './settings'
import { forcedPressStyle, usePress } from './press'

export interface IconButtonProps {
  readonly icon: IconName
  /** Required: icon-only controls need a spoken name ("More", "Back", "Learn, 12 due"). */
  readonly label: string
  readonly onPress?: () => void
  /** 56 in the bottom bar, 48 elsewhere; 72 for the large sound pair (13.19). */
  readonly hit?: 48 | 56 | 72
  /** A hit area wider than tall (the sound pair's 52 × 48). Defaults to `hit`. */
  readonly hitWidth?: number
  readonly glyph?: number
  readonly color?: number
  readonly badge?: number
  readonly disabled?: boolean
  /** A toggle plays a selection haptic when pressed. */
  readonly toggles?: boolean
  /** Keeps the pressed circle showing, e.g. while its menu is open (live-11). */
  readonly active?: boolean
  readonly forcePressed?: boolean
  /** A sound this button started is playing: its length and an id that changes on every play. */
  readonly playback?: { readonly durationMs: number; readonly id: number | string }
}

const PLAY_LINE = 2

/** The playback line: drawn left to right over the clip's real length (linear: it is time). */
const PlaybackLine = memo(function PlaybackLine({ durationMs, width, top, ink }: { readonly durationMs: number; readonly width: number; readonly top: number; readonly ink: number }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const entrance = useMemo(
    () => entranceOf({ look: { reveal: 0 }, duration: durationMs / 1000, ease: 'linear' }, 0, 0, isReducedMotion()),
    [],
  )
  return (
    <MotionViewHost entrance={entrance} layout={{ position: 'absolute', top, width, height: PLAY_LINE }} isUserInteractionEnabled={false}>
      <View layout={{ flex: 1 }} style={{ background: ink, cornerRadius: PLAY_LINE / 2 }} />
    </MotionViewHost>
  )
})

export const IconButton = memo(function IconButton(props: IconButtonProps) {
  const { icon, label, onPress, hit = 48, glyph = size.icon, badge, disabled = false, toggles = false, active = false } = props
  const width = props.hitWidth ?? hit
  const rest = active ? color.pressedOnPage : undefined
  const press = {
    onPress:
      onPress === undefined
        ? undefined
        : () => {
            if (toggles) haptic('selection')
            onPress()
          },
    disabled,
    rest,
  }
  const recognizers = usePress(press)
  const forced = props.forcePressed === true ? forcedPressStyle(press) : undefined
  const ink = disabled ? color.inkDisabled : props.color ?? color.ink
  const spoken = badge !== undefined && badge > 0 ? `${label}, ${badge} due` : label

  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ width, height: hit, alignItems: 'center', justifyContent: 'center' }}
      style={{ background: forced?.background ?? rest, cornerRadius: hit / 2, scale: forced?.scale }}
      {...a11yProps({ label: spoken, role: 'button', state: { disabled } })}
    >
      <Icon name={icon} size={glyph} color={ink} />
      {props.playback !== undefined ? (
        <PlaybackLine key={props.playback.id} durationMs={props.playback.durationMs} width={glyph} top={hit / 2 + glyph / 2 + 4} ink={ink} />
      ) : null}
      {badge !== undefined ? (
        <View layout={{ position: 'absolute', top: hit === 56 ? 8 : 4, left: width / 2 + 2 }} isUserInteractionEnabled={false}>
          <Badge count={badge} />
        </View>
      ) : null}
    </View>
  )
})
