// One turn of the conversation (14.2, calm transcript): the speaker name when the feed says so, then the
// Chinese and the English in the order they were spoken. Roommate: Chinese, then English (close to it in
// weight for a beginner, stepped down once the owner reads most of it), then at the first pause the
// spotlight's gloss. Owner: their English first (quieter: they said it), then the Chinese said for them.
//
// A turn is a list of short chunks (a sentence, or a clause of a long one), each its Chinese with its own English
// under it; three distances: inside a chunk (`size.chunk.inner`), between chunks (`size.chunk.between`), between
// speakers (`turnGap`). The speaker's name once per turn; the gloss under the chunk that holds the spotlight.
// Closed chunks are memoised and never change again, so they never move or re-break.
//
// For a List feed, give each turn its own row (type 'turn', key = line id) and pass `turnContentEqual`
// in `isContentEqualByType` so unchanged turns keep their binding. Pass stable callbacks (useCallback):
// a new callback identity re-renders every turn (their words still bail out).

import { memo, useMemo, useRef, type ReactNode } from 'react'
import { TapGestureRecognizer, Text, View } from 'nitro-ui-renderer'
import { color, en, gloss, size, space, type ReadingAid, type TypeStyle } from '../../theme/tokens'
import { a11yProps } from '../a11y'
import { Reveal } from '../motion/Reveal'
import { stepOf } from '../motion/timing'
import { aidContent, type TranscriptScale } from './layout'
import { closePeek } from './peek'
import { RespelledLine } from './ReadingAid'
import { EnglishLine } from './EnglishLine'
import { TranscriptLine } from './TranscriptLine'
import type { LineWord, TranscriptChunk, TranscriptLineData } from './types'
import { sameWord } from './Word'

export interface TranscriptTurnProps {
  readonly line: TranscriptLineData
  readonly mode: ReadingAid
  readonly onWordPress?: (word: LineWord, line: TranscriptLineData) => void
  /** A held word's peek opened or moved (`null`: it closed). */
  readonly onPeek?: (word: LineWord | null, line: TranscriptLineData) => void
  /** Tapping the English opens the whole sentence (the sheet's phrase layout). */
  readonly onSentencePress?: (line: TranscriptLineData) => void
  /** Hand-held or table size (the phone lying flat). */
  readonly scale?: TranscriptScale
  /** Development (fixtures, Gallery): hold the first word with this text. */
  readonly holdWord?: string
  /** Space after the turn. Defaults to the 24 pt turn gap (32 at table size); pass 0 for the last turn. */
  readonly spacing?: number
  /**
   * Words and English arriving in this turn resolve into focus as they mount. Defaults to true while the
   * turn is still being spoken (`line.endedAt` unset), so lines scrolled back into view or opened from
   * History never replay. Pass false to switch it off, true to force it.
   */
  readonly animateArrivals?: boolean
  /** Tapping the speaker name (14.2: rename in place). Without it the name is plain text. */
  readonly onSpeakerPress?: (line: TranscriptLineData) => void
  /** Drawn in place of the speaker name while it is being renamed (a field with the name). */
  readonly speakerEditor?: ReactNode
}

/** True when two snapshots of a turn draw the same thing. Cheap: identity first, then fields. */
export function turnContentEqual(a: TranscriptLineData, b: TranscriptLineData): boolean {
  if (a === b) return true
  if (
    a.id !== b.id ||
    a.source !== b.source ||
    a.speaker !== b.speaker ||
    a.english !== b.english ||
    a.englishPartial !== b.englishPartial ||
    a.stage !== b.stage ||
    a.glossVisible !== b.glossVisible ||
    a.gloss?.wordId !== b.gloss?.wordId ||
    a.gloss?.meaning !== b.gloss?.meaning ||
    a.words.length !== b.words.length
  ) {
    return false
  }
  if (a.chunks !== b.chunks) {
    if (a.chunks === undefined || b.chunks === undefined || a.chunks.length !== b.chunks.length) return false
    for (let i = 0; i < a.chunks.length; i++) if (!sameChunk(a.chunks[i]!, b.chunks[i]!)) return false
  }
  if (a.words === b.words) return true
  for (let i = 0; i < a.words.length; i++) if (!sameWord(a.words[i]!, b.words[i]!)) return false
  return true
}

/** Extra touch area around the speaker name, taken back with negative margins so nothing moves. */
const NAME_SLACK = 12

