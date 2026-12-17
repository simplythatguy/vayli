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
import { TapGestureRecognizer, View } from 'nitro-ui-renderer'
import { Text } from '../Text'
import { TranscriptScope } from '../textSize'
import { ack as ackStyle, chunkLine, gloss, size, soundLine, space, speakerLine, transcript, type ChunkRole, type ReadingAid } from '../../theme/tokens'
import { useColors, type ColorRole } from '../../theme/scheme'
import { a11yProps, type A11y } from '../a11y'
import { press } from '../../theme/tokens'
import { Reveal } from '../motion/Reveal'
import { Swap } from '../motion/Swap'
import { MotionViewHost } from '../motion/native'
import { entranceOf, stepOf } from '../motion/timing'
import { isReducedMotion } from '../settings'
import type { ViewRef } from 'nitro-ui-renderer'
import { aidContent, PITCH_ROOM, scaledType } from './layout'
import { closePeek } from './peek'
import { RespelledLine } from './ReadingAid'
import { EnglishLine, joinEnglish } from './EnglishLine'
import { splitWords } from './words'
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
   * Live, the newest turn while following: the empty room kept under the newest chunk's top (calm transcript 12.4).
   * The turn is at least that top plus this tall, so the newest chunk grows down into empty space and the row's
   * height, and so the column, changes only when a chunk opens (docs/MOTION.md, "How text arrives").
   */
  readonly room?: number
  /** Tapping the speaker name (14.2: rename in place). Without it the name is plain text. */
  readonly onSpeakerPress?: (line: TranscriptLineData) => void
  /** Drawn in place of the speaker name while it is being renamed (a field with the name). */
  readonly speakerEditor?: ReactNode
  /** "This is me" on the name line (`line.offerIsMe`). */
  readonly onIsMe?: (line: TranscriptLineData) => void
}

/** True when two snapshots of a turn draw the same thing. Cheap: identity first, then fields. */
export function turnContentEqual(a: TranscriptLineData, b: TranscriptLineData): boolean {
  if (a === b) return true
  if (
    a.id !== b.id ||
    a.source !== b.source ||
    a.speaker !== b.speaker ||
    a.speakerSlot !== b.speakerSlot ||
    a.offerIsMe !== b.offerIsMe ||
    a.english !== b.english ||
    a.englishPartial !== b.englishPartial ||
    a.glossVisible !== b.glossVisible ||
    a.speakerAt !== b.speakerAt ||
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

/** A quiet tap after the name (or alone, for a voice not named yet) while the owner is not known: "This is me" (docs/speaker-id.md §8.5). */
function IsMe({ onPress, first = false }: { readonly onPress: () => void; readonly first?: boolean }) {
  const c = useColors()
  const latest = useRef(onPress)
  latest.current = onPress
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => latest.current()
    return recognizer
  }, [])
  return (
    <View
      gestureRecognizers={[tap]}
      layout={{ paddingVertical: NAME_SLACK, paddingHorizontal: NAME_SLACK, marginVertical: -NAME_SLACK, marginLeft: (first ? 0 : space.s8) - NAME_SLACK }}
      {...a11yProps({ label: 'This is me', role: 'button' })}
    >
      <Text fontSize={speakerLine.type.size} lineHeight={speakerLine.type.lineHeight} color={c.inkQuiet} numberOfLines={1} iosRenderer="core-text">
        This is me
      </Text>
    </View>
  )
}

