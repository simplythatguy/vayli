// Session end (DESIGN-SYSTEM 14.5, learn-08). One centred block: "You know 4 more words", the words
// that became Known in a two-column grid (reading aid, word, meaning), then "14 more reviewed. Next
// review on Tuesday." Primary "Done". A success haptic on entry.
// It assembles (docs/MOTION.md, "Session end"): the title resolves and its number counts up from 0; the
// words come into focus together (`choreo.wordInOrder`, no stagger); the line under them follows, its count counting too.
// Under Reduce Motion: short fades, numbers at their value.

import { memo, useEffect, useMemo, useRef, type Ref } from 'react'
import { ScrollView, ScrollViewContent, View, useSafeAreaInsets, type ViewProps } from 'nitro-ui-renderer'
import { Text } from '../../ui/Text'
import type { Label } from 'nitro-ui-renderer/hybrids'
import { choreo, en, readingAid, space, zh, type ReadingAid, type TypeStyle } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { a11yProps, haptic, Pill, Reveal, useCountUp, withAlpha } from '../../ui'
import type { SessionSummary } from './session'
import { endCopy } from './endCopy'
import { digits } from './shared/when'
import { BottomBar } from './shared/BottomBar'
import { useDeps } from './shared/deps'
import { ReadingAidText } from './shared/ReadingAidText'
import { readingOf } from './shared/reading'

const GRID_SCROLLS_AFTER = 8

/**
 * A number counting up from 0 in place (`count`, docs/MOTION.md "Session end"). The final value is laid
 * out invisibly to hold the width, and the counting label is end-aligned over it, so the words around it
 * never move while it counts.
 */
function CountingNumber({ value, type, ink, delayMs }: { readonly value: number; readonly type: TypeStyle; readonly ink: number; readonly delayMs: number }) {
  const label = useRef<Label | null>(null)
  useCountUp(label, value, { delayMs, format: digits })
  const text = (ref: Ref<Label> | undefined, color: number, layout?: ViewProps['layout']) => (
    <Text ref={ref} layout={layout} fontSize={type.size} lineHeight={type.lineHeight} fontWeight={type.weight} color={color} numberOfLines={1} textAlign="end" iosRenderer="label">
      {digits(value)}
    </Text>
  )
  return (
    <View>
      {text(undefined, withAlpha(ink, 0))}
      {/* Spans the reserved width: the label's text changes natively each frame without a re-layout. */}
      {text(label, ink, { position: 'absolute', left: 0, right: 0, top: 0 })}
    </View>
  )
}

/** "You know ", 4, " more words" on one centred line. */
function CountingLine({ before, number, after, type, ink, delayMs }: { readonly before: string; readonly number: number; readonly after: string; readonly type: TypeStyle; readonly ink: number; readonly delayMs: number }) {
  const part = (text: string) =>
    text === '' ? null : (
      <Text fontSize={type.size} lineHeight={type.lineHeight} fontWeight={type.weight} color={ink} numberOfLines={1} iosRenderer="label">
        {text}
      </Text>
    )
  return (
    <View layout={{ flexDirection: 'row', justifyContent: 'center' }} {...a11yProps({ label: `${before}${digits(number)}${after}` })}>
      {part(before)}
      <CountingNumber value={number} type={type} ink={ink} delayMs={delayMs} />
      {part(after)}
    </View>
  )
}

const KnownWordView = memo(function KnownWordView({ text, mode, order }: { readonly text: string; readonly mode: ReadingAid; readonly order: number }) {
  const c = useColors()
  const { core } = useDeps()
  const reading = useMemo(() => readingOf(core.view(text)), [core, text])
  const meaning = useMemo(() => core.describeWord(text).gloss, [core, text])
  return (
    <Reveal step="wordInOrder" order={order} layout={{ width: '50%', alignItems: 'center', paddingHorizontal: space.s8 }}>
      <ReadingAidText reading={reading} mode={mode === 'none' ? 'soundItOut' : mode} ink={c.inkTertiary} type={readingAid.ruby} align="center" />
      <Text fontSize={zh.wall.size} lineHeight={zh.wall.lineHeight} color={c.ink} textAlign="center" numberOfLines={1} iosRenderer="core-text">
        {text}
      </Text>
      <Text fontSize={en.body.size} lineHeight={en.body.lineHeight} color={c.inkSecondary} textAlign="center" iosRenderer="label">
        {meaning}
      </Text>
    </Reveal>
  )
})

export interface SessionEndProps {
  readonly summary: SessionSummary
  readonly mode: ReadingAid
  readonly onDone: () => void
}

export function SessionEnd({ summary, mode, onDone }: SessionEndProps) {
  const c = useColors()
  const { now } = useDeps()
  const insets = useSafeAreaInsets()
  const copy = useMemo(() => endCopy(summary, now()), [summary, now])
  useEffect(() => haptic('success'), [])

  const words = summary.knownWords
  // The line starts with its count when it has one ("14 more reviewed. …").
  const line = useMemo(() => {
    if (copy.line === undefined) return undefined
    const n = copy.lineNumber
    const head = n === undefined ? '' : digits(n)
    return n !== undefined && copy.line.startsWith(head) ? { number: n, after: copy.line.slice(head.length) } : { number: undefined, after: copy.line }
  }, [copy])
  const lineDelayMs = Math.round(((choreo.wordInOrder.delay ?? 0) + (choreo.wordInOrder.stagger ?? 0) * words.length) * 1000)
  const grid =
    words.length === 0 ? null : (
      // An odd last word sits alone in the centre: the row wraps and centres it.
      <View layout={{ alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', rowGap: space.s32, marginTop: space.s40 }}>
        {words.map((w, i) => (
          <KnownWordView key={w.text} text={w.text} mode={mode} order={i} />
        ))}
      </View>
    )

  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: c.page }}>
      <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.margin }}>
        <Reveal step="message">
          <CountingLine {...copy.title} type={en.title} ink={c.ink} delayMs={150} />
        </Reveal>
        {words.length > GRID_SCROLLS_AFTER ? (
          <ScrollView layout={{ flexGrow: 0, flexShrink: 1, alignSelf: 'stretch' }} contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}>
            <ScrollViewContent>{grid}</ScrollViewContent>
          </ScrollView>
        ) : (
          grid
        )}
        {line !== undefined ? (
          // The line follows the words.
          <Reveal step="wordInOrder" order={words.length} layout={{ marginTop: words.length > 0 ? space.s40 : 6 }}>
            {line.number !== undefined ? (
              <CountingLine before="" number={line.number} after={line.after} type={en.secondary} ink={c.inkTertiary} delayMs={lineDelayMs} />
            ) : (
              <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary} textAlign="center" iosRenderer="label">
                {line.after}
              </Text>
            )}
          </Reveal>
        ) : null}
      </View>
      <BottomBar>
        <Pill label="Done" onPress={onDone} />
      </BottomBar>
    </View>
  )
}
