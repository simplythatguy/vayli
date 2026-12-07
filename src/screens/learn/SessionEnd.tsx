// Session end (DESIGN-SYSTEM 14.5, learn-08). One centred block: "You know 4 more words", the words
// that became Known in a two-column grid (reading aid, word, meaning), then "14 more reviewed. Next
// review on Tuesday." Primary "Done". A success haptic on entry; the words arrive in one staged
// entrance, 100 ms apart (a single fade under Reduce Motion).

import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { ScrollView, ScrollViewContent, Text, View, useSafeAreaInsets, type ViewRef } from 'nitro-ui-renderer'
import { color, en, motion, readingAid, space, zh, type ReadingAid } from '../../theme/tokens'
import { animateEffect, haptic, isReducedMotion, Pill } from '../../ui'
import type { SessionSummary } from './session'
import { endCopy } from './endCopy'
import { BottomBar } from './shared/BottomBar'
import { useDeps } from './shared/deps'
import { ReadingAidText } from './shared/ReadingAidText'
import { readingOf } from './shared/reading'

const STAGGER_MS = 100
const RISE = 12
const GRID_SCROLLS_AFTER = 8

const KnownWordView = memo(function KnownWordView({ text, mode, order }: { readonly text: string; readonly mode: ReadingAid; readonly order: number }) {
  const { core } = useDeps()
  const ref = useRef<ViewRef | null>(null)
  const reading = useMemo(() => readingOf(core.view(text)), [core, text])
  const meaning = useMemo(() => core.describeWord(text).gloss, [core, text])

  useLayoutEffect(() => {
    const view = ref.current
    if (view === null) return
    const reduced = isReducedMotion()
    view.opacity = 0
    if (!reduced) view.setTranslation(0, RISE, 0)
    const id = setTimeout(
      () =>
        animateEffect(view, motion.defaultEffects, () => {
          view.opacity = 1
          view.setTranslation(0, 0, 0)
        }),
      reduced ? 0 : order * STAGGER_MS,
    )
    return () => clearTimeout(id)
  }, [order])

  return (
    <View ref={ref} layout={{ width: '50%', alignItems: 'center', paddingHorizontal: space.s8 }}>
      <ReadingAidText reading={reading} mode={mode === 'none' ? 'soundItOut' : mode} ink={color.inkTertiary} type={readingAid.ruby} align="center" />
      <Text fontSize={zh.wall.size} lineHeight={zh.wall.lineHeight} color={color.ink} textAlign="center" numberOfLines={1} iosRenderer="core-text">
        {text}
      </Text>
      <Text fontSize={en.body.size} lineHeight={en.body.lineHeight} color={color.inkSecondary} textAlign="center" iosRenderer="label">
        {meaning}
      </Text>
    </View>
  )
})

export interface SessionEndProps {
  readonly summary: SessionSummary
  readonly mode: ReadingAid
  readonly onDone: () => void
}

export function SessionEnd({ summary, mode, onDone }: SessionEndProps) {
  const { now } = useDeps()
  const insets = useSafeAreaInsets()
  const copy = useMemo(() => endCopy(summary, now()), [summary, now])
  useEffect(() => haptic('success'), [])

  const words = summary.knownWords
  const grid =
    words.length === 0 ? null : (
      // An odd last word sits alone in the centre: the row wraps and centres it.
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', rowGap: space.s32, marginTop: space.s40 }}>
        {words.map((w, i) => (
          <KnownWordView key={w.text} text={w.text} mode={mode} order={i} />
        ))}
      </View>
    )

  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: color.page }}>
      <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.margin }}>
        <Text fontSize={en.title.size} lineHeight={en.title.lineHeight} fontWeight={en.title.weight} color={color.ink} textAlign="center" iosRenderer="label">
          {copy.title}
        </Text>
        {words.length > GRID_SCROLLS_AFTER ? (
          <ScrollView layout={{ flexGrow: 0, flexShrink: 1, alignSelf: 'stretch' }} contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}>
            <ScrollViewContent>{grid}</ScrollViewContent>
          </ScrollView>
        ) : (
          grid
        )}
        {copy.line !== undefined ? (
          <Text layout={{ marginTop: words.length > 0 ? space.s40 : 6 }} fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={color.inkTertiary} textAlign="center" iosRenderer="label">
            {copy.line}
          </Text>
        ) : null}
      </View>
      <BottomBar>
        <Pill label="Done" onPress={onDone} />
      </BottomBar>
    </View>
  )
}
