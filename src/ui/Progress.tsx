// Progress (13.15): linear, 4 thick, radius 2. Active `primary`, a 4 gap, then the `track` remainder,
// with a 4 stop dot in `primary` at the end (the track is below 3:1, so the dot is required). The count
// ("4 of 18", `en.meta`) sits in a 56-wide end-aligned frame so changing digits never shift the bar.

import { memo } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from './Text'
import { scaled, useUiTextScale } from './textSize'
import { en, size, space } from '../theme/tokens'
import { useColors } from '../theme/scheme'
import { a11yProps } from './a11y'
import { progressFraction } from './math'

export interface ProgressProps {
  readonly done: number
  readonly total: number
  /** Spoken name, e.g. "Review progress". */
  readonly label?: string
}

const COUNT_WIDTH = 56

export const Progress = memo(function Progress({ done, total, label = 'Progress' }: ProgressProps) {
  const c = useColors()
  const countWidth = scaled(COUNT_WIDTH, useUiTextScale())
  const f = progressFraction(done, total)
  const { thickness, gap, stop } = size.progress
  const count = `${done} of ${total}`
  return (
    <View
      layout={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s12 }}
      {...a11yProps({ label, role: 'progress', value: count })}
    >
      <View layout={{ flex: 1, height: thickness, flexDirection: 'row' }}>
        <View layout={{ flex: f, height: thickness }} style={{ background: c.primary, cornerRadius: thickness / 2 }} />
        {f > 0 && f < 1 ? <View layout={{ width: gap }} /> : null}
        <View layout={{ flex: 1 - f, height: thickness }} style={{ background: c.track, cornerRadius: thickness / 2 }} />
        <View
          layout={{ position: 'absolute', right: 0, top: (thickness - stop) / 2, width: stop, height: stop }}
          style={{ background: c.primary, cornerRadius: stop / 2 }}
        />
      </View>
      <View layout={{ width: countWidth, alignItems: 'flex-end' }}>
        <Text
          fontSize={en.meta.size}
          lineHeight={en.meta.lineHeight}
          fontWeight={en.meta.weight}
          color={c.inkTertiary}
          numberOfLines={1}
          iosRenderer="core-text"
        >
          {count}
        </Text>
      </View>
    </View>
  )
})
