// One turn of the conversation (14.2; calm transcript 10.17): the speaker line when it is not obvious, then the
// turn's chunks. A chunk is a lead line over a secondary line, by side: a roommate's chunk leads with English
// (28/35 semibold) over the Chinese they said (24/34 regular); the owner's leads with Chinese (34/46 semibold) over
// the English they said (20/26 regular). The line not yet arrived (the translation, about 2 s later) holds one line
// of its size, so the said line never moves. The word behaviour (spotlight, dots, hold, tap) goes with the Chinese
// line at its size. The spotlight's gloss follows its chunk's Chinese at the pause. One left edge for every turn.
//
// Quick view (14): How it sounds adds a respelled line under each Chinese line; Word marks off drops the spotlight,
// dots and gloss; What was said off drops the secondary line. Acknowledgements (11.11) are one quiet line after the
// chunk they fell in. Three distances: 4 inside a chunk, 28 between chunks, 56 between turns. Closed chunks are
// memoised and never change again.
//
// For a List feed, give each turn its own row (type 'turn', key = line id) and pass `turnContentEqual`
// in `isContentEqualByType` so unchanged turns keep their binding. Pass stable callbacks (useCallback):
// a new callback identity re-renders every turn (their words still bail out).

import { memo, useMemo, useRef, type ReactNode } from 'react'
import { TapGestureRecognizer, Text, View } from 'nitro-ui-renderer'
import { ack as ackStyle, chunkLine, gloss, size, soundLine, speakerLine, transcript, type ChunkRole, type ReadingAid } from '../../theme/tokens'
import { useColors, type ColorRole } from '../../theme/scheme'
import { a11yProps } from '../a11y'
import { press } from '../../theme/tokens'
import { Reveal } from '../motion/Reveal'
import { stepOf } from '../motion/timing'
import { aidContent, PITCH_ROOM, scaledType, stepInk } from './layout'
import { closePeek } from './peek'
import { RespelledLine } from './ReadingAid'
import { EnglishLine } from './EnglishLine'
import { TranscriptLine } from './TranscriptLine'
import { DEFAULT_VIEW, type LineWord, type TranscriptAck, type TranscriptChunk, type TranscriptLineData, type TranscriptView } from './types'
import { usePress } from '../press'
import { sameWord } from './Word'

export interface TranscriptTurnProps {
  readonly line: TranscriptLineData
  readonly mode: ReadingAid
  readonly onWordPress?: (word: LineWord, line: TranscriptLineData) => void
  /** A held word's peek opened or moved (`null`: it closed). */
  readonly onPeek?: (word: LineWord | null, line: TranscriptLineData) => void
  /** Tapping the English opens the whole sentence (the sheet's phrase layout). */
  readonly onSentencePress?: (line: TranscriptLineData) => void
  /**
   * The focus transcript (10.8): this many of the turn's first chunks are "said" (one ink step down); the rest are
   * being said. 0 (default) draws everything at full ink; `Infinity` the whole turn said.
   */
  readonly saidChunks?: number
  /** Quick view (14): which layers show. Pass a shared object (`transcriptView`); a change re-renders each chunk once. */
  readonly view?: TranscriptView
  /** The word whose sheet is open: its 2 pt underline stays while the sheet is open (13.3). */
  readonly pressedWordId?: string
  /** Tapping an acknowledgement (11.11): a Chinese one opens the word sheet, an English one the phrase sheet. */
  readonly onAckPress?: (ack: TranscriptAck, line: TranscriptLineData) => void
  /** Development (fixtures, Gallery): hold the first word with this text. */
  readonly holdWord?: string
  /** Space after the turn. Defaults to the 56 pt turn gap; pass 0 for the last turn. */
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
  const c = useColors()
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
      fontSize={speakerLine.type.size}
      lineHeight={speakerLine.type.lineHeight}
      fontWeight={speakerLine.type.weight}
      color={c.inkTertiary}
      numberOfLines={1}
      iosRenderer="core-text"
      layout={tap === undefined ? { marginBottom: speakerLine.gap } : undefined}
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
        marginBottom: speakerLine.gap - NAME_SLACK,
        marginRight: -NAME_SLACK,
      }}
      {...a11yProps({ label: `${name}, rename`, role: 'button' })}
    >
      {text}
    </View>
  )
}

