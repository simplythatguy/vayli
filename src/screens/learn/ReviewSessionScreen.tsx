// Review session (DESIGN-SYSTEM 14.5): the top row (back, progress, "4 of 18"), then one card at a
// time in the scheduler's order (session.ts), then the session end. Every grade reaches the scheduler
// at once, so leaving keeps the grades already given. Between cards (docs/MOTION.md, "Review cards"):
// strictly out, then in. The answered card defocuses away in place (`recede`) and is fully gone before
// the next card starts to resolve in the same place (`advance`), so two cards' text is never on screen
// at once. Nothing moves or changes size. The answered card stays mounted (with its own state, such as
// the revealed answer) until its exit ends.

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { useSetting } from '../../app/services'
import { useAppNavigation } from '../../app/navigation'
import type { ReviewRating } from '../../core'
import { choreo, color, size, space } from '../../theme/tokens'
import { IconButton, Progress, Reveal, stepOut, useChange, type LineWord, type MotionView } from '../../ui'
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
const RECEDE_MS = Math.round(choreo.recede.duration * 1000)
const FILL = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 } as const

/** One card's frame: resolves in when it mounts (after the answered card has gone), defocuses away when answered. */
const CardFrame = memo(function CardFrame({ first, leaving, children }: { readonly first: boolean; readonly leaving: boolean; readonly children: ReactNode }) {
  const ref = useRef<MotionView | null>(null)
  useChange(leaving, () => {
    if (leaving) stepOut(ref.current, 'recede')
  })
  // The first card arrives with the screen's content; later ones once the answered card has gone.
  return (
    <Reveal ref={ref} step={first ? 'screenContent' : 'advance'} delay={first ? 0 : RECEDE_MS / 1000} layout={FILL} isUserInteractionEnabled={!leaving}>
      {children}
    </Reveal>
  )
})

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

  // The answered card stays drawn while it leaves; the next one waits for it to be gone (CardFrame's delay).
  const firstKey = useRef(itemKey)
  const [leaving, setLeaving] = useState<{ key: string; index: number } | null>(null)
  const shownKey = useRef({ key: itemKey, index: state.index })
  if (shownKey.current.key !== itemKey) {
    const answered = shownKey.current
    shownKey.current = { key: itemKey, index: state.index }
    if (leaving?.key !== answered.key) setLeaving(answered)
  }
  useEffect(() => {
    if (leaving === null) return
    const id = setTimeout(() => setLeaving(null), RECEDE_MS)
    return () => clearTimeout(id)
  }, [leaving])

  const summary = useMemo(
    () => (fixture === 'done' ? doneFixture(now()) : isFinished(state) ? summarize(core, state) : null),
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
      <View layout={{ flex: 1 }}>
        {[leaving, { key: itemKey, index: state.index }].map((entry) => {
          if (entry === null) return null
          const card = state.items[entry.index]
          if (card === undefined) return null
          const isLeaving = entry.key !== itemKey
          return (
            <CardFrame key={entry.key} first={entry.key === firstKey.current} leaving={isLeaving}>
              {card.direction === 'listen' ? (
                <ListenCard item={card} mode={readingAid} onOpenWord={openWord} revealed={fixture === 'listenRevealed'} grades={grades} />
              ) : (
                <SpeakCard
                  item={card}
                  mode={readingAid}
                  onGrade={gradeThis}
                  grades={grades}
                  forcePhase={fixture === 'speakRecording' ? 'recording' : fixture === 'speakResult' ? 'result' : undefined}
                  forceNoRecorder={fixture === 'speakSelfGrade'}
                />
              )}
            </CardFrame>
          )
        })}
      </View>
      <ItemSheet item={sheetItem} onClose={closeSheet} mode={readingAid} />
    </View>
  )
}
