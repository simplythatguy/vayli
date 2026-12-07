// Result row (DESIGN-SYSTEM 13.20): one word or phrase in Search results and in Phrases.
// Line 1 the Chinese in its word-mark colour with the reading aid beside it, sharing a bottom edge
// (the aid lifted 3 so the baselines meet); line 2 the real meaning; line 3 `literally "…"` when it
// differs; line 4 one true fact ("Heard from Speaker 2, today" or "Translated"). No box, no inline
// play: tapping the row opens the word sheet, which has the sound pair.

import { memo, useRef } from 'react'
import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { color, en, space, zh, type ReadingAid } from '../../../theme/tokens'
import { a11yProps, usePress } from '../../../ui'
import { DottedUnderline } from './DottedUnderline'
import { ReadingAidText } from './ReadingAidText'
import type { Reading } from './reading'

/** How the Chinese is marked (section 5): New and Heard in the accent, saved with dots, Known plain. */
export type RowMark = 'new' | 'heard' | 'practising' | 'known' | 'plain'

export interface ResultRowData {
  readonly key: string
  readonly text: string
  readonly reading: Reading
  readonly mark: RowMark
  readonly meaning: string
  readonly literal?: string
  readonly fact?: string
}

const AID_LIFT = 3

function inkOf(mark: RowMark): number {
  return mark === 'new' || mark === 'heard' ? color.accent : color.ink
}

export interface ResultRowProps {
  readonly row: ResultRowData
  readonly mode: ReadingAid
  readonly onPress?: (row: ResultRowData) => void
  /** Receives the row's view so a menu can anchor to it. */
  readonly onLongPress?: (row: ResultRowData, view: ViewRef | null) => void
}

export const ResultRow = memo(function ResultRow({ row, mode, onPress, onLongPress }: ResultRowProps) {
  const ref = useRef<ViewRef | null>(null)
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
        <View>
          <Text fontSize={zh.row.size} lineHeight={zh.row.lineHeight} color={inkOf(row.mark)} iosRenderer="label">
            {row.text}
          </Text>
          {row.mark === 'practising' ? <DottedUnderline text={row.text} fontSize={zh.row.size} /> : null}
        </View>
        <View layout={{ marginBottom: AID_LIFT }}>
          <ReadingAidText reading={row.reading} mode={mode} ink={color.inkTertiary} />
        </View>
      </View>
      <Text fontSize={en.body.size} lineHeight={en.body.lineHeight} color={color.inkSecondary} iosRenderer="label">
        {row.meaning}
      </Text>
      {row.literal !== undefined ? (
        <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={color.inkTertiary} iosRenderer="label">
          {`literally “${row.literal}”`}
        </Text>
      ) : null}
      {row.fact !== undefined ? (
        <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={color.inkTertiary} iosRenderer="label">
          {row.fact}
        </Text>
      ) : null}
    </View>
  )
}, (a, b) => a.row === b.row && a.mode === b.mode && a.onPress === b.onPress && a.onLongPress === b.onLongPress)
