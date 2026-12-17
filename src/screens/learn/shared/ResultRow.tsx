// Result row (DESIGN-SYSTEM 13.20): one word or phrase in Search results and in Phrases.
// Line 1 the Chinese in `ink` (no accent: a beginner's results are mostly New, and a marigold list is
// what the owner rejected; a saved word keeps its dots) with the reading aid beside it, sharing a bottom edge
// (the aid lifted 3 so the baselines meet); line 2 the real meaning; line 3 `literally "…"` when it
// differs; line 4 one true fact ("Heard from Speaker 2, today" or "Translated"). No box, no inline
// play: tapping the row opens the word sheet, which has the sound pair.
// When the owner saves a result, its Chinese cross-fades in place to take its dots (`mark`, docs/MOTION.md
// "A word changing state"): the row tells them at once what is already saved.

import { memo, useRef } from 'react'
import { View, type ViewRef } from 'nitro-ui-renderer'
import { Text } from '../../../ui/Text'
import { en, space, zh, type ReadingAid } from '../../../theme/tokens'
import { useColors } from '../../../theme/scheme'
import { a11yProps, crossfade, MotionViewHost, useChange, usePress, type MotionView } from '../../../ui'
import { DottedUnderline } from './DottedUnderline'
import { ReadingAidText } from './ReadingAidText'
import type { Reading } from './reading'

export interface ResultRowData {
  readonly key: string
  readonly text: string
  readonly reading: Reading
  /** Saved: the dotted underline (section 5). Every other row is plain `ink`. */
  readonly dots: boolean
  readonly meaning: string
  readonly literal?: string
  readonly fact?: string
}

const AID_LIFT = 3

export interface ResultRowProps {
  readonly row: ResultRowData
  readonly mode: ReadingAid
  readonly onPress?: (row: ResultRowData) => void
  /** Receives the row's view so a menu can anchor to it. */
  readonly onLongPress?: (row: ResultRowData, view: ViewRef | null) => void
}

export const ResultRow = memo(function ResultRow({ row, mode, onPress, onLongPress }: ResultRowProps) {
  const c = useColors()
  const ref = useRef<ViewRef | null>(null)
  const markView = useRef<MotionView | null>(null)
  useChange(row.dots, () => crossfade(markView.current, 'mark'))
  const recognizers = usePress({
    onPress: onPress === undefined ? undefined : () => onPress(row),
    onLongPress: onLongPress === undefined ? undefined : () => onLongPress(row, ref.current),
    scale: false,
    mode: 'tap',
  })
  const spoken = [row.text, row.reading.pinyin, row.meaning, row.literal === undefined ? undefined : `literally ${row.literal}`, row.fact]
    .filter((s) => s !== undefined && s !== '')
    .join(', ')
  return (
    <View
      ref={ref}
      gestureRecognizers={recognizers}
      layout={{ paddingHorizontal: space.margin, paddingVertical: space.s12 }}
      {...a11yProps({ label: spoken, role: 'button' })}
    >
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: space.s12 }}>
        <MotionViewHost ref={markView}>
          <Text fontSize={zh.row.size} lineHeight={zh.row.lineHeight} color={c.ink} iosRenderer="label">
            {row.text}
          </Text>
          {row.dots ? <DottedUnderline text={row.text} fontSize={zh.row.size} /> : null}
        </MotionViewHost>
        <View layout={{ marginBottom: AID_LIFT }}>
          <ReadingAidText reading={row.reading} mode={mode} ink={c.inkTertiary} />
        </View>
      </View>
      <Text fontSize={en.body.size} lineHeight={en.body.lineHeight} color={c.inkSecondary} iosRenderer="label">
        {row.meaning}
      </Text>
      {row.literal !== undefined ? (
        <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary} iosRenderer="label">
          {`literally “${row.literal}”`}
        </Text>
      ) : null}
      {row.fact !== undefined ? (
        <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary} iosRenderer="label">
          {row.fact}
        </Text>
      ) : null}
    </View>
  )
}, (a, b) => a.row === b.row && a.mode === b.mode && a.onPress === b.onPress && a.onLongPress === b.onLongPress)
