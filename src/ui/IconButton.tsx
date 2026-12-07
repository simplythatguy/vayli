// Icon button (13.3): no container; hit area 56 in bars, 48 elsewhere; glyph 24 in `ink`.
// Pressed (calm transcript 13.3): a 10% circle centred on the glyph, 48 in a 56 hit area and 44 in a 48 one, so it
// never reaches a neighbour (the sound pair's two circles are 8 apart). Nothing scales. An optional badge sits top-trailing (the Learn icon).
// While a sound plays (`playback`), a 2 pt line under the glyph draws across at the speed of the audio
// (docs/MOTION.md, "Sound controls"): normal and slow are told apart by how fast it travels.

import { memo, useMemo, useRef } from 'react'
import { View } from 'nitro-ui-renderer'
import { press as sizeToken, size } from '../theme/tokens'
import { useColors, useMaterial } from '../theme/scheme'
import { surfaceMode } from './Glass'
import { MaterialFill } from './Material'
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
  /** Floats over content: the circle is drawn in the app's material (bottom bar, over the transcript). */
  readonly surface?: boolean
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
  const c = useColors()
  const m = useMaterial()
  const { icon, label, onPress, hit = 48, glyph = size.icon, badge, disabled = false, toggles = false, active = false } = props
  const width = props.hitWidth ?? hit
  const rest = active ? c.pressedOnPage : undefined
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
  const layer = useRef(null)
  const recognizers = usePress({ ...press, layer })
  const forced = props.forcePressed === true ? forcedPressStyle(press) : undefined
  const circle = hit === 48 ? sizeToken.circle : hit - 8
  // Floating over content (the bottom bar, over the transcript): the circle is the app's material (owner, 2026-12-07).
  const onSurface = props.surface === true && surfaceMode() !== 'flat'
  const ink = disabled ? c.inkDisabled : props.color ?? c.ink
  const spoken = badge !== undefined && badge > 0 ? `${label}, ${badge} due` : label

  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ width, height: hit, alignItems: 'center', justifyContent: 'center' }}
      {...a11yProps({ label: spoken, role: 'button', state: { disabled } })}
    >
      <View
        layout={{ width: circle, height: circle, alignItems: 'center', justifyContent: 'center', ...(onSurface ? { overflow: 'hidden' as const } : {}) }}
        style={{ cornerRadius: circle / 2, ...(onSurface ? { borderColor: m.edge.color, borderWidth: m.edge.width } : {}) }}
      >
        {onSurface ? <MaterialFill kind="control" /> : null}
        <View
          ref={layer}
          isUserInteractionEnabled={false}
          layout={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
          style={{ background: forced?.background ?? rest, cornerRadius: circle / 2 }}
        />
        <Icon name={icon} size={glyph} color={ink} />
      </View>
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
