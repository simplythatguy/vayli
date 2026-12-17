// History's list rows and the pieces the kit has no component for: the day header, the conversation
// row with its 44-wide time column (history-01), the search result with its emphasised match
// (history-03), and the header with a centred title for the empty state (history-04, section 7).

import { memo } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from '../../ui/Text'
import { a11yProps, HeaderRow, Reveal, scaled, usePress, useUiTextScale } from '../../ui'
import { en, size, space, zh, type TypeStyle } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import type { ConversationRowData } from './model'
import type { Segment } from './search'

const TIME_COLUMN = 44
/** "Today" sits 24 below what is above it and 8 above its first row. */
const DAY_HEADER = { top: space.s24, bottom: space.s8 } as const
/** Back button inset (6) + hit area (48) − side margin (20): balances the title on the centre line. */
const CENTRE_BALANCE = 6 + size.minTarget - space.margin
const UNDERLINE = 2

export const DayHeader = memo(function DayHeader({ label, first }: { readonly label: string; readonly first: boolean }) {
  const c = useColors()
  return (
    <View layout={{ paddingHorizontal: space.margin, paddingTop: first ? space.s16 : DAY_HEADER.top, paddingBottom: DAY_HEADER.bottom }}>
      <Text
        fontSize={en.meta.size}
        lineHeight={en.meta.lineHeight}
        fontWeight={en.meta.weight}
        color={c.inkTertiary}
        numberOfLines={1}
        iosRenderer="core-text"
      >
        {label}
      </Text>
    </View>
  )
})

export interface ConversationRowProps {
  readonly row: ConversationRowData
  readonly onOpen: (id: string) => void
  readonly onLongPress: (id: string) => void
}

export const ConversationRow = memo(function ConversationRow({ row, onOpen, onLongPress }: ConversationRowProps) {
  const c = useColors()
  const recognizers = usePress({
    mode: 'tap',
    scale: false,
    onPress: () => onOpen(row.id),
    onLongPress: () => onLongPress(row.id),
  })
  const titleType: TypeStyle = row.titleIsChinese ? zh.row : en.body
  // The time column holds "10:05 PM" on two lines at any system text size.
  const textScale = useUiTextScale()
  // One element for the screen reader, read title first (what the conversation was), then who and how long, then
  // when; the long press that deletes it is the "Delete" action.
  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ minHeight: size.rowTwo, paddingHorizontal: space.margin, paddingVertical: space.s8, flexDirection: 'row', gap: space.s12 }}
      {...a11yProps({
        label: `${row.title}, ${row.subtitle}, ${row.time}`,
        role: 'button',
        actions: [{ name: 'Delete', onActivate: () => onLongPress(row.id) }],
      })}
    >
      <Text
        fontSize={en.secondary.size}
        lineHeight={en.secondary.lineHeight}
        color={c.inkTertiary}
        numberOfLines={2}
        layout={{ width: scaled(TIME_COLUMN, textScale), marginTop: scaled((titleType.lineHeight - en.secondary.lineHeight) / 2, textScale) }}
      >
        {row.time}
      </Text>
      <View layout={{ flex: 1 }}>
        <Text
          fontSize={titleType.size}
          lineHeight={titleType.lineHeight}
          color={c.ink}
          numberOfLines={1}
          ellipsizeMode="tail"
          iosRenderer="core-text"
        >
          {row.title}
        </Text>
        <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTranslation} iosRenderer="label">
          {row.subtitle}
        </Text>
      </View>
    </View>
  )
})

/** One run of an emphasised sentence. Every run reserves the underline's 2 pt so baselines stay level. */
const Run = memo(function Run({
  text,
  match,
  type,
  ink,
}: {
  readonly text: string
  readonly match: boolean
  readonly type: TypeStyle
  readonly ink: number
}) {
  const c = useColors()
  return (
    <View>
      <Text
        fontSize={type.size}
        lineHeight={type.lineHeight}
        color={match ? c.ink : ink}
        numberOfLines={1}
        iosRenderer="core-text"
      >
        {text}
      </Text>
      <View layout={{ height: UNDERLINE }} style={{ background: match ? c.ink : undefined }} />
    </View>
  )
})

/** A sentence as a wrapping row of runs: the match in `ink` with a 2 pt solid underline, the rest `ink`-quieter. */
export const EmphasisText = memo(function EmphasisText({
  segments,
  type,
  ink,
}: {
  readonly segments: readonly Segment[]
  readonly type: TypeStyle
  readonly ink: number
}) {
  return (
    <View layout={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {segments.map((s, i) => (
        <Run key={i} text={s.text} match={s.match} type={type} ink={ink} />
      ))}
    </View>
  )
})

export interface SearchHitRowProps {
  readonly id: string
  readonly label: string
  readonly chinese: readonly Segment[]
  readonly english: readonly Segment[]
  readonly onOpen: (id: string) => void
}

export const SearchHitRow = memo(function SearchHitRow({ id, label, chinese, english, onOpen }: SearchHitRowProps) {
  const c = useColors()
  const recognizers = usePress({ mode: 'tap', scale: false, onPress: () => onOpen(id) })
  // One element: the runs drawn word by word read as the sentences they are.
  const text = (segments: readonly Segment[]) => segments.map((s) => s.text).join('')
  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ paddingHorizontal: space.margin, paddingVertical: space.s8 }}
      {...a11yProps({ label: `${label}. ${text(chinese)} ${text(english)}`, role: 'button' })}
    >
      <Text
        fontSize={en.meta.size}
        lineHeight={en.meta.lineHeight}
        fontWeight={en.meta.weight}
        color={c.inkTertiary}
        numberOfLines={1}
        iosRenderer="core-text"
      >
        {label}
      </Text>
      <EmphasisText segments={chinese} type={zh.row} ink={c.inkSecondary} />
      <EmphasisText segments={english} type={en.secondary} ink={c.inkTranslation} />
    </View>
  )
})

/** A header whose title sits on the screen's centre line while the back chevron stays at the edge. */
export function CenteredHeader({ title, onBack }: { readonly title: string; readonly onBack: () => void }) {
  const c = useColors()
  return (
    <HeaderRow title={title} onBack={onBack}>
      <Text
        fontSize={en.title.size}
        lineHeight={en.title.lineHeight}
        fontWeight={en.title.weight}
        color={c.ink}
        textAlign="center"
        numberOfLines={1}
        iosRenderer="core-text"
        layout={{ marginRight: CENTRE_BALANCE }}
      >
        {title}
      </Text>
    </HeaderRow>
  )
}

/** One statement in the centre of the space it is given (section 7), coming into focus where it sits. */
export function CentredStatement({ text, type = en.title }: { readonly text: string; readonly type?: TypeStyle }) {
  const c = useColors()
  return (
    <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.margin }}>
      <Reveal step="message">
        <Text fontSize={type.size} lineHeight={type.lineHeight} fontWeight={type.weight} color={c.ink} textAlign="center">
          {text}
        </Text>
      </Reveal>
    </View>
  )
}
