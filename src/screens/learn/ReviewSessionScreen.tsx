// Review session (DESIGN-SYSTEM 14.5): the top row (back, progress, "4 of 18"), then one card at a
// time in the scheduler's order (session.ts), then the session end. Every grade reaches the scheduler
// at once, so leaving keeps the grades already given. Between cards (docs/MOTION.md, "Review cards"):
// strictly out, then in. On the grade the answered card defocuses away in place (`recede`) at once; when
// it is gone the next card mounts and resolves in the same place (`advance`). Two cards' text is never on
// screen together, and the next card's mount happens in the blank between them, not before the exit.
// The grade itself reaches the scheduler on the tap.

import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { useSetting } from '../../app/services'
import { useAppNavigation } from '../../app/navigation'
import { RECORD_LAUNCH } from '../../app/devLaunch'
import type { ReviewRating } from '../../core'
import { size, space } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { IconButton, Progress, Reveal, stepOut, type LineWord, type MotionView } from '../../ui'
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
const FILL = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 } as const

/** One card's frame: resolves in when it mounts. The first card arrives with the screen's content. */
const CardFrame = memo(function CardFrame({ first, frame, children }: { readonly first: boolean; readonly frame: RefObject<MotionView | null>; readonly children: ReactNode }) {
  return (
    <Reveal ref={frame} step={first ? 'screenContent' : 'advance'} layout={FILL}>
      {children}
    </Reveal>
  )
})

export function ReviewSessionScreen({ route }: { readonly route?: { readonly params?: ReviewSessionParams } }) {
  const fixture = __DEV__ || RECORD_LAUNCH !== undefined ? route?.params?.fixture : undefined
  const deps = useMemo<ScreenDeps | null>(() => (fixture === undefined ? null : queueDeps()), [fixture])
  const body = <SessionBody mode={route?.params?.mode ?? 'review'} fixture={fixture} />
  return deps === null ? body : <DepsProvider value={deps}>{body}</DepsProvider>
}

function SessionBody({ mode, fixture }: { readonly mode: 'review' | 'practice'; readonly fixture?: NonNullable<ReviewSessionParams>['fixture'] }) {
  const c = useColors()
  const deps = useDeps()
  const { core, now } = deps
  const navigation = useAppNavigation()
  const readingAid = useSetting('readingAid')
  const insets = useSafeAreaInsets()

  const [state, setState] = useState<SessionState>(() => {
    if (fixture !== undefined && fixture !== 'done') return sessionFixture(deps, fixture.startsWith('listen') ? 'listen' : 'speak')
    return mode === 'practice' ? startPractice(core, now()) : startReview(core, now())
  })
  // The newest state, graded or not yet drawn: two fast taps can never grade the next card by accident.
  const latest = useRef(state)
  useLayoutEffect(() => {
    latest.current = state
  }, [state])
  const frame = useRef<MotionView | null>(null)
  const item = currentItem(state)
  const itemKey = item === undefined ? 'end' : `${state.index}:${item.card?.id ?? item.text}`

  const onGrade = useCallback(
    (key: string) => (rating: ReviewRating) => {
      const s = latest.current
      const current = currentItem(s)
      if (current === undefined || `${s.index}:${current.card?.id ?? current.text}` !== key) return
      const next = grade(core, s, rating)
      latest.current = next
      // The answered card leaves now; the next one is drawn once it has gone.
      const ms = stepOut(frame.current, 'recede')
      if (ms === 0) setState(next)
      else setTimeout(() => setState(next), ms)
    },
    [core],
  )
  const gradeThis = useMemo(() => onGrade(itemKey), [onGrade, itemKey])
  const grades = useMemo(() => <GradeBar onGrade={gradeThis} />, [gradeThis])

  const [sheetItem, setSheetItem] = useState<SheetItem | null>(null)
  const openWord = useCallback((word: LineWord) => setSheetItem({ text: word.text, kind: 'word' }), [])
  const closeSheet = useCallback(() => setSheetItem(null), [])
  const back = useCallback(() => navigation.goBack(), [navigation])

  const firstKey = useRef(itemKey)

  const summary = useMemo(
    () => (fixture === 'done' ? doneFixture(now()) : isFinished(state) ? summarize(core, state) : null),
    [fixture, state, core, now],
  )
  if (summary !== null) return <SessionEnd summary={summary} mode={readingAid} onDone={back} />
  if (item === undefined) return null

  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: c.page }}>
      <View layout={{ height: size.headerHeight, paddingLeft: BACK_INSET, paddingRight: space.margin, flexDirection: 'row', alignItems: 'center', gap: space.s12 }}>
        <IconButton icon="back" label="Back" glyph={22} onPress={back} />
        <Progress done={state.index + 1} total={state.items.length} label="Review progress" />
      </View>
      <View layout={{ flex: 1 }}>
        <CardFrame key={itemKey} first={itemKey === firstKey.current} frame={frame}>
          {item.direction === 'listen' ? (
            <ListenCard item={item} mode={readingAid} onOpenWord={openWord} revealed={fixture === 'listenRevealed'} grades={grades} />
          ) : (
            <SpeakCard
              item={item}
              mode={readingAid}
              onGrade={gradeThis}
              grades={grades}
              forcePhase={fixture === 'speakRecording' ? 'recording' : fixture?.startsWith('speakResult') === true ? 'result' : undefined}
              {...(fixture === 'speakResultUnclear' ? { forceResult: 'unclear' as const } : fixture === 'speakResultWeak' ? { forceResult: 'weak' as const } : fixture === 'speakResultCount' ? { forceResult: 'count' as const } : fixture === 'speakResultFailed' ? { forceResult: 'failed' as const } : {})}
              forceNoRecorder={fixture === 'speakSelfGrade'}
              forceLivePaused={fixture === 'speakRecording'}
              fixture={fixture !== undefined}
            />
          )}
        </CardFrame>
      </View>
      <ItemSheet item={sheetItem} onClose={closeSheet} mode={readingAid} />
    </View>
  )
}
