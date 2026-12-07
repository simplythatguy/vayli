// Speaking card (DESIGN-SYSTEM 14.5, learn-05, learn-06, learn-07).
//
// What the roommate asked (a real logged line), then the reply to say as syllable columns: a tone slot,
// the reading aid, the glyph and a reserved "you" line. Ready: each syllable's pitch line sits over its
// respelling and the primary is the microphone. Recording: the dotted target contours appear and the
// owner's pitch draws over them as it is heard. Result: target against voice, "you" under a wrong
// syllable with the tone they made, one summary line, retry and Next.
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
import { findHeardContext, isQuestion, meaningOf } from './shared/context'
import { useDeps } from './shared/deps'
import { MicButton } from './shared/MicButton'
import { SoundPair } from '../live/SoundPair'
import { ToneContour } from './shared/ToneContour'
import {
  fakeAttempt,
  getToneRecorder,
  gradeFromFeedback,
  toneContour,
  toneFeedback,
  type AttemptResult,
  type Contour,
  type RecordingAttempt,
  type ToneRecorder,
} from './tone'

const COLUMN = 52
const SLOT = 22 // tone contour height
const YOU_LINE = 18
const MIC = 96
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
  readonly forceNoRecorder?: boolean
}

export const SpeakCard = memo(function SpeakCard(props: SpeakCardProps) {
  const c = useColors()
  const { item, mode, onGrade, grades, forcePhase, forceNoRecorder = false } = props
  const { core, speakerName } = useDeps()
  const insets = useSafeAreaInsets()
  const recorder: ToneRecorder | null = forceNoRecorder ? null : getToneRecorder()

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

  const [phase, setPhase] = useState<SpeakPhase>(forcePhase === 'result' ? 'result' : 'ready')
  const [traces, setTraces] = useState<readonly (Contour | undefined)[]>(() =>
    forcePhase === 'result' ? fakeAttempt(content.expected, 0).syllables.map((s) => s.contour) : [],
  )
  const [result, setResult] = useState<AttemptResult | null>(() => (forcePhase === 'result' ? fakeAttempt(content.expected, 0) : null))
  const [failure, setFailure] = useState<string | null>(null)
  const attempt = useRef<RecordingAttempt | null>(null)

  const start = useCallback(() => {
    if (recorder === null) return
    setTraces([])
    setResult(null)
    setFailure(null)
    attempt.current = recorder.recordAttempt(content.expected, (trace) =>
      setTraces((prev) => {
        const next = [...prev]
        next[trace.index] = trace.contour
        return next
      }),
    )
    setPhase('recording')
  }, [recorder, content.expected])

  const stop = useCallback(() => {
    const current = attempt.current
    attempt.current = null
    if (current === null) return
    current.finish().then(
      (r) => {
        setResult(r)
        setTraces(r.syllables.map((s) => (s.contour.length > 0 ? s.contour : undefined)))
        setPhase('result')
        if (toneFeedback(content.expected, r).allMatched) haptic('success')
      },
      () => {
        setFailure('Recording stopped. Try again.')
        setPhase('ready')
      },
    )
  }, [content.expected])

  useEffect(() => {
    if (forcePhase === 'recording') start()
    return () => attempt.current?.cancel()
    // Fixtures start recording once, on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const feedback = useMemo(() => (result === null ? null : toneFeedback(content.expected, result)), [content.expected, result])
  const next = useCallback(() => {
    if (feedback !== null) onGrade(gradeFromFeedback(feedback))
  }, [feedback, onGrade])

  const recording = phase === 'recording'
  const line = failure ?? feedback?.line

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
              wrong={column.kind === 'syllable' && feedback !== null && feedback.matched[column.index] === false}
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
        {/* Reserved so the summary appearing never moves the reply. It resolves after the last trace. */}
        <View layout={{ marginTop: space.s16, minHeight: en.secondary.lineHeight }}>
          {line !== undefined ? (
            <Reveal key={line} step="answer" delay={failure !== null ? 0 : traceDone(content.expected.length)}>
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
        <BottomBar gap={space.s12}>
          <IconButton icon="retry" label="Try again" hit={56} onPress={start} />
          <Pill label="Next" onPress={next} />
        </BottomBar>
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
  readonly wrong: boolean
  readonly heardTone: number | null
}) {
  const c = useColors()
  const { column, mode, phase, target, voice, wrong, heardTone } = props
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
          <ToneContour target={target ?? []} voice={voice} showTarget order={phase === 'result' ? column.index : 0} />
        )}
      </View>
      <Text fontSize={readingAid.syllable.size} lineHeight={aidHeight} color={c.inkSecondary} numberOfLines={1} iosRenderer="core-text">
        {aid}
      </Text>
      <Text fontSize={zh.live.size} lineHeight={zh.live.lineHeight} color={c.ink} numberOfLines={1} iosRenderer="core-text">
        {column.text}
      </Text>
      <View layout={{ height: YOU_LINE, flexDirection: 'row', alignItems: 'center', gap: space.s4 }}>
        {wrong && heardTone !== null ? (
          <Reveal step="answer" delay={traceDone(column.index)} layout={{ flexDirection: 'row', alignItems: 'center', gap: space.s4 }}>
            <Text fontSize={en.meta.size} lineHeight={YOU_LINE} fontWeight={en.meta.weight} color={c.inkTertiary} numberOfLines={1} iosRenderer="core-text">
              you
            </Text>
            <PitchLine tone={heardTone} color={c.inkTertiary} />
          </Reveal>
        ) : null}
      </View>
    </View>
  )
})
