// Pure layout and style math for the transcript. No native imports, so `bun test` runs it.
// docs/DESIGN-SYSTEM.md sections 2, 5, 6, 7, 13.7.

import { dottedUnderline, space, transcript, zh, type ColorRole, type ReadingAid, type TypeStyle } from '../../theme/tokens'
import type { AidSyllable, LineVariant, LineWord } from './types'

// ---------------------------------------------------------------------------------------------
// Pitch lines (tone shown as a drawn stroke above each respelled syllable, section 6).
// tokens.ts does not carry their geometry yet; it lives here (reported to the coordinator).

export const pitchLine = {
  ruby: { width: 10, height: 5, stroke: 1.5, gap: 2 },
  large: { width: 16, height: 8, stroke: 2, gap: 3 },
} as const
export type PitchSize = keyof typeof pitchLine

/** Height a pitch line takes above the ruby (5 high + 2 above the letters); part of `readingAid.peekBand`. */
export const PITCH_ROOM = pitchLine.ruby.height + pitchLine.ruby.gap

/** One straight stroke of a pitch line, as an absolutely positioned, rotated, rounded View. */
export interface PitchSegment {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
  /** Clockwise degrees (NitroUI `style.rotate`). */
  readonly rotate: number
}

type Point = readonly [number, number]

/** Polyline of each tone in a unit box (x right, y down; 0 = top). Neutral and unknown tones draw nothing. */
const TONE_PATHS: Readonly<Record<number, readonly Point[]>> = {
  1: [
    [0, 0],
    [1, 0],
  ],
  2: [
    [0, 1],
    [1, 0],
  ],
  3: [
    [0, 0.4],
    [0.5, 1],
    [1, 0],
  ],
  4: [
    [0, 0],
    [1, 1],
  ],
}

/** The rotated strokes that draw `tone` in a box of `width × height` with round caps of `stroke`. */
export function pitchSegments(tone: number, width: number, height: number, stroke: number): PitchSegment[] {
  const path = TONE_PATHS[tone]
  if (path === undefined) return []
  // Keep the round caps inside the box: the stroke centreline runs inset by half the stroke.
  const inset = stroke / 2
  const at = ([x, y]: Point): Point => [inset + x * (width - stroke), inset + y * (height - stroke)]
  const segments: PitchSegment[] = []
  for (let i = 0; i + 1 < path.length; i++) {
    const [x0, y0] = at(path[i]!)
    const [x1, y1] = at(path[i + 1]!)
    const dx = x1 - x0
    const dy = y1 - y0
    // Extend each segment by the stroke so neighbouring segments overlap into a joined corner.
    const length = Math.hypot(dx, dy) + stroke
    const cx = (x0 + x1) / 2
    const cy = (y0 + y1) / 2
    segments.push({
      left: cx - length / 2,
      top: cy - stroke / 2,
      width: length,
      height: stroke,
      rotate: (Math.atan2(dy, dx) * 180) / Math.PI,
    })
  }
  return segments
}

// ---------------------------------------------------------------------------------------------
// Line metrics (calm transcript: no aid band, no gap between words, one box per character)

export interface LineMetrics {
  readonly glyph: TypeStyle
}

const METRICS = {
  live: { glyph: zh.transcript },
  suggestion: { glyph: zh.suggestion },
  sentence: { glyph: zh.row },
} as const satisfies Record<LineVariant, LineMetrics>

// The system text size (docs/platform.md 8) scales the transcript's type: Chinese, English and gloss. Kept within
// the standard sizes: past 1.35 a two-line chunk no longer fits the 20-character cap on an iPhone 14.
export const TRANSCRIPT_SCALE = { min: 0.82, max: 1.35 } as const
let textScale = 1
const scaled = new Map<TypeStyle, TypeStyle>()
const scaledMetrics = new Map<LineVariant, LineMetrics>()

/** Set the transcript's text scale (system text size). Returns whether it changed; the caller re-renders. */
export function setTranscriptTextScale(scale: number): boolean {
  const next = Math.min(TRANSCRIPT_SCALE.max, Math.max(TRANSCRIPT_SCALE.min, scale))
  if (next === textScale) return false
  textScale = next
  scaled.clear()
  scaledMetrics.clear()
  return true
}

