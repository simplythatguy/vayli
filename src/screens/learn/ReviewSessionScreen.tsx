// Review session (DESIGN-SYSTEM 14.5): the top row (back, progress, "4 of 18"), then one card at a
// time in the scheduler's order (session.ts), then the session end. Every grade reaches the scheduler
// at once, so leaving keeps the grades already given. The next card slides in from the trailing edge
// with `defaultSpatial` (a cross-fade under Reduce Motion).

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { View, useSafeAreaInsets, type ViewRef } from 'nitro-ui-renderer'
import { useSetting } from '../../app/services'
import { useAppNavigation } from '../../app/navigation'
import type { ReviewRating } from '../../core'
import { color, motion, size, space } from '../../theme/tokens'
import { animateEffect, animateSpatial, IconButton, isReducedMotion, Progress, type LineWord } from '../../ui'
import { doneFixture, queueDeps, sessionFixture } from './fixtures'
import { ListenCard } from './ListenCard'
import type { ReviewSessionParams } from './params'
import { currentItem, grade, isFinished, startPractice, startReview, summarize, type SessionState } from './session'
import { SessionEnd } from './SessionEnd'
import { DepsProvider, useDeps, type ScreenDeps } from './shared/deps'
import { GradeBar } from './shared/GradeBar'
import { ItemSheet, type SheetItem } from './shared/ItemSheet'
import { SpeakCard } from './SpeakCard'

const BACK_INSET = 6

export function ReviewSessionScreen({ route }: { readonly route?: { readonly params?: ReviewSessionParams } }) {
  const fixture = __DEV__ ? route?.params?.fixture : undefined
  const deps = useMemo<ScreenDeps | null>(() => (fixture === undefined ? null : queueDeps()), [fixture])
  const body = <SessionBody mode={route?.params?.mode ?? 'review'} fixture={fixture} />
  return deps === null ? body : <DepsProvider value={deps}>{body}</DepsProvider>
}

function SessionBody({ mode, fixture }: { readonly mode: 'review' | 'practice'; readonly fixture?: NonNullable<ReviewSessionParams>['fixture'] }) {
  const deps = useDeps()
  const { core, now } = deps
  const navigation = useAppNavigation()
  const readingAid = useSetting('readingAid')
  const insets = useSafeAreaInsets()

  const [state, setState] = useState<SessionState>(() => {
    if (fixture !== undefined && fixture !== 'done') return sessionFixture(deps, fixture.startsWith('listen') ? 'listen' : 'speak')
    return mode === 'practice' ? startPractice(core, now()) : startReview(core, now())
  })
  // The latest state, so two fast taps can never grade the next card by accident.
  const latest = useRef(state)
  latest.current = state
  const item = currentItem(state)
  const itemKey = item === undefined ? 'end' : `${state.index}:${item.card?.id ?? item.text}`

  const onGrade = useCallback(
    (key: string) => (rating: ReviewRating) => {
      const s = latest.current
      const current = currentItem(s)
      if (current === undefined || `${s.index}:${current.card?.id ?? current.text}` !== key) return
      const next = grade(core, s, rating)
      latest.current = next
      setState(next)
    },
    [core],
  )
  const gradeThis = useMemo(() => onGrade(itemKey), [onGrade, itemKey])
  const grades = useMemo(() => <GradeBar onGrade={gradeThis} />, [gradeThis])

  const [sheetItem, setSheetItem] = useState<SheetItem | null>(null)
  const openWord = useCallback((word: LineWord) => setSheetItem({ text: word.text, kind: 'word' }), [])
  const closeSheet = useCallback(() => setSheetItem(null), [])
  const back = useCallback(() => navigation.goBack(), [navigation])

  // The next card slides in from the trailing edge.
  const card = useRef<ViewRef | null>(null)
  const first = useRef(true)
  useLayoutEffect(() => {
    const view = card.current
    if (first.current || view === null) {
      first.current = false
      return
    }
    if (isReducedMotion()) {
      view.opacity = 0
      animateEffect(view, motion.defaultEffects, () => {
        view.opacity = 1
      })
      return
    }
    view.setTranslation(view.getFrame().width, 0, 0)
    animateSpatial(view, motion.defaultSpatial, () => view.setTranslation(0, 0, 0))
  }, [itemKey])

  const summary = useMemo(
    () => (fixture === 'done' ? doneFixture(now()) : isFinished(state) ? summarize(core, state, now()) : null),
    [fixture, state, core, now],
  )
  if (summary !== null) return <SessionEnd summary={summary} mode={readingAid} onDone={back} />
  if (item === undefined) return null

  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: color.page }}>
      <View layout={{ height: size.headerHeight, paddingLeft: BACK_INSET, paddingRight: space.margin, flexDirection: 'row', alignItems: 'center', gap: space.s12 }}>
        <IconButton icon="back" label="Back" glyph={22} onPress={back} />
        <Progress done={state.index + 1} total={state.items.length} label="Review progress" />
      </View>
      <View ref={card} key={itemKey} layout={{ flex: 1 }}>
        {item.direction === 'listen' ? (
          <ListenCard item={item} mode={readingAid} onOpenWord={openWord} revealed={fixture === 'listenRevealed'} grades={grades} />
        ) : (
          <SpeakCard
            item={item}
            mode={readingAid}
            onGrade={gradeThis}
            grades={grades}
            forcePhase={fixture === 'speakRecording' ? 'recording' : fixture === 'speakResult' ? 'result' : undefined}
            forceNoRecorder={fixture === 'speakSelfGrade'}
          />
        )}
      </View>
      <ItemSheet item={sheetItem} onClose={closeSheet} mode={readingAid} />
    </View>
  )
}