/** The name line's room when speaker recognition keeps it (`speakerSlot`). */
function slotHeight(): number {
  return scaledType(speakerLine.type).lineHeight + speakerLine.gap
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

/**
 * A role's ink (10.17): lead `ink`, secondary `inkSecondary`. Every chunk keeps its ink: nothing recedes when the next
 * chunk opens (owner, 2026-12-07: "the black flash after every block is weird … feels laggy"; measured in
 * docs/MOTION.md, "Nothing darkens").
 */
function inkOf(role: ChunkRole): ColorRole {
  return chunkLine[role].ink
}

/** How it sounds (14.2): the respelling of a Chinese line's words, one line under it, with pitch lines. */
const SoundLine = memo(function SoundLine({ words, mode, at }: { readonly words: readonly LineWord[]; readonly mode: ReadingAid; readonly at?: number }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const entrance = useMemo(() => (at === undefined ? undefined : arrivalAt(at)), [])
  if (entrance === undefined) return <SoundLineBody words={words} mode={mode} />
  return (
    <MotionViewHost entrance={entrance}>
      <SoundLineBody words={words} mode={mode} />
    </MotionViewHost>
  )
})

const SoundLineBody = memo(function SoundLineBody({ words, mode }: { readonly words: readonly LineWord[]; readonly mode: ReadingAid }) {
  const c = useColors()
  const ink = c.inkTertiary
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
const AckLine = memo(function AckLine({ acks, onPress, at }: { readonly acks: readonly TranscriptAck[]; readonly onPress?: (ack: TranscriptAck) => void; readonly at?: number }) {
  const c = useColors()
  const first = acks[0]!
  const type = scaledType(first.language === 'zh' ? ackStyle.zh : ackStyle.en)
  const ink = first.language === 'zh' ? c.inkTertiary : c.inkQuiet
  const latest = useRef(onPress)
  latest.current = onPress
  const recognizers = usePress({ mode: 'tap', onPress: () => latest.current?.(acks.at(-1)!) })
  // On Live it resolves with its chunk's said line, in place.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const entrance = useMemo(() => (at === undefined ? undefined : arrivalAt(at)), [])
  return (
    <MotionViewHost
      entrance={entrance}
      gestureRecognizers={recognizers}
      layout={{ alignSelf: 'flex-start', marginTop: ackStyle.above - size.chunk.between, marginBottom: ackStyle.below - size.chunk.between }}
      {...a11yProps({ label: acks.map((a) => a.text).join(', '), role: 'button' })}
    >
      <Text fontSize={type.size} lineHeight={type.lineHeight} color={ink} iosRenderer="label">
        {acks.slice(-3).map((a) => a.text).join(' · ')}
      </Text>
    </MotionViewHost>
  )
})

/**
 * The screen reader's view of a chunk (section 12): once it has closed and shown its said line, one element that reads
 * the lead line, then the said line, then the gloss; while it is still arriving, nothing, so nothing is read word by
 * word as it streams. Inside it, the words are not separate elements: each Chinese word on screen is a custom action
 * ("Look up 牛奶", VoiceOver's Actions rotor, TalkBack's actions menu) that opens the word sheet a tap opens.
 */
function chunkA11y(
  chunk: TranscriptChunk,
  lead: 'zh' | 'en',
  said: 'zh' | 'en' | undefined,
  due: { readonly word: LineWord; readonly meaning: string } | undefined,
  stage: TranscriptChunk['stage'],
  onWord: ((word: LineWord) => void) | undefined,
): A11y {
  if (!chunk.closed || (stage !== undefined && stage.said === undefined)) return { hidden: true }
  const text = (language: 'zh' | 'en') => (language === 'zh' ? chunk.words.map((w) => w.text + (w.trailing ?? '')).join('') : joinEnglish(chunk.english, chunk.englishPartial))
  const parts = [text(lead), ...(said === undefined ? [] : [text(said)]), ...(due === undefined ? [] : [`${due.word.text}, ${due.meaning}`])]
  // A pause between parts: a comma, unless the part already ends on a mark ("three times," + "我给…").
  const label = parts.filter((p) => p.length > 0).reduce((out, part) => (out === '' ? part : `${out}${/[,.!?;:，。！？；：…]$/.test(out) ? ' ' : ', '}${part}`), '')
  const actions = onWord === undefined || (lead !== 'zh' && said !== 'zh') ? [] : lookUps(chunk.words, onWord)
  return actions.length === 0 ? { label } : { label, actions }
}

const HAN = /[\u3400-\u9fff\uf900-\ufaff]/

/** One "Look up" per Chinese word of the chunk, in order, each word once. */
function lookUps(words: readonly LineWord[], onWord: (word: LineWord) => void): NonNullable<A11y['actions']> {
  const seen = new Set<string>()
  const out: { name: string; onActivate: () => void }[] = []
  for (const word of words) {
    if (word.isPartial || !HAN.test(word.text) || seen.has(word.text)) continue
    seen.add(word.text)
    out.push({ name: `Look up ${word.text}`, onActivate: () => onWord(word) })
  }
  return out
}

/** A piece of a staged turn resolving at `at` (performance.now() ms): blur and opacity in place, the said line's look. */
function arrivalAt(at: number) {
  const reduced = isReducedMotion()
  const delay = Math.max(0, (at - performance.now()) / 1000)
  return entranceOf('said', 0, delay, reduced)
}

/** Each word's time for a line that arrives at `at`, `step` ms apart (0: as one piece). */
function timesOf(count: number, said: { readonly at: number; readonly step: number }): number[] {
  const out: number[] = []
  for (let i = 0; i < count; i++) out.push(said.at + i * said.step)
  return out
}

/**
 * A chunk's English: tapping it opens the sentence, pressed as a layer in its own shape (13.3: 8 past each end). To a
 * screen reader it is one button named by the sentence (Android draws the line one view per word, which TalkBack read
 * word by word); on iOS the chunk around it is the element.
 */
const PressableEnglish = memo(function PressableEnglish({ children, label, onPress }: { readonly children: ReactNode; readonly label: string; readonly onPress?: () => void }) {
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
      {...a11yProps({ label, role: 'button' })}
    >
      {children}
    </View>
  )
})

/** The spotlight word's gloss at the first pause: the word, how it sounds, and its meaning in this sentence. */
const GlossLine = memo(function GlossLine({ word, meaning, mode }: { readonly word: LineWord; readonly meaning: string; readonly mode: ReadingAid }) {
  const c = useColors()
  const aid = aidContent(word.aid, mode)
  return (
    <Reveal step="gloss" layout={{ marginTop: size.chunk.gloss + PITCH_ROOM }} a11y={{ label: `${word.text}, ${meaning}` }}>
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: gloss.partGap }}>
        <Text fontSize={scaledType(gloss.zh).size} lineHeight={scaledType(gloss.zh).lineHeight} color={c.ink} numberOfLines={1} iosRenderer="core-text">
          {word.text}
        </Text>
        {aid.syllables !== null ? (
          <RespelledLine words={[aid.syllables]} ink={c.inkSecondary} type={scaledType(gloss.aid)} drawIn drawDelay={stepOf('gloss').duration * 0.4} />
        ) : aid.pinyin !== null ? (
          <Text fontSize={scaledType(gloss.aid).size} lineHeight={scaledType(gloss.aid).lineHeight} color={c.inkSecondary} numberOfLines={1} iosRenderer="core-text">
            {aid.pinyin}
          </Text>
        ) : null}
        <Text fontSize={scaledType(gloss.meaning).size} lineHeight={scaledType(gloss.meaning).lineHeight} color={c.inkTertiary} iosRenderer="label">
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
      a.lead === b.lead &&
      a.reserve === b.reserve &&
      a.continues === b.continues &&
      a.stage === b.stage &&
      sameAcks(a.acks, b.acks) &&
      sameWords(a.words, b.words))
  )
}

