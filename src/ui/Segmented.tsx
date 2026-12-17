// Segmented choice (13.11): options as plain text, 20 apart, each a 48-tall hit area. Selected: `ink`,
// medium, a 16 check before it; unselected: `inkQuiet`. Every option reserves the check's room, so choosing
// never moves a label. The check does not slide between options: the old one goes and the new one comes into
// focus in its own option's slot (docs/MOTION.md: nothing moves).

import { memo } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from './Text'
import { en, size } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { a11yProps } from './a11y'
import { haptic } from './haptics'
import { Icon } from './Icon'
import { Reveal } from './motion/Reveal'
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
}: {
  readonly label: string
  readonly selected: boolean
  readonly onPress: () => void
}) {
  const c = useColors()
  const recognizers = usePress({ onPress, scale: false })
  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ minHeight: size.minTarget, paddingLeft: CHECK + CHECK_GAP, justifyContent: 'center' }}
      {...a11yProps({ label, role: 'button', state: { selected } })}
    >
      {selected ? (
        <Reveal step="stateChange" layout={{ position: 'absolute', left: 0, top: (size.minTarget - CHECK) / 2 }} isUserInteractionEnabled={false}>
          <Icon name="check" size={CHECK} color={c.ink} />
        </Reveal>
      ) : null}
      <Text
        fontSize={en.body.size}
        lineHeight={en.body.lineHeight}
        fontWeight={selected ? 'medium' : 'regular'}
        color={selected ? c.ink : c.inkQuiet}
        numberOfLines={1}
        iosRenderer="core-text"
      >
        {label}
      </Text>
    </View>
  )
})

export function Segmented<T extends string>({ options, value, onChange }: SegmentedProps<T>) {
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
        />
      ))}
    </View>
  )
}