/** A role's ink (10.17 focus tones): being said, lead `ink` and secondary `inkSecondary`; said, one step down each. */
function inkOf(role: ChunkRole, said: boolean): ColorRole {
  return stepInk(chunkLine[role].ink, said ? transcript.said.step : 0)
}

/** How it sounds (14.2): the respelling of a Chinese line's words, one line under it, with pitch lines. */
const SoundLine = memo(function SoundLine({ words, mode, said }: { readonly words: readonly LineWord[]; readonly mode: ReadingAid; readonly said: boolean }) {
  const c = useColors()
  const ink = said ? c.inkQuiet : c.inkTertiary
  const type = scaledType(soundLine.type)
  if (mode === 'pinyin') {
    const text = words.map((w) => (w.aid ?? []).map((s) => s.pinyin).join('')).filter((t) => t.length > 0).join(' ')
    return (
      <Text fontSize={type.size} lineHeight={type.lineHeight} color={ink} iosRenderer="label" layout={{ marginTop: soundLine.gap }}>
        {text}
      </Text>
    )
  }
  const groups = words.map((w) => aidContent(w.aid, 'soundItOut').syllables).filter((g): g is NonNullable<typeof g> => g !== null)
  return (
    <View layout={{ marginTop: soundLine.gap }}>
      <RespelledLine words={groups} ink={ink} type={type} />
    </View>
  )
})

/** An acknowledgement (11.11): one quiet line, 12 under the chunk it fell in and 16 above the next. */
const AckLine = memo(function AckLine({ acks, onPress }: { readonly acks: readonly TranscriptAck[]; readonly onPress?: (ack: TranscriptAck) => void }) {
  const c = useColors()
  const first = acks[0]!
  const type = scaledType(first.language === 'zh' ? ackStyle.zh : ackStyle.en)
  const ink = first.language === 'zh' ? c.inkTertiary : c.inkQuiet
  const latest = useRef(onPress)
  latest.current = onPress
  const recognizers = usePress({ mode: 'tap', onPress: () => latest.current?.(acks.at(-1)!) })
  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ alignSelf: 'flex-start', marginTop: ackStyle.above - size.chunk.between, marginBottom: ackStyle.below - size.chunk.between }}
      {...a11yProps({ label: acks.map((a) => a.text).join(', '), role: 'button' })}
    >
      <Text fontSize={type.size} lineHeight={type.lineHeight} color={ink} iosRenderer="label">
        {acks.slice(-3).map((a) => a.text).join(' · ')}
      </Text>
    </View>
  )
})

/** A chunk's English: tapping it opens the sentence, pressed as a layer in its own shape (13.3: 8 past each end). */
const PressableEnglish = memo(function PressableEnglish({ children, onPress }: { readonly children: ReactNode; readonly onPress?: () => void }) {
  const latest = useRef(onPress)
  latest.current = onPress
  const recognizers = usePress({ mode: 'tap', onPress: () => latest.current?.() })
  if (onPress === undefined) return <>{children}</>
  const pad = press.englishPad
  return (
    <View
      gestureRecognizers={recognizers}
      layout={{ marginHorizontal: -pad.x, paddingHorizontal: pad.x, marginTop: -pad.top, paddingTop: pad.top, paddingBottom: pad.bottom }}
      style={{ cornerRadius: pad.radius }}
    >
      {children}
    </View>
  )
})

