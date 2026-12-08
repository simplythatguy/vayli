// Speaking card (DESIGN-SYSTEM 14.5, learn-05, learn-06, learn-07).
//
// What the roommate asked (a real logged line), then the reply to say as syllable columns: a tone slot,
// the reading aid, the glyph and a reserved "you" line. Ready: each syllable's pitch line sits over its
// respelling and the primary is the microphone. Recording: the dotted target contours appear and the
// owner's pitch draws over them as it is heard; the recorder stops by itself when they fall silent.
// Result: target against voice, "you" under a syllable that was clearly a different tone with the tone
// they made, "unclear" under one Ting could not tell (its voice drawn quietly, never a mistake), one
// summary line that speaks only of tones, retry and Next. Next grades Good only when every tone was a strong match;
// on weaker evidence (an unclear syllable, a weak match, a recording that failed) the grade bar takes Next's place and
// the owner grades. A recording that is refused, fails or is interrupted ends the attempt at once with an unclear
// result and the reason in the summary line; then Try again is the primary and the grade bar is quiet beside it.
// While an attempt has borrowed the microphone from live listening, the summary line says "Listening paused".
//
// With no tone recorder (a release build before the native recorder exists, see tone.ts) the card is
// listen-and-self-grade: the same reply and sound pair, and the grade bar in place of the microphone.

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Text, View, useSafeAreaInsets } from 'nitro-ui-renderer'
import type { ReviewRating } from '../../core'
import { choreo, en, readingAid, size, space, zh, type ReadingAid } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { haptic, IconButton, Pill, PitchLine, Reveal } from '../../ui'
import { expectedOf, replyColumns, type ReplyColumn } from './reply'
import type { SessionItem } from './session'
import { BottomBar } from './shared/BottomBar'
import { GradeBar } from './shared/GradeBar'
import { findHeardContext, isQuestion, meaningOf } from './shared/context'
import { useDeps } from './shared/deps'
import { MicButton } from './shared/MicButton'
import { SoundPair } from '../live/SoundPair'
import { ToneContour } from './shared/ToneContour'
import {
  failedAttempt,
  failureLine,
  fakeAttempt,
  fakeToneRecorder,
  fixtureAttempt,
  getToneRecorder,
  gradeFromFeedback,
  runAttempt,
  toneContour,
  toneFeedback,
  type AttemptResult,
  type Contour,
  type SyllableCall,
  type ToneRecorder,
} from './tone'

const COLUMN = 52
const SLOT = 22 // tone contour height
const YOU_LINE = 18
const MIC = 96
/** "Try again" as the primary beside the quiet grade bar: its label and the pill's 24 side padding, so the four grades keep room. */
const TRY_AGAIN = 128
/** A syllable's trace has drawn by this long after the result (seconds): its "you" resolves then. */
const traceDone = (index: number) => (choreo.trace.stagger ?? 0) * index + choreo.trace.duration * 0.6

export type SpeakPhase = 'ready' | 'recording' | 'result'

export interface SpeakCardProps {
  readonly item: SessionItem
  readonly mode: ReadingAid
  readonly onGrade: (rating: ReviewRating) => void
  /** The grade bar for listen-and-self-grade. */
  readonly grades: ReactNode
  /** Development fixtures only. */
  readonly forcePhase?: SpeakPhase
  /** With `forcePhase: 'result'`: a result with an unclear and a different syllable, the wrong syllable count, or a recording that failed. */
  readonly forceResult?: 'unclear' | 'count' | 'failed'
  readonly forceNoRecorder?: boolean
  /** Development fixtures: show the attempt as live listening's microphone lent (as when Live was listening). */
  readonly forceLivePaused?: boolean
  /** Development fixtures: the fake recorder, never the microphone. */
  readonly fixture?: boolean
}

