// The grade bar on a revealed card (DESIGN-SYSTEM 14.5): four equal cells, Again, Hard, Good, Easy.
// Good is the primary pill; the others are text, each filling its whole cell so the target is as large
// as the pill. A selection haptic plays on every grade.
// Good is drawn here as a filled cell in the pill's colours: the kit Pill keeps its 24 side padding, which
// leaves "Good" no room in a quarter of the bar (seen on the simulator as "G…").

import { memo } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from '../../../ui/Text'
import type { ReviewRating } from '../../../core'
import { en, size, space } from '../../../theme/tokens'
import { useColors } from '../../../theme/scheme'
import { a11yProps, haptic, usePress } from '../../../ui'

const LABELS: Readonly<Record<ReviewRating, string>> = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' }

const Cell = memo(function Cell({ rating, onGrade, primary = false, quiet = false }: { readonly rating: ReviewRating; readonly onGrade: (r: ReviewRating) => void; readonly primary?: boolean; readonly quiet?: boolean }) {
  const c = useColors()
  const recognizers = usePress({ onPress: () => onGrade(rating), ...(primary ? { rest: c.primary, lightFill: true } : {}) })
  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ flex: 1, height: size.pill, alignItems: 'center', justifyContent: 'center' }}
      style={{ cornerRadius: size.pill / 2, background: primary ? c.primary : undefined }}
      {...a11yProps({ label: LABELS[rating], role: 'button' })}
    >
      <Text fontSize={en.button.size} lineHeight={en.button.lineHeight} fontWeight={en.button.weight} color={primary ? c.onPrimary : quiet ? c.inkSecondary : c.ink} numberOfLines={1} iosRenderer="core-text">
        {LABELS[rating]}
      </Text>
    </View>
  )
})

/** `quiet`: no primary and quieter labels, beside a primary that is not a grade (Try again after a failed recording). */
export const GradeBar = memo(function GradeBar({ onGrade, quiet = false }: { readonly onGrade: (rating: ReviewRating) => void; readonly quiet?: boolean }) {
  const choose = (rating: ReviewRating) => {
    haptic('selection')
    onGrade(rating)
  }
  return (
    <View layout={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s8 }}>
      <Cell rating={1} onGrade={choose} quiet={quiet} />
      <Cell rating={2} onGrade={choose} quiet={quiet} />
      <Cell rating={3} onGrade={choose} primary={!quiet} quiet={quiet} />
      <Cell rating={4} onGrade={choose} quiet={quiet} />
    </View>
  )
})