interface ChunkProps {
  readonly chunk: TranscriptChunk
  readonly owner: boolean
  readonly mode: ReadingAid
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
  /** Sits under the chunk above as its continuation (`TranscriptChunk.continues`), with no chunk gap. */
  readonly continues?: boolean
}

/**
 * One chunk (10.17): the lead line, 4, the secondary line; with How it sounds, a respelled line 2 under each Chinese
 * line; the gloss 4 under the Chinese. A line that has not arrived holds one line of its size (`reserve`), so the
 * said line never moves when it comes. The Chinese line's closing punctuation hangs.
 */
const Chunk = memo(
  function Chunk({ chunk, owner, mode, view, pressedWordId, onWordPress, onPeek, onEnglishPress, onAckPress, gloss: due, holdWord, continues = false }: ChunkProps) {
    const c = useColors()
    const spoken = chunk.spoken ?? (owner ? 'en' : 'zh')
    const lead = chunk.lead ?? (spoken === 'zh' ? 'en' : 'zh')
    const secondary = lead === 'zh' ? 'en' : 'zh'
    // Staged on Live (docs/MOTION.md, "How text arrives"): the lead's words resolve at their times; the said line is
    // drawn only once its chunk has closed, and then resolves once, under the lead.
    const stage = chunk.stage
    const saidTimes = useMemo(() => {
      if (stage?.said === undefined) return undefined
      const count = secondary === 'zh' ? chunk.words.length : splitWords(joinEnglish(chunk.english, chunk.englishPartial)).length
      return timesOf(count, stage.said)
    }, [stage?.said, secondary, chunk.words.length, chunk.english, chunk.englishPartial])
    const draw = (language: 'zh' | 'en', role: ChunkRole) => {
      const type = scaledType(chunkLine[role][language])
      const ink = inkOf(role)
      const reveal = stage === undefined ? undefined : role === 'lead' ? stage.lead : saidTimes
      // The said line resolves as one piece in `saidMs`, and is done before the column's next step (src/app/stage.ts).
      const revealMs = role === 'lead' ? undefined : transcript.cadence.saidMs
      if (stage !== undefined && reveal === undefined) return null
      if (language === 'zh') {
        if (chunk.words.length > 0) {
          return (
            <View key={`${chunk.id}:zh`}>
              <TranscriptLine
                words={chunk.words}
                mode={mode}
                base={ink}
                glyph={chunkLine[role].zh}
                plain={!view.marks}
                hangLast
                {...(reveal === undefined ? {} : { reveal })}
                {...(revealMs === undefined ? {} : { revealMs })}
                {...(pressedWordId === undefined ? {} : { highlightId: pressedWordId })}
                {...(onWordPress === undefined ? {} : { onWordPress })}
                {...(onPeek === undefined ? {} : { onPeek })}
                {...(holdWord === undefined ? {} : { holdWord })}
              />
              {view.sound && (stage === undefined || stage.said !== undefined) ? (
                <SoundLine words={chunk.words} mode={mode} {...(stage?.said === undefined ? {} : { at: stage.said.at })} />
              ) : null}
            </View>
          )
        }
      } else if (chunk.english.length > 0 || (chunk.englishPartial ?? '').length > 0) {
        return (
          <PressableEnglish key={`${chunk.id}:en`} label={joinEnglish(chunk.english, chunk.englishPartial)} {...(onEnglishPress === undefined ? {} : { onPress: onEnglishPress })}>
            <EnglishLine text={chunk.english} partial={chunk.englishPartial} ink={c[ink]} partialInk={c.inkTertiary} type={type} {...(reveal === undefined ? {} : { reveal })} {...(revealMs === undefined ? {} : { revealMs })} />
          </PressableEnglish>
        )
      }
      return stage === undefined && chunk.reserve === language ? <View layout={{ height: type.lineHeight }} /> : null
    }
    const first = draw(lead, 'lead')
    const second = view.said ? draw(secondary, 'secondary') : null
    const acks = stage !== undefined && stage.said === undefined ? undefined : chunk.acks
    return (
      <>
        {/* A continuation's said line follows the said line above as its next line would (line boxes touch). */}
        <View layout={continues ? { marginTop: -size.chunk.between } : undefined} {...a11yProps(chunkA11y(chunk, lead, view.said ? secondary : undefined, due, stage, onWordPress))}>
          {first}
          {first !== null && second !== null ? <View layout={{ height: size.chunk.inner }} /> : null}
          {second}
          {due !== undefined && view.marks && (view.said || lead === 'zh') ? <GlossLine word={due.word} meaning={due.meaning} mode={mode} /> : null}
        </View>
        {acks !== undefined && acks.length > 0 ? (
          <AckLine acks={acks} {...(onAckPress === undefined ? {} : { onPress: onAckPress })} {...(stage?.said === undefined ? {} : { at: stage.said.at })} />
        ) : null}
      </>
    )
  },
  (a, b) =>
    sameChunk(a.chunk, b.chunk) &&
    a.owner === b.owner &&
    a.mode === b.mode &&
    a.view === b.view &&
    a.pressedWordId === b.pressedWordId &&
    a.onWordPress === b.onWordPress &&
    a.onPeek === b.onPeek &&
    a.onEnglishPress === b.onEnglishPress &&
    a.onAckPress === b.onAckPress &&
    a.holdWord === b.holdWord &&
    a.continues === b.continues &&
    a.gloss?.word === b.gloss?.word &&
    a.gloss?.meaning === b.gloss?.meaning,
)

