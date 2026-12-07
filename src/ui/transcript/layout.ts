// Pure layout and style math for the transcript. No native imports, so `bun test` runs it.
// docs/DESIGN-SYSTEM.md sections 2, 5, 6, 7, 13.7.

import { dottedUnderline, transcript, zh, type ColorRole, type ReadingAid, type TypeStyle } from '../../theme/tokens'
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
