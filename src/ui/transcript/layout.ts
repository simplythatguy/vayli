// Pure layout and style math for the transcript. No native imports, so `bun test` runs it.
// docs/DESIGN-SYSTEM.md sections 2, 5, 6, 7, 13.7.

import { color, dottedUnderline, readingAid, size, zh, type ReadingAid, type TypeStyle } from '../../theme/tokens'
import type { AidSyllable, LineVariant, LineWord, WordMark } from './types'

// ---------------------------------------------------------------------------------------------
// Pitch lines (tone shown as a drawn stroke above each respelled syllable, section 6).
// tokens.ts does not carry these yet; they live here until it does (reported to the coordinator).

export const pitchLine = {
  ruby: { width: 10, height: 5, stroke: 1.5, gap: 2 },
  large: { width: 16, height: 8, stroke: 2, gap: 3 },
} as const
export type PitchSize = keyof typeof pitchLine

/** Extra band height a pitch line needs above the ruby: 5 high + 2 above the letters. */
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
// Line metrics

export interface LineMetrics {
  /** Band reserved above the glyphs for the reading aid (always reserved, even when no word shows one). */
  readonly band: number
  readonly glyph: TypeStyle
  /** band + glyph line: the height of every word box, which is also its touch height. */
  readonly box: number
  /** Horizontal padding on each side of a word box. Boxes touch, so hit areas tile the line. */
  readonly hitPad: number
}

/** Whether a mode shows the sound-it-out respelling (and with it the pitch lines). */
export function showsRespelling(mode: ReadingAid): boolean {
  return mode === 'soundItOut' || mode === 'both'
}

/** Band height by mode: tokens' ruby band plus room for the pitch line when respellings show. */
export function bandHeight(mode: ReadingAid): number {
  return readingAid.band[mode] + (showsRespelling(mode) ? PITCH_ROOM : 0)
}

export function lineMetrics(mode: ReadingAid, variant: LineVariant = 'live'): LineMetrics {
  const glyph = variant === 'suggestion' ? zh.suggestion : variant === 'sentence' ? zh.row : zh.live
  // The sheet's sentence is a compact reading line: no aid band, words keep a 6 pt spacing only.
  const band = variant === 'sentence' ? 0 : bandHeight(mode)
  const hitPad = variant === 'sentence' ? 0 : size.wordGap / 2
  return { band, glyph, box: band + glyph.lineHeight, hitPad }
}

// ---------------------------------------------------------------------------------------------
// Reading aid content

export interface AidContent {
  /** Respelled syllables with their tones, joined by `readingAid.joiner` when drawn. Null if hidden by mode. */
  readonly syllables: readonly { readonly text: string; readonly tone: number }[] | null
  /** Pinyin of the whole word (syllables joined without a separator). Null if hidden by mode. */
  readonly pinyin: string | null
}

const NO_AID: AidContent = { syllables: null, pinyin: null }

