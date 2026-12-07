// Input types for the transcript components. Structural and minimal on purpose: the learning core
// (src/core) owns the real types, and an adapter from its `WordView`/`LineSnapshot` is a field copy.
// See docs/ui-kit.md, "Transcript input".

import type { ReadingAid } from '../../theme/tokens'

/** How well the owner knows a word. `null` = not learnable (particle, number, Latin, punctuation). */
export type WordMark = 'new' | 'heard' | 'practising' | 'known'

/** One syllable of a word's reading aid, as the learning core returns it. */
export interface AidSyllable {
  /** English-style respelling, e.g. "shyèh" (tone mark optional; the kit adds it from `tone`). */
  readonly respelling: string
  /** Pinyin with tone mark, e.g. "xiè". */
  readonly pinyin: string
  /** 1–4, 5 or 0 for neutral / none. */
  readonly tone: number
}

export interface LineWord {
  /** Stable for the life of the line, even while partial text is revised. */
  readonly id: string
  /** The Chinese glyphs of the word. */
  readonly text: string
  readonly state: WordMark | null
  readonly aid?: readonly AidSyllable[]
  /** True while the recogniser may still revise this word. */
  readonly isPartial: boolean
  /** Punctuation that follows the word ("，", "。"). Drawn beside it, never underlined. */
  readonly trailing?: string
}

/** One turn of the conversation: the Chinese words and the English that goes with them. */
export interface TranscriptLineData {
  readonly id: string
  /** Who spoke. `owner` turns show the owner's English first, then the Chinese translation. */
  readonly source: 'roommate' | 'owner'
  /** Shown above the turn only on a change of speaker; omit to hide. */
  readonly speaker?: string
  readonly words: readonly LineWord[]
  /** Final English text (the translation for a roommate, the owner's own words for the owner). */
  readonly english: string
  /** Still-revising tail of the English, drawn in `inkQuiet` after `english`. */
  readonly englishPartial?: string
  /** Epoch ms. */
  readonly startedAt: number
  readonly endedAt?: number
}

/** Where a line is drawn: the live transcript, a reply suggestion, or the word sheet's sentence. */
export type LineVariant = 'live' | 'suggestion' | 'sentence'

export type { ReadingAid }