/**
 * Whether chunk `i` sits as the continuation of the one above: it has no lead of its own, and nothing (an
 * acknowledgement line, or the spotlight's gloss, which arrives at a pause) stands between it and the said line above.
 */
function continues(chunks: readonly TranscriptChunk[], i: number, glossWordId?: string): boolean {
  const above = chunks[i - 1]
  if (chunks[i]?.continues !== true || above === undefined) return false
  return (above.acks === undefined || above.acks.length === 0) && (glossWordId === undefined || !above.words.some((w) => w.id === glossWordId))
}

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
    room,
    onSpeakerPress,
    speakerEditor,
    onIsMe,
    holdWord,
    view = DEFAULT_VIEW,
    pressedWordId,
    onAckPress,
  }: TranscriptTurnProps) {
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
    // The room under the newest chunk (Live, following): its top is measured once, when it opens, from the content
    // laid out before it (the earlier chunks are complete by then), so the row's height changes only at an opening.
    const content = useRef<ViewRef | null>(null)
    const tops = useRef(new Map<string, number>())
    const newest = chunks[chunks.length - 1]
    let minHeight: number | undefined
    if (room !== undefined && newest !== undefined) {
      let top = tops.current.get(newest.id)
      if (top === undefined) {
        const speakerTop = line.speaker !== undefined || line.speakerSlot === true ? slotHeight() : 0
        const measured = chunks.length > 1 ? content.current?.getFrame().height : undefined
        top = measured !== undefined && measured > 0 ? measured + (continues(chunks, chunks.length - 1, glossWord?.wordId) ? 0 : between) : speakerTop
        tops.current.set(newest.id, top)
      }
      minHeight = top + room
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const speakerEntrance = useMemo(() => (line.speakerAt === undefined ? undefined : arrivalAt(line.speakerAt)), [line.speakerAt])
    const slot = line.speakerSlot === true && (speakerEditor === undefined || speakerEditor === null)
    const isMeLatest = useRef(onIsMe)
    isMeLatest.current = onIsMe
    const isMe = useMemo(() => () => isMeLatest.current?.(latestLine.current), [])
    const offerIsMe = line.offerIsMe === true && onIsMe !== undefined
    // The gap to the next turn is measured to the top of its name line, which every turn keeps in this mode.
    const bottom = line.speakerSlot === true ? Math.max(0, spacing - slotHeight()) : spacing

    return (
      // One left edge for every turn (10.17): the lead line's language says whose turn it is. Its type is scaled by the
      // transcript's own rule (`scaledType`), so the kit's Text adds no second scale inside it.
      <TranscriptScope value>
      <View layout={{ paddingBottom: bottom, ...(minHeight === undefined ? {} : { minHeight: minHeight + bottom }) }}>
      <View ref={content} layout={{ gap: between }}>
        {slot ? (
          // The name line's room, always kept: a name arriving or changing resolves in it (out, then in); nothing moves.
          <MotionViewHost entrance={speakerEntrance} layout={{ height: slotHeight(), marginBottom: -between }}>
            {/* The name swaps only when the name changes; "This is me" comes and goes on its own (it moves to the newest
                named turn), so an unchanged name never blinks. */}
            <Swap contentKey={line.speaker ?? ''}>
              <View layout={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                {line.speaker !== undefined ? <SpeakerName name={line.speaker} {...(speakerPress === undefined ? {} : { onPress: speakerPress })} /> : null}
                <Swap contentKey={offerIsMe ? 1 : 0}>{offerIsMe ? <IsMe onPress={isMe} first={line.speaker === undefined} /> : null}</Swap>
              </View>
            </Swap>
          </MotionViewHost>
        ) : speakerEditor !== undefined && speakerEditor !== null ? (
          <View layout={{ marginBottom: speakerLine.gap - between }}>{speakerEditor}</View>
        ) : line.speaker !== undefined ? (
          <MotionViewHost entrance={speakerEntrance} layout={{ marginBottom: -between }}>
            <SpeakerName name={line.speaker} {...(speakerPress === undefined ? {} : { onPress: speakerPress })} />
          </MotionViewHost>
        ) : null}
        {chunks.map((chunk, i) => {
          const word = glossWord !== undefined ? chunk.words.find((w) => w.id === glossWord.wordId) : undefined
          const pressed = pressedWordId !== undefined && chunk.words.some((w) => w.id === pressedWordId) ? pressedWordId : undefined
          return (
            <Chunk
              key={chunk.id}
              chunk={chunk}
              continues={continues(chunks, i, glossWord?.wordId)}
              owner={owner}
              mode={mode}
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
      </View>
      </TranscriptScope>
    )
  },
  (a, b) =>
    turnContentEqual(a.line, b.line) &&
    a.mode === b.mode &&
    a.spacing === b.spacing &&
    a.room === b.room &&
    a.view === b.view &&
    a.pressedWordId === b.pressedWordId &&
    a.onWordPress === b.onWordPress &&
    a.onPeek === b.onPeek &&
    a.onSentencePress === b.onSentencePress &&
    a.onAckPress === b.onAckPress &&
    a.onSpeakerPress === b.onSpeakerPress &&
    a.onIsMe === b.onIsMe &&
    a.speakerEditor === b.speakerEditor &&
    a.holdWord === b.holdWord,
)