function SpeakerName({ name, onPress }: { readonly name: string; readonly onPress?: () => void }) {
  // One recognizer for the life of the name; it calls the latest handler (the line changes per caption).
  const latest = useRef(onPress)
  latest.current = onPress
  const pressable = onPress !== undefined
  const tap = useMemo(() => {
    if (!pressable) return undefined
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => latest.current?.()
    return recognizer
  }, [pressable])
  const text = (
    <Text
      fontSize={en.meta.size}
      lineHeight={en.meta.lineHeight}
      fontWeight={en.meta.weight}
      color={color.inkTertiary}
      numberOfLines={1}
      iosRenderer="core-text"
      layout={tap === undefined ? { marginBottom: space.s4 } : undefined}
    >
      {name}
    </Text>
  )
  if (tap === undefined) return text
  return (
    <View
      gestureRecognizers={[tap]}
      layout={{
        alignSelf: 'flex-start',
        paddingVertical: NAME_SLACK,
        paddingRight: NAME_SLACK,
        marginTop: -NAME_SLACK,
        marginBottom: space.s4 - NAME_SLACK,
        marginRight: -NAME_SLACK,
      }}
      {...a11yProps({ label: `${name}, rename`, role: 'button' })}
    >
      {text}
    </View>
  )
}

/** English ink and size by who spoke, the owner's stage and the scale (14.2). */
function englishStyle(source: TranscriptLineData['source'], stage: TranscriptLineData['stage'], scale: TranscriptScale): { ink: number; type: TypeStyle } {
  if (source === 'owner') return { ink: color.inkTertiary, type: scale === 'table' ? en.translationTable : en.translation } // they said it
  if (stage === 'reading') return { ink: color.inkTranslation, type: scale === 'table' ? en.translationTableStep : en.translationStep }
  return { ink: color.inkSecondary, type: scale === 'table' ? en.translationTable : en.translation }
}

/** The spotlight word's gloss at the first pause: the word, how it sounds, and its meaning in this sentence. */
const GlossLine = memo(function GlossLine({ word, meaning, mode, scale }: { readonly word: LineWord; readonly meaning: string; readonly mode: ReadingAid; readonly scale: TranscriptScale }) {
  const type = scale === 'table' ? gloss.table : gloss
  const aid = aidContent(word.aid, mode)
  return (
    <Reveal step="gloss" layout={{ marginTop: gloss.gap }} a11y={{ label: `${word.text}, ${meaning}` }}>
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: gloss.partGap }}>
        <Text fontSize={type.zh.size} lineHeight={type.zh.lineHeight} color={color.ink} numberOfLines={1} iosRenderer="core-text">
          {word.text}
        </Text>
        {aid.syllables !== null ? (
          <RespelledLine words={[aid.syllables]} ink={color.inkSecondary} type={type.aid} drawIn drawDelay={stepOf('gloss').duration * 0.4} />
        ) : aid.pinyin !== null ? (
          <Text fontSize={type.aid.size} lineHeight={type.aid.lineHeight} color={color.inkSecondary} numberOfLines={1} iosRenderer="core-text">
            {aid.pinyin}
          </Text>
        ) : null}
        <Text fontSize={type.meaning.size} lineHeight={type.meaning.lineHeight} color={color.inkTertiary} iosRenderer="label">
          {meaning}
        </Text>
      </View>
    </Reveal>
  )
})

