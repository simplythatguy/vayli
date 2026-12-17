// One Chinese word in a transcript line (13.7, calm transcript). The word is drawn as one box per character,
// so a line breaks between any two characters and runs to the margin; the word's punctuation rides in its
// last character's box, so a line never starts with it. There is no reading aid in the line and no gap
// between words: a box is its glyph and never changes size.
//
// The hot path: live captions re-render the last words of the last line several times a second on the main
// thread. Rules this component keeps:
// - memoised on the word's own fields, so an earlier word never re-renders when later words arrive; each
//   character box is memoised too, so revising a word's tail touches only the changed characters;
// - gesture recognizers are created once per box, at mount (a tap opens the sheet; a 0.35 s hold opens the
//   peek). NitroUI 0.4.0 tap and long-press recognizers report no touch location, so each box carries its own
//   and the character under the finger is known without a hit test;
// - motion (docs/MOTION.md) runs natively on each box's own MotionView and never moves it: a character
//   arriving in a live turn resolves from a soft blur, a revised one refocuses, partial grey settles to its
//   final ink, and the spotlight colour or the dots cross-fade in place.

import { memo, useMemo, useRef } from 'react'
import { GestureRecognizerState, LongPressGestureRecognizer, TapGestureRecognizer, View } from 'nitro-ui-renderer'
import { Text } from '../Text'
import { dottedUnderline, type TypeStyle } from '../../theme/tokens'
import { useColors, type ColorRole, type Colors } from '../../theme/scheme'
import { a11yProps } from '../a11y'
import { crossfade, stepIn } from '../motion/animate'
import { useChange } from '../motion/hooks'
import { MotionViewHost, type MotionView } from '../motion/native'
import { entranceOf } from '../motion/timing'
import { isReducedMotion } from '../settings'
import { charCells, DOT_INSET, dotOffsets, glyphWidth, marksHang, wordAppearance, type CellJoin, type CharCell, type LineMetrics, type Underline } from './layout'
import type { AidSyllable, LineVariant, LineWord } from './types'

/** How long a finger rests on a word before its peek opens (13.7). */
export const HOLD_SECONDS = 0.35

/** Stable callbacks the line hands to its words. Each receives the latest word object. */
export interface WordEvents {
  press(word: LineWord): void
  /** The character at `index` of `word` was held for `HOLD_SECONDS`. */
  hold(word: LineWord, index: number): void
  /** Each character box's native view, by `${word.id}:${index}` (null when it unmounts). */
  register(key: string, view: MotionView | null): void
  /**
   * A finger rests on the word (`down`, after 80 ms) or leaves it (13.3: the pressed underline shows from touch-down).
   * Watched natively without taking the touch, so taps, holds and scrolling are unchanged.
   */
  touch?(word: LineWord, down: boolean): void
}

export interface WordProps {
  readonly word: LineWord
  readonly variant: LineVariant
  readonly metrics: LineMetrics
  readonly events: WordEvents
  /** The sheet's sentence target, or the held word in the transcript: a 2 pt solid underline. */
  readonly highlighted: boolean
  /** Character indices that sit on the held row: each takes the peek band's height above it. */
  readonly lift?: readonly number[]
  readonly band?: number
  /** The word is arriving in a live turn: its characters resolve into focus as they mount. Read at mount. */
  readonly arrive?: boolean
  /** The line's plain ink (owner, said), by role. */
  readonly base?: ColorRole
  /** Its punctuation hangs past the last character into the margin (it closes a chunk), when it fits there (`marksHang`). */
  readonly hang?: boolean
  /** Word highlighting off (quick view toggle): no spotlight colour, no dots. */
  readonly plain?: boolean
  /**
   * The line flows in behind a front (docs/MOTION.md, "How text arrives"): an unstable word is hidden until it is
   * stable, so it is drawn in its final ink from the start and never cross-fades once shown.
   */
  readonly steady?: boolean
  /** Boxes kept together with a neighbour on a wrap (layout.ts, "Keeping the line's end together"). */
  readonly joins?: readonly CellJoin[]
}

