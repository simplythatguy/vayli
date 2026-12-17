// Primary pill (13.1), outlined toggle pill (13.2) and the destructive pill (14.8 delete sheet).
// At most one per screen. It is the only `primary` fill in the app (white in dark, black in light).
// Motion (docs/MOTION.md, "Saving"): the shape re-rounds and the fill lets go (critically damped), and
// the label and icon refocus in place ("Save" → "✓ Saved"). Nothing pops.

import { memo, useRef } from 'react'
import { View, type LayoutLength, type ViewRef } from 'nitro-ui-renderer'
import { Text } from './Text'
import { en, motion, radius, size, space } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { a11yProps, type A11y } from './a11y'
import { transparent } from './color'
import { Icon, type IconName } from './Icon'
import { stepIn } from './motion/animate'
import { useChange } from './motion/hooks'
import { MotionViewHost, type MotionView } from './motion/native'
import { useMorph } from './morph'
import { forcedPressStyle, usePress } from './press'
import { Spinner } from './Spinner'

const BORDER = 1.5

export interface PillProps {
  readonly label: string
  readonly icon?: IconName
  readonly onPress?: () => void
  /** Outlined toggle state (13.2), e.g. "Saved". The change morphs: radius 28 → 16, fill → outline. */
  readonly toggled?: boolean
  /** Fills with `error` for a destructive confirmation. The only place `error` fills anything. */
  readonly destructive?: boolean
  /** Shows a spinner in place of the icon; the label says what is happening ("Checking"). */
  readonly loading?: boolean
  readonly disabled?: boolean
  /** Width: defaults to filling the row (flex 1). */
  readonly width?: LayoutLength
  /** Gallery only: draw the pressed state. */
  readonly forcePressed?: boolean
  readonly a11y?: A11y
}

export const Pill = memo(function Pill(props: PillProps) {
  const c = useColors()
  const { label, icon, onPress, toggled = false, destructive = false, loading = false, disabled = false, width } = props
  const ref = useRef<ViewRef | null>(null)

  const filled = !toggled && !disabled
  const fill = !filled ? transparent : destructive ? c.error : c.primary
  // A filled pill has no border colour: its fill reaches the edge. A border in the resting fill stayed behind as a
  // white ring when the press layer greyed the fill (round 3, seen with the touch self-test).
  const border = disabled ? c.track : toggled ? c.outline : transparent
  const ink = disabled ? c.inkDisabled : filled ? c.onPrimary : c.ink
  const cornerRadius = toggled ? radius.large : size.pill / 2

  useMorph(ref, { radius: cornerRadius, fill }, motion.fastSpatial, motion.fastEffects)
  const content = useRef<MotionView | null>(null)
  useChange(`${toggled ? 1 : 0}|${loading ? 1 : 0}|${label}`, () => {
    // Refocus, no cross-fade: the label's width changes, and a cross-fade would double-expose it.
    stepIn(content.current, 'stateChange')
  })

  const press = { onPress, disabled: disabled || loading, rest: fill, lightFill: filled }
  const recognizers = usePress(press)
  const forced = props.forcePressed === true ? forcedPressStyle(press) : undefined
  const leading: IconName | undefined = toggled ? 'check' : icon

  return (
    <View
      ref={ref}
      gestureRecognizers={recognizers}
      layout={{
        // A floor: at a large system text size the label wraps and the pill grows; it keeps its 28 corners.
        minHeight: size.pill,
        paddingVertical: space.s8,
        flex: width === undefined ? 1 : undefined,
        width,
        paddingHorizontal: size.pillPadding,
        borderWidth: BORDER,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: space.s8,
      }}
      style={{
        background: forced?.background ?? fill,
        borderColor: border,
        cornerRadius,
        cornerCurve: 'continuous',
        scale: forced?.scale,
      }}
      {...a11yProps(
        props.a11y ?? {
          label,
          role: toggled ? 'toggle' : 'button',
          state: { disabled, busy: loading, checked: toggled ? true : undefined },
        },
      )}
    >
      <MotionViewHost
        ref={content}
        layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.s8, flexShrink: 1 }}
        isUserInteractionEnabled={false}
      >
        {loading ? (
          <Spinner color={ink} a11y={{ hidden: true }} />
        ) : leading !== undefined ? (
          <Icon name={leading} size={size.iconSmall} color={ink} />
        ) : null}
        <Text
          fontSize={en.button.size}
          lineHeight={en.button.lineHeight}
          fontWeight={en.button.weight}
          color={ink}
          textAlign="center"
          layout={{ flexShrink: 1 }}
          iosRenderer="label"
        >
          {label}
        </Text>
      </MotionViewHost>
    </View>
  )
})
