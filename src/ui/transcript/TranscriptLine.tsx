// A line of Chinese (13.7, calm transcript): a wrapping row of character boxes, plain and evenly set, with no
// reading aid and no gap between words. Chinese breaks between any two characters; punctuation rides in the
// box before it.
//
// Words are keyed by their stable id and memoised (Word.tsx), so appending or revising the last words
// re-renders only those words. The line itself is memoised on its words array.
//
// The peek. Holding a word for 0.35 s opens a band (`readingAid.peekBand`, 64 pt) above the visual row it sits
// on (that row's boxes take the band as a top margin, so the lines above move up and nothing below moves), and the word's sound
// and meaning resolve into the band. Holding another word moves the peek there, strictly out then in (the old
// peek is fully gone before the new one resolves); a tap anywhere, a scroll or another line's peek closes it
// (`closePeek`). NitroUI 0.4.0 gestures report no touch location, so the peek
// cannot follow a finger sliding along the line; holding the next word moves it instead.

import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { View, type ViewRef } from 'nitro-ui-renderer'
import { peek as peekToken, readingAid, type ReadingAid, type TypeStyle } from '../../theme/tokens'
import { useColors, type ColorRole } from '../../theme/scheme'
import { haptic } from '../haptics'
import { stepOut } from '../motion/animate'
import { MotionRevealHost, MotionViewHost, type MotionView } from '../motion/native'
import { useWordReveal } from '../motion/flow'
import { entranceOf } from '../motion/timing'
import { isReducedMotion } from '../settings'
import { aidContent, charCells, hangRoom, lineJoins, lineMetrics, metricsFor, type PairCell } from './layout'
import { claimPeek, closePeek, releasePeek } from './peek'
import { PeekContent } from './ReadingAid'
import type { LineVariant, LineWord } from './types'
import { sameWord, Word, type WordEvents } from './Word'
import { TranscriptScope } from '../textSize'

export interface TranscriptLineProps {
  readonly words: readonly LineWord[]
  /** The spelling the peek uses (Sound it out, Pinyin, Both). The line itself never shows an aid. */
  readonly mode: ReadingAid
  readonly variant?: LineVariant
  /** Sentence variant: the word drawn in `ink` with a solid underline. */
  readonly highlightId?: string
  readonly onWordPress?: (word: LineWord) => void
  /** The peek opened on a word, moved to another, or closed (`null`). */
  readonly onPeek?: (word: LineWord | null) => void
  /**
   * On Live: when each word starts to resolve (`performance.now()` ms; src/app/stage.ts, docs/MOTION.md "How text
   * arrives"). Every word is laid out at once in its final place; words past the end stay hidden. Absent: the line is
   * simply there (saved lines, History, the sheet).
   */
  readonly reveal?: readonly number[]
  /** How long each revealed word takes to resolve (ms). Default: a lead word's (`transcript.cadence.wordMs`). */
  readonly revealMs?: number
  /** The plain ink of the line: the owner's quieter Chinese, or a "said" chunk one step down. Default `ink`. */
  readonly base?: ColorRole
  /** The last word's punctuation hangs past its character into the margin (a chunk's closing punctuation), never past the screen. */
  readonly hangLast?: boolean
  /** Draw the characters at this type (a chunk's Chinese at its role's size) instead of the variant's. */
  readonly glyph?: TypeStyle
  /** Word highlighting off (quick view toggle): no spotlight colour, no dots. */
  readonly plain?: boolean
  /** Development (fixtures, Gallery): open the peek on the first word with this text, as if held. */
  readonly holdWord?: string
}

