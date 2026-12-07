// Icon button (13.3): no container; hit area 56 in bars, 48 elsewhere; glyph 24 in `ink`.
// Pressed: a white 10% circle and scale 0.96. An optional badge sits top-trailing (the Learn icon).

import { memo } from 'react'
import { View } from 'nitro-ui-renderer'
import { color, size } from '../theme/tokens'
import { a11yProps } from './a11y'
import { Badge } from './Badge'
import { Icon, type IconName } from './Icon'
import { haptic } from './haptics'
import { forcedPressStyle, usePress } from './press'

export interface IconButtonProps {
  readonly icon: IconName
  /** Required: icon-only controls need a spoken name ("More", "Back", "Learn, 12 due"). */
  readonly label: string
  readonly onPress?: () => void
  /** 56 in the bottom bar, 48 elsewhere. */
  readonly hit?: 48 | 56
  readonly glyph?: number
  readonly color?: number
  readonly badge?: number
  readonly disabled?: boolean
  /** A toggle plays a selection haptic when pressed. */
  readonly toggles?: boolean
  /** Keeps the pressed circle showing, e.g. while its menu is open (live-11). */
  readonly active?: boolean
  readonly forcePressed?: boolean
}

export const IconButton = memo(function IconButton(props: IconButtonProps) {
  const { icon, label, onPress, hit = 48, glyph = size.icon, badge, disabled = false, toggles = false, active = false } = props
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
      layout={{ width: hit, height: hit, alignItems: 'center', justifyContent: 'center' }}
      style={{ background: forced?.background ?? rest, cornerRadius: hit / 2, scale: forced?.scale }}
      {...a11yProps({ label: spoken, role: 'button', state: { disabled } })}
    >
      <Icon name={icon} size={glyph} color={ink} />
      {badge !== undefined ? (
        <View layout={{ position: 'absolute', top: hit === 56 ? 8 : 4, left: hit / 2 + 2 }} isUserInteractionEnabled={false}>
          <Badge count={badge} />
        </View>
      ) : null}
    </View>
  )
})