/** A transcript type style at the current text scale. The token itself at scale 1; shared objects otherwise. */
export function scaledType(type: TypeStyle): TypeStyle {
  if (textScale === 1) return type
  let out = scaled.get(type)
  if (out === undefined) {
    out = { ...type, size: Math.round(type.size * textScale), lineHeight: Math.round(type.lineHeight * textScale) }
    scaled.set(type, out)
  }
  return out
}

const typeMetrics = new Map<TypeStyle, LineMetrics>()

/** Metrics for a line drawn at `type` (a chunk's Chinese at its role's size, `chunkLine`), at the text scale. Shared. */
export function metricsFor(type: TypeStyle): LineMetrics {
  const glyph = scaledType(type)
  let out = typeMetrics.get(glyph)
  if (out === undefined) {
    out = { glyph }
    typeMetrics.set(glyph, out)
  }
  return out
}

/** Glyph style by where the line is drawn (one transcript size: owner, 2026-12-07), at the text scale. Shared objects. */
export function lineMetrics(variant: LineVariant = 'live'): LineMetrics {
  if (textScale === 1) return METRICS[variant]
  let out = scaledMetrics.get(variant)
  if (out === undefined) {
    out = { glyph: scaledType(METRICS[variant].glyph) }
    scaledMetrics.set(variant, out)
  }
  return out
}

/**
 * One step down the transcript's ink ladder per `steps` (calm transcript 10.8: "said" text). Roles, not numbers: the
 * ladder is the same in both appearances, and in light two roles of different ladders can share a number.
 */
export function stepInk(ink: ColorRole, steps: number): ColorRole {
  if (steps <= 0) return ink
  const ladder: readonly ColorRole[] = transcript.said.ladder
  const at = ladder.indexOf(ink)
  if (at < 0) return ink
  return ladder[Math.min(ladder.length - 1, at + steps)]!
}

/** Whether a spelling mode shows the sound-it-out respelling (and with it the pitch lines). */
export function showsRespelling(mode: ReadingAid): boolean {
  return mode !== 'pinyin'
}

// ---------------------------------------------------------------------------------------------
// Reading aid content (the held word's peek, the gloss, the suggestion's sound line)

export interface AidContent {
  /** Respelled syllables with their tones, joined by `readingAid.joiner` when drawn. Null if hidden by mode. */
  readonly syllables: readonly { readonly text: string; readonly tone: number }[] | null
  /** Pinyin of the whole word (syllables joined without a separator). Null if hidden by mode. */
  readonly pinyin: string | null
}

const NO_AID: AidContent = { syllables: null, pinyin: null }

/**
 * What a reading aid shows in `mode`. Respellings are displayed exactly as given. `none` is retired and reads
 * as Sound it out (the app decides when an aid shows; the setting only chooses the spelling).
 */
export function aidContent(aid: readonly AidSyllable[] | undefined, mode: ReadingAid): AidContent {
  if (aid === undefined || aid.length === 0) return NO_AID
  const syllables = showsRespelling(mode)
    ? aid.filter((s) => s.respelling.length > 0).map((s) => ({ text: s.respelling, tone: s.tone }))
    : null
  const pinyin = mode === 'pinyin' || mode === 'both' ? aid.map((s) => s.pinyin).join('') : null
  return {
    syllables: syllables !== null && syllables.length > 0 ? syllables : null,
    pinyin: pinyin !== null && pinyin.length > 0 ? pinyin : null,
  }
}

// ---------------------------------------------------------------------------------------------
// Word appearance (section 5): spotlight, dots, plain or partial. Word state never colours the running text.

/** `accent`: the spotlight's 1.5 pt marigold underline, its cue in greyscale (calm transcript 10.17, checked on the simulator). */
export type Underline = 'none' | 'dotted' | 'solid' | 'accent'

/** By role: the word resolves it with the colours it renders with, so nothing here depends on the appearance. */
export interface WordAppearance {
  readonly ink: ColorRole
  readonly underline: Underline
}

export interface AppearanceInput {
  readonly word: Pick<LineWord, 'isPartial' | 'spotlight' | 'dots'>
  readonly variant: LineVariant
  /** The word sheet's sentence highlights its target word; the transcript underlines a held word. */
  readonly highlighted?: boolean
  /** The plain ink of this line (the owner's Chinese is quieter; "said" chunks step down). Default `ink`. */
  readonly base?: ColorRole
  /** Word highlighting switched off (a quick view toggle): no spotlight colour, no dots. */
  readonly plain?: boolean
}

