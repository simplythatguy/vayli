/**
 * Rules shared by the search index packer (`search-pack.ts`, build time) and
 * search (`../search.ts`, run time), so both read the data the same way.
 */

/** Sense text that marks an entry the owner is unlikely to want, with its penalty. */
export const OBSCURE: readonly (readonly [RegExp, number])[] = [
  [/\bvariant of\b/i, 14],
  [/\bold variant\b/i, 14],
  [/\(archaic\)|\barchaic\b/i, 12],
  [/\bsurname\b/i, 12],
  [/\bused in\b/i, 10],
  [/\(literary\)|\(classical\)|\(old\)|\(dialect\)|\(cantonese\)|\(tw\)|\(bound form\)/i, 8],
  [/\babbr\. for\b/i, 6],
  [/\berhua variant\b/i, 8],
]

/** Penalty for an entry whose every reading is a proper noun. */
export const PROPER_ONLY_PENALTY = 15

/** HSK 1 → 4.5 … HSK 6 → 2, not on the list → 0. */
export const hskBoost = (level: number) => (level === 0 ? 0 : 2 + (6 - level) * 0.5)

/** The English tokens of a sense, as typed queries are split. */
export const senseTokens = (text: string): string[] => text.toLowerCase().match(/[a-z0-9]+/g) ?? []

const PRIOR_MIN = -15
const PRIOR_STEP = 0.5
const PRIOR_CHAR_BASE = 40

export function encodePrior(value: number): string {
  const level = Math.round((Math.max(PRIOR_MIN, Math.min(5, value)) - PRIOR_MIN) / PRIOR_STEP)
  return String.fromCharCode(PRIOR_CHAR_BASE + level)
}

export function decodePrior(prior: string, id: number): number {
  return PRIOR_MIN + (prior.charCodeAt(id) - PRIOR_CHAR_BASE) * PRIOR_STEP
}

/** Widths of the fixed base-64 numbers in `PackedSearch`. */
export const OFFSET_WIDTH = 4
export const ENTRY_WIDTH = 3
export const SYLLABLE_WIDTH = 2
/** Syllable code = syllable id × TONES + tone (0 unmarked, 1–5). */
export const TONES = 6
