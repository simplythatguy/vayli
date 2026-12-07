// Text button (13.4): 48 tall, `en.button` label, optional 18–22 leading icon with a 6 gap.
// `ink` for an action, `inkSecondary` for an escape ("Mark known", "Try the demo").

import { memo } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import { color, en, size } from '../theme/tokens'
import { a11yProps, type A11y } from './a11y'
import { Icon, type IconName } from './Icon'
import { forcedPressStyle, usePress } from './press'

export interface TextButtonProps {
  readonly label: string
  readonly icon?: IconName
  readonly iconSize?: number
  readonly onPress?: () => void
  readonly tone?: 'action' | 'escape'
  readonly disabled?: boolean
  /** Rows inside a scroll view pass 'tap' so a drag still scrolls. */
  readonly pressMode?: 'hold' | 'tap'
  readonly forcePressed?: boolean
  readonly a11y?: A11y
  /** Where it sits in a column: at the start edge (default) or on the centre line (centred compositions). */
  readonly align?: 'start' | 'center'
}

export const TextButton = memo(function TextButton(props: TextButtonProps) {
  const { label, icon, iconSize = 20, onPress, tone = 'action', disabled = false } = props
  const press = { onPress, disabled, mode: props.pressMode }
  const recognizers = usePress(press)
  const forced = props.forcePressed === true ? forcedPressStyle(press) : undefined
  const ink = disabled ? color.inkDisabled : tone === 'escape' ? color.inkSecondary : color.ink

  return (
    <View
      gestureRecognizers={recognizers}
      layout={{
        height: size.minTarget,
        paddingHorizontal: 8,
        marginHorizontal: -8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        alignSelf: props.align === 'center' ? 'center' : 'flex-start',
      }}
      style={{ background: forced?.background, cornerRadius: 12, scale: forced?.scale }}
      {...a11yProps(props.a11y ?? { label, role: 'button', state: { disabled } })}
    >
      {icon !== undefined ? <Icon name={icon} size={iconSize} color={ink} /> : null}
      <Text
        fontSize={en.button.size}
        lineHeight={en.button.lineHeight}
        fontWeight={en.button.weight}
        color={ink}
        numberOfLines={1}
        iosRenderer="core-text"
      >
        {label}
      </Text>
    </View>
  )
})