const STATE_NAMES = { new: 'new word', heard: 'heard before', practising: 'practising', known: 'known' } as const
const SOLID_UNDERLINE = 2
/** The spotlight's greyscale cue: marigold alone is 1.27:1 against the secondary ink in greyscale (10.17). */
const ACCENT_UNDERLINE = 1.5

function sameAid(a: readonly AidSyllable[] | undefined, b: readonly AidSyllable[] | undefined): boolean {
  if (a === b) return true
  if (a === undefined || b === undefined || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!
    const y = b[i]!
    if (x.respelling !== y.respelling || x.pinyin !== y.pinyin || x.tone !== y.tone) return false
  }
  return true
}

export function sameWord(a: LineWord, b: LineWord): boolean {
  return (
    a === b ||
    (a.id === b.id &&
      a.text === b.text &&
      a.state === b.state &&
      a.isPartial === b.isPartial &&
      a.trailing === b.trailing &&
      a.spotlight === b.spotlight &&
      a.dots === b.dots &&
      a.meaning === b.meaning &&
      sameAid(a.aid, b.aid))
  )
}

function sameJoins(a: readonly CellJoin[] | undefined, b: readonly CellJoin[] | undefined): boolean {
  if (a === b) return true
  if (a === undefined || b === undefined || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i]!.index !== b[i]!.index || a[i]!.right !== b[i]!.right || a[i]!.left !== b[i]!.left) return false
  return true
}