const PARTIAL: WordAppearance = { ink: 'inkTertiary', underline: 'none' }
const PLAIN: WordAppearance = { ink: 'ink', underline: 'none' }
const SPOTLIGHT: WordAppearance = { ink: 'accent', underline: 'accent' }
const DOTTED: WordAppearance = { ink: 'ink', underline: 'dotted' }
const HELD: WordAppearance = { ink: 'ink', underline: 'solid' }
const SENTENCE: WordAppearance = { ink: 'inkSecondary', underline: 'none' }
const SUGGESTION: WordAppearance = { ink: 'inkSecondary', underline: 'none' }

/** Shared objects, so a word's appearance compares by identity. */
export function wordAppearance({ word: marked, variant, highlighted = false, base = 'ink', plain = false }: AppearanceInput): WordAppearance {
  const word = plain ? { isPartial: marked.isPartial } : marked
  if (variant === 'sentence') return highlighted ? HELD : SENTENCE
  if (variant === 'suggestion') return SUGGESTION
  // Live: marks arrive when the text is final; while partial the word is grey. The spotlight keeps its accent in
  // said text; everything else takes the line's ink.
  if (word.isPartial) return PARTIAL
  if (word.spotlight === true) return highlighted ? { ...SPOTLIGHT, underline: 'solid' } : SPOTLIGHT
  if (highlighted) return base === 'ink' ? HELD : { ink: base, underline: 'solid' }
  if (base !== 'ink') return { ink: base, underline: word.dots === true ? 'dotted' : 'none' }
  return word.dots === true ? DOTTED : PLAIN
}

// ---------------------------------------------------------------------------------------------
// Characters (13.7): each character is its own box, grouped by word; trailing punctuation rides in the
// last character's box so a line never starts with it.

export interface CharCell {
  /** What the box draws: one character, plus the word's punctuation in the last box. */
  readonly text: string
  /** The character alone (the part dots and underlines sit under). */
  readonly glyph: string
  readonly first: boolean
  readonly last: boolean
}

export function charCells(word: Pick<LineWord, 'text' | 'trailing'>): CharCell[] {
  // Chinese breaks between any two characters, so each Han character is its own box; a run of anything else (an
  // English word or name inside the Chinese, "Costco", digits) is one box, so it never breaks inside itself.
  const glyphs: string[] = []
  for (const ch of word.text) {
    const latin = !isFullWidth(ch.codePointAt(0)!)
    const prev = glyphs.length > 0 ? glyphs[glyphs.length - 1]! : undefined
    if (latin && prev !== undefined && !isFullWidth([...prev].at(-1)!.codePointAt(0)!)) glyphs[glyphs.length - 1] = prev + ch
    else glyphs.push(ch)
  }
  const trailing = word.trailing ?? ''
  if (glyphs.length === 0) return trailing === '' ? [] : [{ text: trailing, glyph: '', first: true, last: true }]
  return glyphs.map((glyph, i) => {
    const last = i === glyphs.length - 1
    return { text: last ? glyph + trailing : glyph, glyph, first: i === 0, last }
  })
}

/** Dots stop this far in from a word's ends, so two neighbouring dotted words stay apart with no gap between them. */
export const DOT_INSET = 2

// ---------------------------------------------------------------------------------------------
// Dotted underline (section 5)

/** Han characters, CJK punctuation and full-width forms are one em wide in PingFang SC. */
function isFullWidth(code: number): boolean {
  return (
    (code >= 0x3000 && code <= 0x303f) || // CJK punctuation
    (code >= 0x3400 && code <= 0x4dbf) || // Extension A
    (code >= 0x4e00 && code <= 0x9fff) || // Unified ideographs
    (code >= 0xf900 && code <= 0xfaff) || // Compatibility ideographs
    (code >= 0xff00 && code <= 0xffef) || // Full-width forms
    code >= 0x20000 // Extensions B+
  )
}

/** Width of glyphs: exact for Han text (1 em per character), an estimate for anything else. */
export function glyphWidth(text: string, fontSize: number): number {
  let width = 0
  for (const ch of text) {
    width += isFullWidth(ch.codePointAt(0)!) ? fontSize : fontSize * 0.6
  }
  return width
}

