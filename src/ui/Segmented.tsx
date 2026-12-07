// Segmented choice (13.11): options as plain text, 20 apart, each a 48-tall hit area. Selected: `ink`,
// medium, a 16 check before it; unselected: `inkQuiet`. One check moves between options with
// `fastSpatial`. Every option reserves the check's room, so choosing never moves a label.

import { memo, useLayoutEffect, useRef } from 'react'
import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { color, en, motion, size } from '../theme/tokens'
import { a11yProps } from './a11y'
import { haptic } from './haptics'
import { Icon } from './Icon'
import { animateSpatial } from './motion'
import { usePress } from './press'

const CHECK = 16
const CHECK_GAP = 4
const OPTION_GAP = 20

export interface SegmentedOption<T extends string> {
  readonly value: T
  readonly label: string
}

export interface SegmentedProps<T extends string> {
  readonly options: readonly SegmentedOption<T>[]
  readonly value: T
  readonly onChange: (value: T) => void
}

const Option = memo(function Option({
  label,
  selected,
  onPress,
  register,
}: {
  readonly label: string
  readonly selected: boolean
  readonly onPress: () => void
  readonly register: (view: ViewRef | null) => void
}) {
  const recognizers = usePress({ onPress, scale: false })
  return (
    <View
      ref={register}
      gestureRecognizers={recognizers}
      layout={{ height: size.minTarget, paddingLeft: CHECK + CHECK_GAP, justifyContent: 'center' }}
      {...a11yProps({ label, role: 'button', state: { selected } })}
    >
      <Text
        fontSize={en.body.size}
        lineHeight={en.body.lineHeight}
        fontWeight={selected ? 'medium' : 'regular'}
        color={selected ? color.ink : color.inkQuiet}
        numberOfLines={1}
        iosRenderer="core-text"
      >
        {label}
      </Text>
    </View>
  )
})

export function Segmented<T extends string>({ options, value, onChange }: SegmentedProps<T>) {
  const views = useRef(new Map<string, ViewRef | null>())
  const check = useRef<ViewRef | null>(null)
  const placed = useRef(false)

  useLayoutEffect(() => {
    const target = views.current.get(value)
    const c = check.current
    if (target == null || c === null) return
    const x = target.getFrame().x
    if (!placed.current) {
      placed.current = true
      c.setTranslation(x, 0, 0)
      return
    }
    animateSpatial(c, motion.fastSpatial, () => c.setTranslation(x, 0, 0))
  }, [value])

  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: OPTION_GAP }}>
      {options.map((o) => (
        <Option
          key={o.value}
          label={o.label}
          selected={o.value === value}
          onPress={() => {
            if (o.value === value) return
            haptic('selection')
            onChange(o.value)
          }}
          register={(v) => {
            views.current.set(o.value, v)
          }}
        />
      ))}
      <View
        ref={check}
        layout={{ position: 'absolute', left: 0, top: (size.minTarget - CHECK) / 2 }}
        isUserInteractionEnabled={false}
      >
        <Icon name="check" size={CHECK} color={color.ink} />
      </View>
    </View>
  )
}
