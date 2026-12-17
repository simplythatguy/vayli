// Text button (13.4): 48 tall, `en.button` label, optional 18–22 leading icon with a 6 gap.
// `ink` for an action, `inkSecondary` for an escape ("Mark known", "Try the demo").

import { memo, useRef } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from './Text'
import { en, size } from '../theme/tokens'
import { useColors, useMaterial } from '../theme/scheme'
import { surfaceMode } from './Glass'
import { MaterialFill } from './Material'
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
  /** Floats over content ("Latest"): the capsule is drawn in the app's material. */
  readonly surface?: boolean
  /** Where it sits in a column: at the start edge (default) or on the centre line (centred compositions). */
  readonly align?: 'start' | 'center'
}

const CAPSULE_PAD = 12
const CAPSULE_HEIGHT = 40

export const TextButton = memo(function TextButton(props: TextButtonProps) {
  const c = useColors()
  const m = useMaterial()
  const { label, icon, iconSize = 20, onPress, tone = 'action', disabled = false } = props
  const press = { onPress, disabled, mode: props.pressMode }
  // Pressed (13.3): a capsule, the label's bounds + 12 each side and 40 tall, centred in the 48 hit area.
  const layer = useRef(null)
  // Floating over content ("Latest"): the capsule is the app's material (owner, 2026-12-07).
  const onSurface = props.surface === true && surfaceMode() !== 'flat'
  const recognizers = usePress({ ...press, layer })
  const forced = props.forcePressed === true ? forcedPressStyle(press) : undefined
  const ink = disabled ? c.inkDisabled : tone === 'escape' ? c.inkSecondary : c.ink

  return (
    <View
      gestureRecognizers={recognizers}
      layout={{
        // A floor, not a height: at a large system text size the label wraps and the button grows.
        minHeight: size.minTarget,
        marginHorizontal: -CAPSULE_PAD,
        justifyContent: 'center',
        alignSelf: props.align === 'center' ? 'center' : 'flex-start',
      }}
      {...a11yProps(props.a11y ?? { label, role: 'button', state: { disabled } })}
    >
      <View
        layout={{ minHeight: CAPSULE_HEIGHT, paddingHorizontal: CAPSULE_PAD, flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, ...(onSurface ? { overflow: 'hidden' as const } : {}) }}
        style={{ cornerRadius: CAPSULE_HEIGHT / 2, ...(onSurface ? { borderColor: m.edge.color, borderWidth: m.edge.width } : {}) }}
      >
        {onSurface ? <MaterialFill kind="control" /> : null}
        <View
          ref={layer}
          isUserInteractionEnabled={false}
          layout={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
          style={{ background: forced?.background, cornerRadius: CAPSULE_HEIGHT / 2 }}
        />
        {icon !== undefined ? <Icon name={icon} size={iconSize} color={ink} /> : null}
        <Text
          fontSize={en.button.size}
          lineHeight={en.button.lineHeight}
          fontWeight={en.button.weight}
          color={ink}
          layout={{ flexShrink: 1 }}
          iosRenderer="label"
        >
          {label}
        </Text>
      </View>
    </View>
  )
})