// ---------------------------------------------------------------------------------------------
// Hanging punctuation (13.7): a chunk's closing mark hangs past its last character into the page margin, so the
// characters keep the full measure. It must never pass the screen's edge, and nothing shown may move for it, so:
// - Every hanging line keeps the same room at its end, decided by the text size alone (`hangRoom`): what a closing
//   mark's ink needs beyond the 20 pt margin. A mark arriving never changes where a row breaks.
// - A trailing run wider than that (an ellipsis, a mark and a closing quote) does not hang: it rides in its
//   character's box, as it does inside a line, and wraps with it. Live reveals a word only once it is settled, with
//   its marks, so a word's box has its final width before it shows.

/**
 * How far one closing mark's ink reaches past the end of its character, in em. PingFang SC sets ？ ！ 。 ， 、 ； ：
 * and the closing quotes at the start of their em; the widest, ？, ends at 0.485 em (Core Text bounding boxes,
 * semibold and regular). The ellipsis fills its em (0.92).
 */
const MARK_REACH_EM = 0.5
const ELLIPSIS_REACH_EM = 0.95

function isEllipsis(ch: string): boolean {
  return ch === '\u2026' || ch === '\u22ef'
}

/** Room a hanging line keeps at its end at this size, so a closing mark's ink stays within the margin. */
export function hangRoom(fontSize: number, margin: number = space.margin): number {
  return Math.max(0, Math.ceil(fontSize * MARK_REACH_EM) - margin)
}

/** The advance of marks set in a box (an ellipsis is one em in PingFang SC). */
function marksWidth(marks: readonly string[], fontSize: number): number {
  let width = 0
  for (const ch of marks) width += isEllipsis(ch) || isFullWidth(ch.codePointAt(0)!) ? fontSize : glyphWidth(ch, fontSize)
  return width
}

/** How far `marks` reach past their character's end: every mark's advance but the last, then the last one's ink. */
export function markReach(marks: string, fontSize: number): number {
  const chars = [...marks]
  const last = chars.pop()
  if (last === undefined) return 0
  return marksWidth(chars, fontSize) + (isEllipsis(last) ? ELLIPSIS_REACH_EM : MARK_REACH_EM) * fontSize
}

/** Whether a line's closing `marks` hang (true) or ride in their character's box (false). */
export function marksHang(marks: string, fontSize: number, margin: number = space.margin): boolean {
  return marks.length > 0 && markReach(marks, fontSize) <= margin + hangRoom(fontSize, margin)
}

/** Left edges of 2 pt dots at a 5 pt pitch, centred under `width`. */
export function dotOffsets(width: number, dot: number = dottedUnderline.dot, pitch: number = dottedUnderline.pitch): number[] {
  if (width < dot) return []
  const count = Math.floor((width - dot) / pitch) + 1
  const span = (count - 1) * pitch + dot
  const start = (width - span) / 2
  const offsets = new Array<number>(count)
  for (let i = 0; i < count; i++) offsets[i] = start + i * pitch
  return offsets
}

// ---------------------------------------------------------------------------------------------
// Keeping the line's end together (round 6): a wrapped Chinese line never ends with one character alone on its last
// row ("门，"). The last two Han characters and the closing mark are kept together on a wrap, by flexbox itself: the
// first reserves the second's width as a right margin, and the second takes it back as a negative left margin, so the
// pair fits on a row together or moves to the next one together. Nothing else in the row changes, and the boxes stay
// the same views in the same order (the word reveal counts them).
//
// Nothing shown ever moves: keeping a pair can only move its first character down a row, so a pair is kept only if
// that character is not on screen yet when the closing mark arrives, and the decision is made once per pair and kept
// for the life of the app (a row re-created later lays out the same way; a kept pair stays kept when the line grows).

/** Reserved and taken-back widths of one character box. */
export interface CellJoin {
  readonly index: number
  /** Right margin: the next box's glyph width, reserved. */
  readonly right: number
  /** Left margin: minus this box's glyph width, taken back. */
  readonly left: number
}

/** One character box of a line, as the keep rule sees it. */
export interface PairCell {
  readonly wordIndex: number
  readonly cellIndex: number
  /** Stable while the character is the same: `${word id}:${cell index}:${glyph}`. */
  readonly key: string
}

export interface EndPair {
  readonly first: PairCell
  readonly second: PairCell
  readonly key: string
}

