// Listening card (DESIGN-SYSTEM 14.5, learn-03 and learn-04).
// Front: one centred block, the large sound pair with "Lin, Tuesday" under it; the roommate's own clip
// plays once when the card appears. Primary "Show".
// Revealed (14.5, learn-04): speaker and day, the sentence in the calm transcript (plain, with the card's
// word as its spotlight; words open the sheet, hold one for its peek), the English, the card word's gloss
// line, the sound pair, and the grade bar. Drawn by the kit's TranscriptTurn, like Live and History.
// Show (docs/MOTION.md, "Review cards"): the front defocuses away, then the answer comes into focus, all at once,
// as soon as the front is gone.

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { View } from 'nitro-ui-renderer'
import { Text } from '../../ui/Text'
import { toLineWords } from '../../app/lineWords'
import { choreo, en, space, type ReadingAid } from '../../theme/tokens'
import { useColors } from '../../theme/scheme'
import { Pill, Reveal, stepOut, TranscriptTurn, type LineWord, type MotionView, type TranscriptLineData } from '../../ui'
import type { SessionItem } from './session'
import { BottomBar } from './shared/BottomBar'
import { findHeardContext, meaningOf } from './shared/context'
import { useDeps } from './shared/deps'
import { SoundPair } from '../live/SoundPair'
import { heardDay } from './shared/when'

/** "Lin, Tuesday" sits 14 under the large pair's glyphs; their 72 hit areas hang 20 below the 32 glyphs. */
const LARGE_SLACK = (72 - 32) / 2
const LABEL_UNDER_GLYPHS = 14 - LARGE_SLACK
/**
 * The answer's step without its delay. `answer` waits out the front's `leave` for a caller that starts both together;
 * this card mounts the answer only once the front has gone (`reveal`), so that delay was a second wait on an empty card.
 */
const ANSWER = { ...choreo.answer, delay: 0 }
/** A motion view in the bottom bar lays its content out as the bar does (a row; the pill takes the width). */
const BAR_CONTENT = { flex: 1, flexDirection: 'row', alignItems: 'center' } as const

export interface ListenCardProps {
  readonly item: SessionItem
  readonly mode: ReadingAid
  readonly onOpenWord: (word: LineWord) => void
  readonly revealed?: boolean
  /** The grade bar, shown once revealed. */
  readonly grades: ReactNode
}

export const ListenCard = memo(function ListenCard({ item, mode, onOpenWord, revealed: forced = false, grades }: ListenCardProps) {
  const c = useColors()
  const { core, speech, now, speakerName } = useDeps()
  const [revealed, setRevealed] = useState(forced)
  const content = useMemo(() => {
    const { source } = findHeardContext(core, item.text)
    const text = source?.text ?? item.text
    const lineId = source?.id ?? `card:${item.text}`
    const label = source === undefined ? undefined : `${speakerName(source.speaker)}, ${heardDay(source.time, now())}`
    const views = core.view(text)
    // The card's word is the sentence's one spotlight; its gloss line says how it sounds and what it means.
    const card = item.kind === 'word' ? views.find((w) => w.text === item.text) : undefined
    const spotlightId = card === undefined ? undefined : `${lineId}:${card.start}`
    const meaning = card === undefined ? '' : card.gloss !== '' ? card.gloss : meaningOf(core, item.text, 'word').meaning
    const line: TranscriptLineData = {
      id: lineId,
      source: 'roommate',
      ...(label === undefined ? {} : { speaker: label }),
      words: toLineWords(lineId, views, Infinity, undefined, spotlightId === undefined ? undefined : { spotlightId }),
      english: source !== undefined && source.translation !== '' ? source.translation : meaningOf(core, item.text, item.kind).meaning,
      startedAt: source?.time ?? 0,
      endedAt: source?.time ?? 0,
      ...(spotlightId !== undefined && meaning !== '' ? { gloss: { wordId: spotlightId, meaning }, glossVisible: true } : {}),
    }
    return { label, line, target: { text, audioPath: source?.audioPath } }
  }, [core, item, now, speakerName])

  // The clip plays once when the card appears, and stops when the card goes (unless the next card's clip
  // has already started: the answered card leaves while the next one arrives).
  useEffect(() => {
    if (!forced) void speech.play(content.target)
    return () => {
      if (speech.getPlaying()?.target === content.target) speech.stop()
    }
  }, [speech, content.target, forced])

  const front = useRef<MotionView | null>(null)
  const show = useRef<MotionView | null>(null)
  const reveal = useCallback(() => {
    const ms = stepOut(front.current, 'leave')
    stepOut(show.current, 'leave')
    setTimeout(() => setRevealed(true), ms)
  }, [])

  // The two faces are keyed apart: the front's views were just defocused away, so none of them may be
  // reused for the answer (the grade bar once took the Show pill's faded view and stayed invisible).
  if (!revealed) {
    return (
      <View key="front" layout={{ flex: 1 }}>
        <Reveal ref={front} play={false} layout={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.margin }}>
          {/* Centred on what is visible: the pair's spare hit height above its glyphs does not count (section 7). */}
          <View layout={{ marginTop: -LARGE_SLACK }}>
            <SoundPair target={content.target} size="large" label={content.label ?? item.text} />
          </View>
          {content.label !== undefined ? (
            <Text layout={{ marginTop: LABEL_UNDER_GLYPHS }} fontSize={en.meta.size} lineHeight={en.meta.lineHeight} fontWeight={en.meta.weight} color={c.inkTertiary} textAlign="center" numberOfLines={1} iosRenderer="core-text">
              {content.label}
            </Text>
          ) : null}
        </Reveal>
        <BottomBar>
          <Reveal ref={show} play={false} layout={BAR_CONTENT}>
            <Pill label="Show" onPress={reveal} />
          </Reveal>
        </BottomBar>
      </View>
    )
  }

  return (
    <View key="answer" layout={{ flex: 1 }}>
      <View layout={{ flex: 1, justifyContent: 'center', paddingHorizontal: space.margin }}>
        <Reveal step={ANSWER} order={0}>
          <TranscriptTurn line={content.line} mode={mode} onWordPress={onOpenWord} spacing={0} />
        </Reveal>
        <Reveal step={ANSWER} order={1} layout={{ marginTop: space.s20 }}>
          {/* The sentence is on screen now: the buttons say it ("Play 冰箱里还有饺子"), not who said it when. */}
          <SoundPair target={content.target} align="start" />
        </Reveal>
      </View>
      <BottomBar>
        <Reveal step={ANSWER} order={2} layout={BAR_CONTENT}>
          {grades}
        </Reveal>
      </BottomBar>
    </View>
  )
})