/** What the band above a word shows in `mode`. Respellings are displayed exactly as given. */
export function aidContent(aid: readonly AidSyllable[] | undefined, mode: ReadingAid): AidContent {
  if (aid === undefined || aid.length === 0 || mode === 'none') return NO_AID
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
// Word appearance (section 5)

export type Underline = 'none' | 'dotted' | 'solid'

export interface WordAppearance {
  readonly ink: number
  /** The word reserves space for its aid (its box is sized for it). */
  readonly reservesAid: boolean
  /** The aid is drawn. False while partial: space is held, letters appear when final. */
  readonly aidVisible: boolean
  /** Colour of the respelling (or of the pinyin in Pinyin mode) and its pitch lines. */
  readonly aidInk: number
  /** Colour of the pinyin when it sits under the respelling (Both mode). */
  readonly aidSecondInk: number
  readonly underline: Underline
  /** Tap opens the word sheet. */
  readonly tappable: boolean
  /** Long press marks it known. */
  readonly longPressable: boolean
}

export interface AppearanceInput {
  readonly state: WordMark | null
  readonly isPartial: boolean
  readonly hasAid: boolean
  readonly mode: ReadingAid
  readonly variant: LineVariant
  /** The word sheet's sentence highlights its target word. */
  readonly highlighted?: boolean
}

export function wordAppearance(input: AppearanceInput): WordAppearance {
  const { state, isPartial, hasAid, mode, variant } = input
  const aidPossible = hasAid && mode !== 'none'

  if (variant === 'sentence') {
    const highlighted = input.highlighted === true
    return {
      ink: highlighted ? color.ink : color.inkSecondary,
      reservesAid: false,
      aidVisible: false,
      aidInk: color.inkTertiary,
      aidSecondInk: color.inkTertiary,
      underline: highlighted ? 'solid' : 'none',
      tappable: true,
      longPressable: false,
    }
  }

  if (variant === 'suggestion') {
    // The owner is about to say it: an aid over every word, all quiet.
    return {
      ink: color.inkSecondary,
      reservesAid: aidPossible,
      aidVisible: aidPossible && !isPartial,
      aidInk: color.inkTertiary,
      aidSecondInk: color.inkTertiary,
      underline: 'none',
      tappable: true,
      longPressable: false,
    }
  }

  // Live transcript. Word state is known from the dictionary even while partial, so the box is sized
  // for the aid from the first frame; colour, aid and underline arrive when the text is final.
  const reservesAid = aidPossible && state === 'new'
  if (isPartial) {
    return {
      ink: color.inkTertiary,
      reservesAid,
      aidVisible: false,
      aidInk: color.accent,
      aidSecondInk: color.inkTertiary,
      underline: 'none',
      tappable: false,
      longPressable: false,
    }
  }
  const learnable = state !== null
  return {
    ink: state === 'new' || state === 'heard' ? color.accent : color.ink,
    reservesAid,
    aidVisible: reservesAid,
    aidInk: color.accent,
    aidSecondInk: color.inkTertiary,
    underline: state === 'practising' ? 'dotted' : 'none',
    // Every final word opens the sheet (particles too: their meaning helps); only learnable words can be marked known.
    tappable: true,
    longPressable: learnable && state !== 'known',
  }
}

// ---------------------------------------------------------------------------------------------
// Word box (sections 2 and 13.7)

export interface WordBoxPlan {
  /** Content width of the box (excluding hit padding). */
  readonly width: number
  /** Aid start, relative to the box's content start. */
  readonly aidX: number
  /** Glyph start, relative to the box's content start. Always 0: glyphs keep their natural start. */
  readonly glyphX: number
}

/**
 * The aid-wider-than-word rule. The box is as wide as the wider of glyphs and aid, and never narrower
 * than a width it was locked at. A narrower aid is centred over the glyphs; a wider one starts at
 * the glyphs' edge, so the extra width falls after the word.
 */
export function planWordBox(glyphWidth: number, aidWidth: number, lockedWidth = 0): WordBoxPlan {
  const width = Math.max(glyphWidth, aidWidth, lockedWidth)
  const aidX = aidWidth < glyphWidth ? (glyphWidth - aidWidth) / 2 : 0
  return { width, aidX, glyphX: 0 }
}

/** A width lock: the box never shrinks while the same text is shown in the same mode. */
export interface WidthLock {
  readonly key: string
  readonly width: number
}

export function lockKey(word: Pick<LineWord, 'text' | 'trailing'>, mode: ReadingAid, variant: LineVariant): string {
  return `${word.text}|${word.trailing ?? ''}|${mode}|${variant}`
}

/** Next lock after a layout pass measured `width`. A new key (revised text, new mode) starts over. */
export function nextLock(previous: WidthLock | undefined, key: string, width: number): WidthLock {
  if (previous === undefined || previous.key !== key) return { key, width }
  return width > previous.width ? { key, width } : previous
}

/** The minWidth to render with: the lock's width if it belongs to the current key. */
export function lockedMinWidth(lock: WidthLock | undefined, key: string): number | undefined {
  return lock !== undefined && lock.key === key ? lock.width : undefined
}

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

/** Width of a word's glyphs: exact for Han text (1 em per character), an estimate for anything else. */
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