/** The spotlight word's gloss at the first pause: the word, how it sounds, and its meaning in this sentence. */
const GlossLine = memo(function GlossLine({ word, meaning, mode, said }: { readonly word: LineWord; readonly meaning: string; readonly mode: ReadingAid; readonly said: boolean }) {
  const c = useColors()
  const aid = aidContent(word.aid, mode)
  const steps = said ? transcript.said.step : 0
  return (
    <Reveal step="gloss" layout={{ marginTop: size.chunk.gloss + PITCH_ROOM }} a11y={{ label: `${word.text}, ${meaning}` }}>
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: gloss.partGap }}>
        <Text fontSize={scaledType(gloss.zh).size} lineHeight={scaledType(gloss.zh).lineHeight} color={c[stepInk('ink', steps)]} numberOfLines={1} iosRenderer="core-text">
          {word.text}
        </Text>
        {aid.syllables !== null ? (
          <RespelledLine words={[aid.syllables]} ink={c[stepInk('inkSecondary', steps)]} type={scaledType(gloss.aid)} drawIn drawDelay={stepOf('gloss').duration * 0.4} />
        ) : aid.pinyin !== null ? (
          <Text fontSize={scaledType(gloss.aid).size} lineHeight={scaledType(gloss.aid).lineHeight} color={c[stepInk('inkSecondary', steps)]} numberOfLines={1} iosRenderer="core-text">
            {aid.pinyin}
          </Text>
        ) : null}
        <Text fontSize={scaledType(gloss.meaning).size} lineHeight={scaledType(gloss.meaning).lineHeight} color={c[stepInk('inkTertiary', steps)]} iosRenderer="label">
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

function sameAcks(a: readonly TranscriptAck[] | undefined, b: readonly TranscriptAck[] | undefined): boolean {
  if (a === b) return true
  if (a === undefined || b === undefined || a.length !== b.length) return false
  return a.every((x, i) => x.id === b[i]!.id && x.text === b[i]!.text)
}

function sameChunk(a: TranscriptChunk, b: TranscriptChunk): boolean {
  return (
    a === b ||
    (a.id === b.id &&
      a.closed === b.closed &&
      a.english === b.english &&
      a.englishPartial === b.englishPartial &&
      a.spoken === b.spoken &&
      a.reserve === b.reserve &&
      sameAcks(a.acks, b.acks) &&
      sameWords(a.words, b.words))
  )
}

interface ChunkProps {
  readonly chunk: TranscriptChunk
  readonly owner: boolean
  readonly mode: ReadingAid
  readonly said: boolean
  readonly live: boolean
  readonly view: TranscriptView
  readonly pressedWordId?: string
  readonly onWordPress?: (word: LineWord) => void
  readonly onPeek?: (word: LineWord | null) => void
  /** Tapping this chunk's English (the whole turn's sentence opens). */
  readonly onEnglishPress?: () => void
  readonly onAckPress?: (ack: TranscriptAck) => void
  /** The spotlight's gloss, when it belongs to this chunk and its pause has come. */
  readonly gloss?: { readonly word: LineWord; readonly meaning: string }
  readonly holdWord?: string
}

/**
 * One chunk (10.17): the lead line, 4, the secondary line; with How it sounds, a respelled line 2 under each Chinese
 * line; the gloss 4 under the Chinese. A line that has not arrived holds one line of its size (`reserve`), so the
 * said line never moves when it comes. The Chinese line's closing punctuation hangs.
 */
const Chunk = memo(
  function Chunk({ chunk, owner, mode, said, live, view, pressedWordId, onWordPress, onPeek, onEnglishPress, onAckPress, gloss: due, holdWord }: ChunkProps) {
    const c = useColors()
    const spoken = chunk.spoken ?? (owner ? 'en' : 'zh')
    const lead = spoken === 'zh' ? 'en' : 'zh'
    const open = live && !chunk.closed
    const draw = (language: 'zh' | 'en', role: ChunkRole) => {
      const type = scaledType(chunkLine[role][language])
      const ink = inkOf(role, said)
      if (language === 'zh') {
        if (chunk.words.length > 0) {
          return (
            <View key={`${chunk.id}:zh`}>
              <TranscriptLine
                words={chunk.words}
                mode={mode}
                live={open}
                base={ink}
                glyph={chunkLine[role].zh}
                plain={!view.marks}
                hangLast
                {...(pressedWordId === undefined ? {} : { highlightId: pressedWordId })}
                {...(onWordPress === undefined ? {} : { onWordPress })}
                {...(onPeek === undefined ? {} : { onPeek })}
                {...(holdWord === undefined ? {} : { holdWord })}
              />
              {view.sound ? <SoundLine words={chunk.words} mode={mode} said={said} /> : null}
            </View>
          )
        }
      } else if (chunk.english.length > 0 || (chunk.englishPartial ?? '').length > 0) {
        return (
          <PressableEnglish key={`${chunk.id}:en`} {...(onEnglishPress === undefined ? {} : { onPress: onEnglishPress })}>
            <EnglishLine text={chunk.english} partial={chunk.englishPartial} live={open} ink={c[ink]} partialInk={c.inkTertiary} type={type} />
          </PressableEnglish>
        )
      }
      return chunk.reserve === language ? <View layout={{ height: type.lineHeight }} /> : null
    }
    const first = draw(lead, 'lead')
    const second = view.said ? draw(spoken, 'secondary') : null
    const acks = chunk.acks
    return (
      <>
        <View>
          {first}
          {first !== null && second !== null ? <View layout={{ height: size.chunk.inner }} /> : null}
          {second}
          {due !== undefined && view.marks && (view.said || lead === 'zh') ? <GlossLine word={due.word} meaning={due.meaning} mode={mode} said={said} /> : null}
        </View>
        {acks !== undefined && acks.length > 0 ? <AckLine acks={acks} {...(onAckPress === undefined ? {} : { onPress: onAckPress })} /> : null}
      </>
    )
  },
  (a, b) =>
    sameChunk(a.chunk, b.chunk) &&
    a.owner === b.owner &&
    a.mode === b.mode &&
    a.said === b.said &&
    a.view === b.view &&
    a.pressedWordId === b.pressedWordId &&
    a.onWordPress === b.onWordPress &&
    a.onPeek === b.onPeek &&
    a.onEnglishPress === b.onEnglishPress &&
    a.onAckPress === b.onAckPress &&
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
    holdWord,
    saidChunks = 0,
    view = DEFAULT_VIEW,
    pressedWordId,
    onAckPress,
  }: TranscriptTurnProps) {
    const live = animateArrivals ?? line.endedAt === undefined
    const press = useMemo(
      () => (onWordPress === undefined ? undefined : (word: LineWord) => onWordPress(word, line)),
      [onWordPress, line],
    )
    const peek = useMemo(() => (onPeek === undefined ? undefined : (word: LineWord | null) => onPeek(word, line)), [onPeek, line])
    // Tapping the English opens the whole sentence (14.2). One callback for the life of the turn.
    const latestLine = useRef(line)
    latestLine.current = line
    const sentence = useRef(onSentencePress)
    sentence.current = onSentencePress
    const hasSentence = onSentencePress !== undefined
    const englishPress = useMemo(
      () =>
        hasSentence
          ? () => {
              closePeek()
              sentence.current?.(latestLine.current)
            }
          : undefined,
      [hasSentence],
    )
    const ackLatest = useRef(onAckPress)
    ackLatest.current = onAckPress
    const hasAck = onAckPress !== undefined
    const ackPress = useMemo(() => (hasAck ? (ack: TranscriptAck) => ackLatest.current?.(ack, latestLine.current) : undefined), [hasAck])
    const owner = line.source === 'owner'
    const speakerPress = useMemo(() => (onSpeakerPress === undefined ? undefined : () => onSpeakerPress(line)), [onSpeakerPress, line])
    const glossWord = !owner && line.gloss !== undefined && line.glossVisible === true ? line.gloss : undefined
    const chunks = chunksOf(line)
    const between = size.chunk.between

    return (
      // One left edge for every turn (10.17): the lead line's language says whose turn it is.
      <View layout={{ paddingBottom: spacing, gap: between }}>
        {speakerEditor !== undefined && speakerEditor !== null ? (
          <View layout={{ marginBottom: speakerLine.gap - between }}>{speakerEditor}</View>
        ) : line.speaker !== undefined ? (
          <View layout={{ marginBottom: -between }}>
            <SpeakerName name={line.speaker} {...(speakerPress === undefined ? {} : { onPress: speakerPress })} />
          </View>
        ) : null}
        {chunks.map((chunk, i) => {
          const word = glossWord !== undefined ? chunk.words.find((w) => w.id === glossWord.wordId) : undefined
          const said = i < saidChunks
          const pressed = pressedWordId !== undefined && chunk.words.some((w) => w.id === pressedWordId) ? pressedWordId : undefined
          return (
            <Chunk
              key={chunk.id}
              chunk={chunk}
              owner={owner}
              mode={mode}
              said={said}
              live={live}
              view={view}
              {...(pressed === undefined ? {} : { pressedWordId: pressed })}
              {...(press === undefined ? {} : { onWordPress: press })}
              {...(peek === undefined ? {} : { onPeek: peek })}
              {...(englishPress === undefined ? {} : { onEnglishPress: englishPress })}
              {...(ackPress === undefined ? {} : { onAckPress: ackPress })}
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
    a.saidChunks === b.saidChunks &&
    a.view === b.view &&
    a.pressedWordId === b.pressedWordId &&
    a.onWordPress === b.onWordPress &&
    a.onPeek === b.onPeek &&
    a.onSentencePress === b.onSentencePress &&
    a.onAckPress === b.onAckPress &&
    a.onSpeakerPress === b.onSpeakerPress &&
    a.speakerEditor === b.speakerEditor &&
    a.holdWord === b.holdWord,
)