function sameLift(a: readonly number[] | undefined, b: readonly number[] | undefined): boolean {
  if (a === b) return true
  if (a === undefined || b === undefined || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** Dots under one character: 2 pt at a 5 pt pitch, inset at the word's two ends. Never re-render. */
const Dots = memo(function Dots({ width, left, drawIn, color }: { readonly width: number; readonly left: number; readonly drawIn: boolean; readonly color: number }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const entrance = useMemo(() => (drawIn ? entranceOf('underline', 0, 0, isReducedMotion()) : undefined), [])
  return (
    <MotionViewHost
      entrance={entrance}
      layout={{ position: 'absolute', left, bottom: 0, width, height: dottedUnderline.dot }}
      isUserInteractionEnabled={false}
    >
      {dotOffsets(width).map((x, i) => (
        <View
          key={i}
          layout={{ position: 'absolute', left: x, top: 0, width: dottedUnderline.dot, height: dottedUnderline.dot }}
          style={{ background: color, cornerRadius: dottedUnderline.dot / 2 }}
        />
      ))}
    </MotionViewHost>
  )
})

interface CharBoxProps {
  readonly cell: CharCell
  readonly index: number
  readonly wordId: string
  readonly glyph: TypeStyle
  /** By role, so a change of appearance (same roles, new numbers) is not mistaken for a mark arriving. */
  readonly ink: ColorRole
  /** The punctuation keeps its own ink: it is never spotlit or dotted. */
  readonly punctInk: ColorRole
  /** The appearance's colours, from the word (one subscription per word, not per character box). */
  readonly colors: Colors
  readonly underline: Underline
  readonly lifted: number
  /** The punctuation is drawn outside the box, so it never wraps alone or pulls its character down. */
  readonly hang: boolean
  readonly holdable: boolean
  readonly events: WordEvents
  readonly latest: { readonly current: LineWord }
  readonly arrival: ReturnType<typeof entranceOf> | undefined
  readonly label: string | undefined
  /** With `label`: the word's character boxes, this one first; its focus box covers them all. */
  readonly span: number
  /** The line reveals word by word (MotionReveal owns this box's visibility): no refocus of its own. */
  readonly steady: boolean
  /** Kept together with the next box on a wrap: its width reserved as a right margin (layout.ts). */
  readonly joinRight: number
  /** Kept together with the box before: its own glyph width taken back as a negative left margin. */
  readonly joinLeft: number
}

const CharBox = memo(function CharBox(props: CharBoxProps) {
  const { cell, glyph, ink, underline, lifted, colors: c } = props
  const ref = useRef<MotionView | null>(null)
  const mounted = useRef(false)
  const propsRef = useRef(props)
  propsRef.current = props

  // Motion on change, never on the first render, on this box only. A box never shows two glyphs at once:
  // a rewritten character refocuses in place (the old one is gone in the same frame), and the colour
  // cross-fade runs only when the glyph itself did not change.
  const textBefore = useRef(cell.text)
  const rewritten = textBefore.current !== cell.text
  textBefore.current = cell.text
  useChange(cell.text, () => {
    // The recogniser rewrote it: refocus in place. In a line that reveals word by word, a box is hidden until its
    // word's time, and only settled words get one, so it changes unseen.
    if (!props.steady) stepIn(ref.current, 'revise')
  })
  const wasPartial = useRef(ink === 'inkTertiary')
  useChange(`${ink}|${underline}`, () => {
    // Partial grey settling to its final ink, or a mark arriving (the spotlight, the dots, a held underline).
    if (!rewritten) crossfade(ref.current, wasPartial.current ? 'final' : 'mark')
    wasPartial.current = ink === 'inkTertiary'
  })

  // Recognizers: created once, at mount. Callbacks read the latest word and index.
  const recognizers = useMemo(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => propsRef.current.events.press(propsRef.current.latest.current)
    if (!props.holdable) return [tap]
    const hold = new LongPressGestureRecognizer()
    hold.minimumPressDuration = HOLD_SECONDS
    hold.onLongPress = (recognizer) => {
      if (recognizer.state !== GestureRecognizerState.Began) return
      const p = propsRef.current
      p.events.hold(p.latest.current, p.index)
    }
    return [tap, hold]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const register = useMemo(() => {
    const key = `${props.wordId}:${props.index}`
    return (view: MotionView | null) => {
      ref.current = view
      propsRef.current.events.register(key, view)
      if (view !== null && propsRef.current.events.touch !== undefined && typeof view.setTouchObserver === 'function') {
        view.setTouchObserver((down) => {
          const p = propsRef.current
          p.events.touch?.(p.latest.current, down)
        })
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.wordId, props.index])

  const width = glyphWidth(cell.glyph, glyph.size)
  const dotLeft = cell.first ? DOT_INSET : 0
  const dotWidth = width - dotLeft - (cell.last ? DOT_INSET : 0)
  const punct = cell.text.slice(cell.glyph.length)
  // The dots draw in only when a word becomes practising while on screen, not when a line mounts.
  const drawDots = mounted.current
  mounted.current = true
  return (
    <MotionViewHost
      ref={register}
      entrance={props.arrival}
      gestureRecognizers={recognizers}
      layout={{
        flexDirection: 'row',
        height: glyph.lineHeight,
        ...(lifted > 0 ? { marginTop: lifted } : {}),
        ...(props.joinRight > 0 ? { marginRight: props.joinRight } : {}),
        ...(props.joinLeft > 0 ? { marginLeft: -props.joinLeft } : {}),
      }}
      {...a11yProps(props.label === undefined ? { hidden: true } : { label: props.label, role: 'button', ...(props.span > 1 ? { span: props.span } : {}) })}
    >
      <Text fontSize={glyph.size} lineHeight={glyph.lineHeight} fontWeight={glyph.weight} color={c[ink]} numberOfLines={1} iosRenderer="core-text">
        {cell.glyph}
      </Text>
      {punct.length > 0 ? (
        <Text
          fontSize={glyph.size}
          lineHeight={glyph.lineHeight}
          fontWeight={glyph.weight}
          color={c[props.punctInk]}
          numberOfLines={1}
          iosRenderer="core-text"
          // Hanging: outside the box, so it needs its own width (an absolute child of a box this wide gets none).
          {...(props.hang ? { layout: { position: 'absolute', left: width, top: 0, width: glyphWidth(punct, glyph.size) } } : {})}
        >
          {punct}
        </Text>
      ) : null}
      {underline === 'dotted' && dotWidth > 0 ? <Dots width={dotWidth} left={dotLeft} drawIn={drawDots} color={c[dottedUnderline.color]} /> : null}
      {underline === 'solid' || underline === 'accent' ? (
        <View
          layout={{ position: 'absolute', left: 0, width, bottom: 0, height: underline === 'accent' ? ACCENT_UNDERLINE : SOLID_UNDERLINE }}
          style={{ background: underline === 'accent' ? c.accent : c.ink }}
          isUserInteractionEnabled={false}
        />
      ) : null}
    </MotionViewHost>
  )
})

/** The spotlight on a regular line is marigold and semibold (10.17): weight carries it in greyscale. Shared objects. */
const SEMIBOLD = new Map<TypeStyle, TypeStyle>()
function semibold(type: TypeStyle): TypeStyle {
  if (type.weight === 'semibold' || type.weight === 'bold') return type
  let out = SEMIBOLD.get(type)
  if (out === undefined) {
    out = { ...type, weight: 'semibold' }
    SEMIBOLD.set(type, out)
  }
  return out
}

export const Word = memo(
  function Word({ word, variant, metrics, events, highlighted, lift, band = 0, arrive = false, base, hang = false, plain = false, steady = false, joins }: WordProps) {
    const c = useColors()
    const latest = useRef(word)
    latest.current = word
    // Fixed at mount: characters arriving in a live turn resolve from a soft blur. One shared object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const arrival = useMemo(() => (arrive && variant === 'live' ? entranceOf('caption', 0, 0, isReducedMotion()) : undefined), [])
    const cells = useMemo(() => charCells(word), [word.text, word.trailing])
    const look = wordAppearance({ word: steady && word.isPartial ? { isPartial: false, spotlight: word.spotlight, dots: word.dots } : word, variant, highlighted, plain, ...(base === undefined ? {} : { base }) })
    const punctInk: ColorRole = word.isPartial && !steady ? 'inkTertiary' : variant === 'live' ? (base ?? 'ink') : look.ink
    // Spoken once, on the first character's box: the word, its pinyin and its state.
    const pinyin = word.aid !== undefined ? `, ${word.aid.map((s) => s.pinyin).join(' ')}` : ''
    const state = word.state !== null && variant === 'live' ? `, ${STATE_NAMES[word.state]}` : ''
    const label = word.isPartial ? undefined : `${word.text}${pinyin}${state}${word.spotlight === true ? ', worth learning' : ''}`
    return (
      <>
        {cells.map((cell, i) => (
          <CharBox
            key={i}
            cell={cell}
            index={i}
            wordId={word.id}
            glyph={look.ink === 'accent' ? semibold(metrics.glyph) : metrics.glyph}
            ink={look.ink}
            punctInk={punctInk}
            colors={c}
            underline={look.underline}
            lifted={lift !== undefined && lift.includes(i) ? band : 0}
            hang={hang && cell.last && marksHang(cell.text.slice(cell.glyph.length), metrics.glyph.size)}
            holdable={variant === 'live'}
            events={events}
            latest={latest}
            arrival={arrival}
            label={i === 0 ? label : undefined}
            span={i === 0 ? cells.length : 1}
            steady={steady}
            joinRight={joins?.find((j) => j.index === i)?.right ?? 0}
            joinLeft={joins?.find((j) => j.index === i)?.left ?? 0}
          />
        ))}
      </>
    )
  },
  (a, b) =>
    sameWord(a.word, b.word) &&
    a.variant === b.variant &&
    a.metrics === b.metrics &&
    a.events === b.events &&
    a.highlighted === b.highlighted &&
    a.band === b.band &&
    a.base === b.base &&
    a.hang === b.hang &&
    a.plain === b.plain &&
    a.steady === b.steady &&
    sameLift(a.lift, b.lift) &&
    sameJoins(a.joins, b.joins),
)