export const SpeakCard = memo(function SpeakCard(props: SpeakCardProps) {
  const c = useColors()
  const { item, mode, onGrade, grades, forcePhase, forceResult, forceNoRecorder = false, forceLivePaused = false, fixture = false } = props
  const { core, speakerName } = useDeps()
  const insets = useSafeAreaInsets()
  const recorder: ToneRecorder | null = forceNoRecorder ? null : fixture ? fakeToneRecorder() : getToneRecorder()

  const content = useMemo(() => {
    const { source, prompt } = findHeardContext(core, item.text)
    const columns = replyColumns(core.view(item.text))
    const english = source !== undefined && source.text === item.text && source.translation !== '' ? source.translation : meaningOf(core, item.text, item.kind).meaning
    return {
      prompt,
      promptLabel: prompt === undefined ? undefined : `${speakerName(prompt.speaker)} ${isQuestion(prompt.text) ? 'asked' : 'said'}`,
      columns,
      expected: expectedOf(columns),
      english,
      target: { text: item.text, audioPath: source !== undefined && source.text === item.text ? source.audioPath : undefined },
    }
  }, [core, item, speakerName])
  const targets = useMemo(() => content.expected.map((s) => toneContour(s.tone)), [content.expected])

  const forced = useMemo(
    () =>
      forcePhase !== 'result'
        ? null
        : forceResult === undefined
          ? fakeAttempt(content.expected, 0)
          : forceResult === 'failed'
            ? failedAttempt(content.expected)
            : fixtureAttempt(content.expected, forceResult),
    // Fixtures only: fixed for the card's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  const [phase, setPhase] = useState<SpeakPhase>(forcePhase === 'result' ? 'result' : 'ready')
  const [traces, setTraces] = useState<readonly (Contour | undefined)[]>(() => forced?.syllables.map((s) => (s.contour.length > 0 ? s.contour : undefined)) ?? [])
  const [result, setResult] = useState<AttemptResult | null>(forced)
  const [failure, setFailure] = useState<string | null>(forceResult === 'failed' ? failureLine(new Error('Recording was interrupted')) : null)
  const attempt = useRef<ReturnType<typeof runAttempt> | null>(null)
  /** Live listening lent its microphone to the attempt in progress. */
  const [livePaused, setLivePaused] = useState(forceLivePaused)

  // The recorder stops by itself once the owner falls silent, or when it cannot record: the result comes without a tap.
  const start = useCallback(() => {
    if (recorder === null) return
    setTraces([])
    setResult(null)
    setFailure(null)
    const onTrace = (trace: { index: number; contour: Contour }) =>
      setTraces((prev) => {
        const next = [...prev]
        next[trace.index] = trace.contour
        return next
      })
    const run = runAttempt(recorder, content.expected, onTrace, ({ result: r, failure: why }) => {
      if (attempt.current === run) attempt.current = null
      setLivePaused(false)
      setResult(r)
      setFailure(why ?? null)
      setTraces(r.syllables.map((s) => (s.contour.length > 0 ? s.contour : undefined)))
      setPhase('result')
      if (why === undefined && toneFeedback(content.expected, r).allMatched) haptic('success')
    })
    attempt.current = run
    void run.livePaused.then((paused) => {
      if (paused && attempt.current === run) setLivePaused(true)
    })
    setPhase('recording')
  }, [recorder, content.expected])

  const stop = useCallback(() => attempt.current?.stop(), [])

  useEffect(() => {
    if (forcePhase === 'recording') start()
    return () => attempt.current?.cancel()
    // Fixtures start recording once, on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const feedback = useMemo(() => (result === null ? null : toneFeedback(content.expected, result)), [content.expected, result])
  const grade = feedback === null ? null : gradeFromFeedback(feedback)
  const next = useCallback(() => {
    if (grade !== null) onGrade(grade)
  }, [grade, onGrade])

  const recording = phase === 'recording'
  const line = recording ? (livePaused || forceLivePaused ? 'Listening paused' : undefined) : (failure ?? feedback?.line)

  return (
    <View layout={{ flex: 1 }}>
      {content.prompt !== undefined ? (
        <View layout={{ paddingHorizontal: space.margin, paddingTop: space.s48 }}>
          <Text fontSize={en.meta.size} lineHeight={en.meta.lineHeight} fontWeight={en.meta.weight} color={c.inkTertiary} numberOfLines={1} iosRenderer="core-text">
            {content.promptLabel ?? ''}
          </Text>
          <Text layout={{ marginTop: space.s4 }} fontSize={zh.row.size} lineHeight={zh.row.lineHeight} color={c.inkSecondary} iosRenderer="label">
            {content.prompt.text}
          </Text>
          {content.prompt.translation !== '' ? (
            <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary} iosRenderer="label">
              {content.prompt.translation}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View layout={{ flex: 1, justifyContent: 'center', paddingHorizontal: space.margin }}>
        <View layout={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 }}>
          {content.columns.map((column, i) => (
            <Column
              key={i}
              column={column}
              mode={mode}
              phase={phase}
              target={column.kind === 'syllable' ? targets[column.index]! : undefined}
              voice={column.kind === 'syllable' ? traces[column.index] : undefined}
              call={column.kind === 'syllable' && feedback !== null ? feedback.calls[column.index] : undefined}
              labelUnclear={feedback !== null && failure === null && !feedback.countMismatch && !feedback.nothingHeard}
              heardTone={column.kind === 'syllable' ? result?.syllables[column.index]?.detected ?? null : null}
            />
          ))}
        </View>
        <Text layout={{ marginTop: space.s8 }} fontSize={en.translation.size} lineHeight={en.translation.lineHeight} color={c.inkTranslation} iosRenderer="label">
          {content.english}
        </Text>
        <View layout={{ marginTop: space.s16 }}>
          <SoundPair target={content.target} align="start" disabled={recording} />
        </View>
        {/* Two lines reserved so the summary appearing never moves the reply. It resolves after the last trace. */}
        <View layout={{ marginTop: space.s16, minHeight: en.secondary.lineHeight * 2 }}>
          {line !== undefined ? (
            <Reveal key={line} step="answer" delay={failure !== null || recording ? 0 : traceDone(content.expected.length)}>
              <Text fontSize={en.secondary.size} lineHeight={en.secondary.lineHeight} color={c.inkTertiary} iosRenderer="label">
                {line}
              </Text>
            </Reveal>
          ) : null}
        </View>
      </View>
      {recorder === null ? (
        <BottomBar>{grades}</BottomBar>
      ) : phase === 'result' ? (
        <>
          {/* The bar is lower than the 96 microphone it replaces: the difference stays reserved, so the centred reply does not move when the result comes. */}
          <View layout={{ height: MIC - size.bottomBarHeight }} />
          {failure !== null ? (
            // The recording failed: trying again is what to do; grading it is still one tap, quietly.
            <BottomBar gap={space.s12}>
              <Pill label="Try again" width={TRY_AGAIN} onPress={start} />
              <GradeBar onGrade={onGrade} quiet />
            </BottomBar>
          ) : (
            <BottomBar gap={space.s12}>
              <IconButton icon="retry" label="Try again" hit={56} onPress={start} />
              {grade === null ? grades : <Pill label="Next" onPress={next} />}
            </BottomBar>
          )}
        </>
      ) : (
        // The 96 microphone is alone in the bar; its bottom edge sits on the bar's (learn-05).
        <View layout={{ height: MIC, marginBottom: insets.bottom + size.bottomBarLift, alignItems: 'center', justifyContent: 'center' }}>
          <MicButton recording={recording} onPress={recording ? stop : start} />
        </View>
      )}
    </View>
  )
})


const Column = memo(function Column(props: {
  readonly column: ReplyColumn
  readonly mode: ReadingAid
  readonly phase: SpeakPhase
  readonly target?: Contour
  readonly voice?: Contour
  /** The result's call on this syllable; undefined before a result. */
  readonly call?: SyllableCall
  /** Name an unclear syllable under it (not when the whole attempt could not be judged: the summary says so). */
  readonly labelUnclear: boolean
  readonly heardTone: number | null
}) {
  const c = useColors()
  const { column, mode, phase, target, voice, call, labelUnclear, heardTone } = props
  const aidHeight = readingAid.syllable.lineHeight
  if (column.kind === 'plain') {
    return (
      <View layout={{ paddingHorizontal: 2, paddingTop: SLOT + aidHeight, paddingBottom: YOU_LINE }}>
        <Text fontSize={zh.live.size} lineHeight={zh.live.lineHeight} color={c.ink} iosRenderer="label">
          {column.text}
        </Text>
      </View>
    )
  }
  const aid = mode === 'pinyin' ? column.pinyin : column.respelling
  return (
    <View layout={{ width: COLUMN, alignItems: 'center' }}>
      <View layout={{ height: SLOT, justifyContent: 'flex-end', alignItems: 'center' }}>
        {phase === 'ready' ? (
          <View layout={{ marginBottom: 3 }}>
            <PitchLine tone={column.tone} size="large" color={c.inkSecondary} />
          </View>
        ) : (
          <ToneContour target={target ?? []} voice={voice} showTarget order={phase === 'result' ? column.index : 0} quiet={call === 'unclear'} />
        )}
      </View>
      <Text fontSize={readingAid.syllable.size} lineHeight={aidHeight} color={c.inkSecondary} numberOfLines={1} iosRenderer="core-text">
        {aid}
      </Text>
      <Text fontSize={zh.live.size} lineHeight={zh.live.lineHeight} color={c.ink} numberOfLines={1} iosRenderer="core-text">
        {column.text}
      </Text>
      <View layout={{ height: YOU_LINE, flexDirection: 'row', alignItems: 'center', gap: space.s4 }}>
        {call === 'different' && heardTone !== null ? (
          <Reveal step="answer" delay={traceDone(column.index)} layout={{ flexDirection: 'row', alignItems: 'center', gap: space.s4 }}>
            <Text fontSize={en.meta.size} lineHeight={YOU_LINE} fontWeight={en.meta.weight} color={c.inkTertiary} numberOfLines={1} iosRenderer="core-text">
              you
            </Text>
            <PitchLine tone={heardTone} color={c.inkTertiary} />
          </Reveal>
        ) : call === 'unclear' && labelUnclear ? (
          <Reveal step="answer" delay={traceDone(column.index)}>
            <Text fontSize={en.meta.size} lineHeight={YOU_LINE} fontWeight={en.meta.weight} color={c.inkQuiet} numberOfLines={1} iosRenderer="core-text">
              unclear
            </Text>
          </Reveal>
        ) : null}
      </View>
    </View>
  )
})
