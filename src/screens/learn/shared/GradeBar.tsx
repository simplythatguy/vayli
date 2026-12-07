// The grade bar on a revealed card (DESIGN-SYSTEM 14.5): four equal cells, Again, Hard, Good, Easy.
// Good is the white pill; the others are text, each filling its whole cell so the target is as large
// as the pill. A selection haptic plays on every grade.

import { memo } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import type { ReviewRating } from '../../../core'
import { color, en, size, space } from '../../../theme/tokens'
import { a11yProps, haptic, Pill, usePress } from '../../../ui'

const LABELS: Readonly<Record<ReviewRating, string>> = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' }

const Cell = memo(function Cell({ rating, onGrade }: { readonly rating: ReviewRating; readonly onGrade: (r: ReviewRating) => void }) {
  const recognizers = usePress({ onPress: () => onGrade(rating) })
  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ flex: 1, height: size.pill, alignItems: 'center', justifyContent: 'center' }}
      style={{ cornerRadius: size.pill / 2 }}
      {...a11yProps({ label: LABELS[rating], role: 'button' })}
    >
      <Text fontSize={en.button.size} lineHeight={en.button.lineHeight} fontWeight={en.button.weight} color={color.ink} numberOfLines={1} iosRenderer="core-text">
        {LABELS[rating]}
      </Text>
    </View>
  )
})

export const GradeBar = memo(function GradeBar({ onGrade }: { readonly onGrade: (rating: ReviewRating) => void }) {
  const choose = (rating: ReviewRating) => {
    haptic('selection')
    onGrade(rating)
  }
  return (
    <View layout={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s8 }}>
      <Cell rating={1} onGrade={choose} />
      <Cell rating={2} onGrade={choose} />
      <View layout={{ flex: 1 }}>
        <Pill label={LABELS[3]} width="100%" onPress={() => choose(3)} />
      </View>
      <Cell rating={4} onGrade={choose} />
    </View>
  )
})