function sameWords(a: readonly LineWord[], b: readonly LineWord[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (!sameWord(a[i]!, b[i]!)) return false
  return true
}

function sameChunk(a: TranscriptChunk, b: TranscriptChunk): boolean {
  return (
    a === b ||
    (a.id === b.id && a.closed === b.closed && a.english === b.english && a.englishPartial === b.englishPartial && sameWords(a.words, b.words))
  )
}

interface ChunkProps {
  readonly chunk: TranscriptChunk
  readonly owner: boolean
  readonly mode: ReadingAid
  readonly scale: TranscriptScale
  readonly english: { readonly ink: number; readonly type: TypeStyle }
  readonly live: boolean
  readonly onWordPress?: (word: LineWord) => void
  readonly onPeek?: (word: LineWord | null) => void
  /** Tapping this chunk's English (the whole turn's sentence opens). */
  readonly sentenceTap?: TapGestureRecognizer
  /** The spotlight's gloss, when it belongs to this chunk and its pause has come. */
  readonly gloss?: { readonly word: LineWord; readonly meaning: string }
  readonly holdWord?: string
}

/** One chunk: its Chinese with its own English directly under it (the owner's English above). */
const Chunk = memo(
  function Chunk({ chunk, owner, mode, scale, english, live, onWordPress, onPeek, sentenceTap, gloss: due, holdWord }: ChunkProps) {
    const chinese =
      chunk.words.length > 0 ? (
        <TranscriptLine
          words={chunk.words}
          mode={mode}
          live={live && !chunk.closed}
          scale={scale}
          {...(onWordPress === undefined ? {} : { onWordPress })}
          {...(onPeek === undefined ? {} : { onPeek })}
          {...(holdWord === undefined ? {} : { holdWord })}
        />
      ) : null
    const englishLine =
      chunk.english.length > 0 || (chunk.englishPartial ?? '').length > 0 ? (
        <View {...(sentenceTap === undefined ? {} : { gestureRecognizers: [sentenceTap] })}>
          <EnglishLine text={chunk.english} partial={chunk.englishPartial} live={live && !chunk.closed} ink={english.ink} type={english.type} />
        </View>
      ) : null
    const gap = chinese !== null && englishLine !== null ? <View layout={{ height: owner ? size.chunk.ownerInner : size.chunk.inner }} /> : null
    return (
      <View>
        {owner ? englishLine : chinese}
        {gap}
        {owner ? chinese : englishLine}
        {due !== undefined ? <GlossLine word={due.word} meaning={due.meaning} mode={mode} scale={scale} /> : null}
      </View>
    )
  },
  (a, b) =>
    sameChunk(a.chunk, b.chunk) &&
    a.owner === b.owner &&
    a.mode === b.mode &&
    a.scale === b.scale &&
    a.english === b.english &&
    a.onWordPress === b.onWordPress &&
    a.onPeek === b.onPeek &&
    a.sentenceTap === b.sentenceTap &&
    a.holdWord === b.holdWord &&
    a.gloss?.word === b.gloss?.word &&
    a.gloss?.meaning === b.gloss?.meaning,
)

/** A turn with no chunks is one chunk (History, saved lines). */
function chunksOf(line: TranscriptLineData): readonly TranscriptChunk[] {
  if (line.chunks !== undefined && line.chunks.length > 0) return line.chunks
  return [
    {
      id: line.id,
      words: line.words,
      english: line.english,
      ...(line.englishPartial === undefined ? {} : { englishPartial: line.englishPartial }),
      closed: line.endedAt !== undefined,
    },
  ]
}

export const TranscriptTurn = memo(
  function TranscriptTurn({
    line,
    mode,
    onWordPress,
    onPeek,
    onSentencePress,
    spacing = size.turnGap,
    animateArrivals,
    onSpeakerPress,
    speakerEditor,
    scale = 'hand',
    holdWord,
  }: TranscriptTurnProps) {
    const live = animateArrivals ?? line.endedAt === undefined
    const press = useMemo(
      () => (onWordPress === undefined ? undefined : (word: LineWord) => onWordPress(word, line)),
      [onWordPress, line],
    )
    const peek = useMemo(() => (onPeek === undefined ? undefined : (word: LineWord | null) => onPeek(word, line)), [onPeek, line])
    // Tapping the English opens the whole sentence (14.2). One recognizer for the life of the turn.
    const latestLine = useRef(line)
    latestLine.current = line
    const sentence = useRef(onSentencePress)
    sentence.current = onSentencePress
    const sentenceTap = useMemo(() => {
      const tap = new TapGestureRecognizer()
      tap.onTap = () => {
        closePeek()
        sentence.current?.(latestLine.current)
      }
      return tap
    }, [])
    const style = useMemo(() => englishStyle(line.source, line.stage, scale), [line.source, line.stage, scale])
    const owner = line.source === 'owner'
    const speakerPress = useMemo(() => (onSpeakerPress === undefined ? undefined : () => onSpeakerPress(line)), [onSpeakerPress, line])
    const glossWord = !owner && line.gloss !== undefined && line.glossVisible === true ? line.gloss : undefined
    const chunks = chunksOf(line)
    const between = scale === 'table' ? size.chunk.betweenTable : size.chunk.between

    return (
      <View layout={{ paddingBottom: spacing, gap: between }}>
        {speakerEditor !== undefined && speakerEditor !== null ? (
          <View layout={{ marginBottom: space.s4 - between }}>{speakerEditor}</View>
        ) : line.speaker !== undefined ? (
          <View layout={{ marginBottom: -between }}>
            <SpeakerName name={line.speaker} {...(speakerPress === undefined ? {} : { onPress: speakerPress })} />
          </View>
        ) : null}
        {chunks.map((chunk) => {
          const word = glossWord !== undefined ? chunk.words.find((w) => w.id === glossWord.wordId) : undefined
          return (
            <Chunk
              key={chunk.id}
              chunk={chunk}
              owner={owner}
              mode={mode}
              scale={scale}
              english={style}
              live={live}
              {...(press === undefined ? {} : { onWordPress: press })}
              {...(peek === undefined ? {} : { onPeek: peek })}
              {...(onSentencePress === undefined ? {} : { sentenceTap })}
              {...(holdWord !== undefined && chunk.words.some((w) => w.text === holdWord) ? { holdWord } : {})}
              {...(word !== undefined && glossWord !== undefined ? { gloss: { word, meaning: glossWord.meaning } } : {})}
            />
          )
        })}
      </View>
    )
  },
  (a, b) =>
    turnContentEqual(a.line, b.line) &&
    a.mode === b.mode &&
    a.spacing === b.spacing &&
    a.scale === b.scale &&
    a.onWordPress === b.onWordPress &&
    a.onPeek === b.onPeek &&
    a.onSentencePress === b.onSentencePress &&
    a.onSpeakerPress === b.onSpeakerPress &&
    a.speakerEditor === b.speakerEditor &&
    a.holdWord === b.holdWord,
)