function wordsEqual(a: readonly LineWord[], b: readonly LineWord[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (!sameWord(a[i]!, b[i]!)) return false
  return true
}

function propsEqual(a: TranscriptLineProps, b: TranscriptLineProps): boolean {
  return (
    wordsEqual(a.words, b.words) &&
    a.reveal === b.reveal &&
    a.revealMs === b.revealMs &&
    a.mode === b.mode &&
    a.variant === b.variant &&
    a.base === b.base &&
    a.hangLast === b.hangLast &&
    a.glyph === b.glyph &&
    a.plain === b.plain &&
    a.highlightId === b.highlightId &&
    a.onWordPress === b.onWordPress &&
    a.onPeek === b.onPeek &&
    a.holdWord === b.holdWord
  )
}

interface Peek {
  readonly word: LineWord
  /** Top of the band, in the line's coordinates. */
  readonly top: number
  /** The held word's edges on its row. */
  readonly left: number
  readonly right: number
  readonly lineWidth: number
  /** Character indices on the held row, by word id. */
  readonly lift: ReadonlyMap<string, readonly number[]>
  /** It replaced another word's peek. */
  readonly moved: boolean
}

const BAND = readingAid.peekBand
const NO_KEYS: ReadonlySet<string> = new Set()
/** A word starting to resolve within this long of the render counts as shown (the commit lands within two frames). */
const SHOWN_SLACK_MS = 34
const NO_LIFT: ReadonlyMap<string, readonly number[]> = new Map()

/**
 * Where the peek starts (13.2): at the word's first character; for a word past 55% of the line, pulled left so it
 * ends at the right margin. It never leaves the column.
 */
function anchorOf(peek: Peek): { left: number } | { right: number } {
  return peek.left > peek.lineWidth * 0.55 ? { right: 0 } : { left: peek.left }
}

/** After a finger lifts, how long the touch-down underline stays (the tap's sheet takes it over in this time). */
const TOUCH_UP_MS = 160

export const TranscriptLine = memo(function TranscriptLine(props: TranscriptLineProps) {
  const c = useColors()
  const { words, mode, variant = 'live', highlightId, base, hangLast = false, glyph, plain = false } = props
  const latest = useRef(props)
  latest.current = props
  const metrics = glyph === undefined ? lineMetrics(variant) : metricsFor(glyph)

  const cells = useRef(new Map<string, MotionView>())
  const container = useRef<ViewRef | null>(null)
  const overlay = useRef<MotionView | null>(null)
  const content = useRef<MotionView | null>(null)
  const owner = useMemo(() => ({}), [])
  const [peek, setPeek] = useState<Peek | null>(null)
  const peekRef = useRef(peek)
  peekRef.current = peek
  // The word a finger rests on (13.3: its 2 pt underline shows from touch-down, not from the tap's release). On lift it
  // stays a moment, so a tap hands over to the sheet's pressed word without a blink.
  const [downId, setDownId] = useState<string | undefined>(undefined)

  const close = useCallback(() => {
    if (peekRef.current === null) return
    releasePeek(owner)
    // The peek defocuses, then its band closes.
    const ms = stepOut(content.current, 'aidLeave')
    const shown = peekRef.current
    setTimeout(() => setPeek((now) => (now === shown ? null : now)), ms)
    latest.current.onPeek?.(null)
  }, [owner])

  /** The held word's row: which characters sit on it, where the word is, and where the band starts. */
  const measure = useCallback((word: LineWord, index: number, current: Peek | null, moved: boolean): Peek | null => {
    const view = cells.current.get(`${word.id}:${index}`)
    const box = container.current
    if (view == null || box == null) return null
    const y = view.getFrame().y
    const lift = new Map<string, number[]>()
    let left = Number.POSITIVE_INFINITY
    let right = Number.NEGATIVE_INFINITY
    for (const [key, cell] of cells.current) {
      const f = cell.getFrame()
      if (Math.abs(f.y - y) > 1) continue
      const at = key.lastIndexOf(':')
      const id = key.slice(0, at)
      const list = lift.get(id) ?? []
      list.push(Number(key.slice(at + 1)))
      lift.set(id, list)
      if (id === word.id) {
        left = Math.min(left, f.x)
        right = Math.max(right, f.x + f.width)
      }
    }
    for (const list of lift.values()) list.sort((a, b) => a - b)
    // A row that already carries the band sits `BAND` lower than its top; a row below an open band too.
    const liftedNow = current?.lift.get(word.id)?.includes(index) === true
    const belowBand = current !== null && !liftedNow && y > current.top
    const top = liftedNow || belowBand ? y - BAND : y
    return { word, top, left, right, lineWidth: box.getFrame().width, lift, moved }
  }, [])

  const events = useMemo<WordEvents>(
    () => ({
      press: (word) => {
        closePeek()
        latest.current.onWordPress?.(word)
      },
      hold: (word, index) => {
        const current = peekRef.current
        if (current?.word.id === word.id) return
        const next = measure(word, index, current, current !== null)
        if (next === null) return
        // Where the band will sit in the window: the soft edges give way only where it is (SoftEdges).
        const cell = cells.current.get(`${word.id}:${index}`)?.getFrameInWindow()
        claimPeek(owner, close, cell === undefined ? undefined : { top: cell.y - BAND, bottom: cell.y + cell.height })
        haptic('selection')
        latest.current.onPeek?.(word)
        if (current === null) {
          setPeek(next)
          return
        }
        // Another word: the old peek goes fully out of focus first, then the new one resolves in its place.
        // Two peeks are never on screen together.
        const ms = stepOut(content.current, 'peekOut')
        setTimeout(() => setPeek(next), ms)
      },
      register: (key, view) => {
        if (view === null) cells.current.delete(key)
        else cells.current.set(key, view)
      },
      touch: (word, down) => {
        if (latest.current.onWordPress === undefined || word.isPartial) return
        if (down) setDownId(word.id)
        else setTimeout(() => setDownId((current) => (current === word.id ? undefined : current)), TOUCH_UP_MS)
      },
    }),
    [close, measure, owner],
  )

  // Live captions while a peek is open: the held row can gain characters; keep them on the band.
  useLayoutEffect(() => {
    const current = peekRef.current
    if (current === null) return
    const word = words.find((w) => w.id === current.word.id)
    if (word === undefined) {
      close()
      return
    }
    const first = current.lift.get(word.id)?.[0] ?? 0
    const next = measure(word, first, current, false)
    if (next !== null && (next.lift.size !== current.lift.size || next.top !== current.top)) setPeek({ ...next, moved: false })
  }, [words, close, measure])

  // Development: a fixture holds a word.
  const holdWord = props.holdWord
  useLayoutEffect(() => {
    if (holdWord === undefined) return
    const word = words.find((w) => w.text === holdWord)
    if (word !== undefined) events.hold(word, 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holdWord])

  const lift = peek?.lift ?? NO_LIFT
  const reduced = isReducedMotion()
  // How text arrives (docs/MOTION.md): every character is laid out at once in its final place, hidden, and each word's
  // boxes resolve together at the word's time.
  const reveal = variant === 'live' ? props.reveal : undefined
  const flowing = reveal !== undefined
  const boxEnds = useMemo(() => {
    let end = 0
    return words.map((word) => (end += charCells(word).length))
  }, [words])
  const front = useWordReveal(reveal, boxEnds, props.revealMs)
  // The line's end stays together on a wrap (layout.ts, "Keeping the line's end together"), decided before anything of
  // the pair shows: a flowing line's character is on screen from its word's time; any other line's once it was drawn.
  const drawn = useRef<ReadonlySet<string>>(NO_KEYS)
  const now = performance.now()
  const shown = (cell: PairCell): boolean => {
    if (reveal === undefined) return drawn.current.has(cell.key)
    const at = reveal[cell.wordIndex]
    return at !== undefined && at <= now + SHOWN_SLACK_MS
  }
  const joins = lineJoins(words, metrics.glyph.size, shown, hangLast)
  useLayoutEffect(() => {
    const keys = new Set<string>()
    for (const word of words) charCells(word).forEach((cell, i) => keys.add(`${word.id}:${i}:${cell.glyph}`))
    drawn.current = keys
  })
  return (
    // Sized by the transcript's own scale (`lineMetrics`/`metricsFor`), here and wherever the line is drawn (a sheet's
    // sentence too): the kit's Text adds no second scale inside it.
    <TranscriptScope value>
    <View ref={container}>
      {/* A hanging line keeps the room its closing mark needs past the margin (layout.ts, "Hanging punctuation"). */}
      <MotionRevealHost ref={front as never} layout={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', ...(hangLast ? { paddingRight: hangRoom(metrics.glyph.size) } : {}) }}>
      {words.map((word, i) => (
        <Word
          key={word.id}
          {...(base === undefined ? {} : { base })}
          hang={hangLast && i === words.length - 1}
          plain={plain}
          word={word}
          variant={variant}
          metrics={metrics}
          events={events}
          highlighted={word.id === highlightId || word.id === peek?.word.id || word.id === downId}
          lift={lift.get(word.id)}
          band={BAND}
          steady={flowing}
          joins={joins.get(i)}
        />
      ))}
      </MotionRevealHost>
      {peek !== null ? (
        <MotionViewHost
          ref={overlay}
          isUserInteractionEnabled={false}
          layout={{ position: 'absolute', top: peek.top, height: BAND, maxWidth: peek.lineWidth, justifyContent: 'flex-end', paddingTop: peekToken.above, paddingBottom: peekToken.below, ...anchorOf(peek) }}
        >
          <MotionViewHost key={peek.word.id} ref={content} entrance={entranceOf('aid', 0, 0, reduced)}>
            <PeekContent
              content={aidContent(peek.word.aid, mode)}
              ink={peek.word.state === 'new' || peek.word.state === 'heard' ? c.accent : c.ink}
              meaningInk={c.inkSecondary}
              drawIn
              {...(peek.word.meaning === undefined ? {} : { meaning: peek.word.meaning })}
            />
          </MotionViewHost>
        </MotionViewHost>
      ) : null}
    </View>
    </TranscriptScope>
  )
}, propsEqual)