/** Closing marks: CJK and full-width punctuation, curly quotes, the ellipsis. */
const CLOSING = /^[\u3000-\u303f\uff00-\uffef\u2018-\u201f\u2026]+$/u

function isHan(glyph: string): boolean {
  const chars = [...glyph]
  if (chars.length !== 1) return false
  const code = chars[0]!.codePointAt(0)!
  return (code >= 0x3400 && code <= 0x4dbf) || (code >= 0x4e00 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff) || code >= 0x20000
}

function cellsOf(words: readonly Pick<LineWord, 'id' | 'text' | 'trailing' | 'isPartial'>[]): (PairCell & { readonly cell: CharCell; readonly partial: boolean })[] {
  const out: (PairCell & { cell: CharCell; partial: boolean })[] = []
  words.forEach((word, wordIndex) => {
    charCells(word).forEach((cell, cellIndex) => {
      out.push({ wordIndex, cellIndex, key: `${word.id}:${cellIndex}:${cell.glyph}`, cell, partial: word.isPartial })
    })
  })
  return out
}

/**
 * The pair the rule keeps together: the line's last two characters, both Han and final, when the last carries a
 * closing mark (the end of a clause or sentence is known). Undefined while the line can still grow inside its clause.
 */
export function endPair(words: readonly Pick<LineWord, 'id' | 'text' | 'trailing' | 'isPartial'>[]): EndPair | undefined {
  const cells = cellsOf(words)
  if (cells.length < 2) return undefined
  const second = cells[cells.length - 1]!
  const first = cells[cells.length - 2]!
  const mark = second.cell.text.slice(second.cell.glyph.length)
  if (mark.length === 0 || !CLOSING.test(mark)) return undefined
  if (first.partial || second.partial || !isHan(first.cell.glyph) || !isHan(second.cell.glyph)) return undefined
  return { first, second, key: `${first.key}|${second.key}` }
}

/** Every pair decision so far, by pair key: kept or not. Shared by every line, so a re-created row decides the same. */
const decisions = new Map<string, boolean>()
const MAX_DECISIONS = 4000

/** Development and tests: forget every decision. */
export function resetKeepDecisions(): void {
  decisions.clear()
}

/**
 * The joins of a line, by word index. `shown(cell)` says whether a character is on screen now (a decision is made the
 * first time its pair is the line's end, and is final). Pairs kept earlier keep their join wherever they now sit.
 */
export function lineJoins(
  words: readonly Pick<LineWord, 'id' | 'text' | 'trailing' | 'isPartial'>[],
  fontSize: number,
  shown: (cell: PairCell) => boolean,
  hangLast = false,
): ReadonlyMap<number, readonly CellJoin[]> {
  const end = endPair(words)
  if (end !== undefined && !decisions.has(end.key)) {
    if (decisions.size >= MAX_DECISIONS) {
      let drop = MAX_DECISIONS / 4
      for (const key of decisions.keys()) {
        decisions.delete(key)
        if (--drop <= 0) break
      }
    }
    decisions.set(end.key, !shown(end.first))
  }
  const out = new Map<number, CellJoin[]>()
  if (decisions.size === 0) return out
  const cells = cellsOf(words)
  const joins = new Map<number, { right: number; left: number }>()
  for (let i = 0; i + 1 < cells.length; i++) {
    if (decisions.get(`${cells[i]!.key}|${cells[i + 1]!.key}`) !== true) continue
    // The kept box's width: its character, and its marks when they ride in it (a hanging line's wide trailing run).
    const next = cells[i + 1]!
    const marks = next.cell.text.slice(next.cell.glyph.length)
    const riding = hangLast && i + 2 === cells.length && marks.length > 0 && !marksHang(marks, fontSize)
    const width = glyphWidth(next.cell.glyph, fontSize) + (riding ? marksWidth([...marks], fontSize) : 0)
    const a = joins.get(i) ?? { right: 0, left: 0 }
    joins.set(i, { ...a, right: width })
    const b = joins.get(i + 1) ?? { right: 0, left: 0 }
    joins.set(i + 1, { ...b, left: width })
  }
  for (const [i, join] of joins) {
    const cell = cells[i]!
    const list = out.get(cell.wordIndex) ?? []
    list.push({ index: cell.cellIndex, right: join.right, left: join.left })
    out.set(cell.wordIndex, list)
  }
  return out
}
