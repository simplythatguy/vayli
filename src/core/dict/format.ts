/**
 * Packed dictionary format.
 *
 * Everything is stored in a handful of plain strings so that loading costs
 * nothing beyond materialising the string constants: there is no parse step,
 * no object per word, and no index to build.
 *
 * - `words[L]` holds every headword that is exactly L UTF-16 code units long,
 *   sorted by code unit and concatenated. Word `i` of length L sits at
 *   `words[L].slice(i * L, i * L + L)`, so lookups are a binary search with a
 *   fixed stride. The entry id of that word is `base[L] + i`.
 * - `cost`, `meta` hold one ASCII character per entry id.
 * - `offsets` holds 4 base-64 characters per entry id (plus a final sentinel)
 *   pointing into `data`.
 * - `data` is pure ASCII so Hermes stores it at one byte per character.
 *   Non-ASCII characters inside glosses are escaped as `^XXXX` (hex code unit).
 *
 * Payload of one entry: readings separated by '`'. A reading is
 * `<numbered pinyin>~<sense>/<sense>/...`.
 */
export interface DictionaryData {
  readonly version: 1
  readonly words: readonly string[]
  readonly base: readonly number[]
  readonly cost: string
  readonly meta: string
  readonly offsets: string
  readonly data: string
  /** cost = costMin + (charCode - COST_CHAR_BASE) * costStep (natural-log units). */
  readonly costMin: number
  readonly costStep: number
  /** Cost of a Han character that is not in the dictionary at all. */
  readonly unknownCost: number
  /** Human-readable source and licence line. */
  readonly notice: string
  /** Search indexes built with the dictionary, so search needs no warm-up. */
  readonly search: PackedSearch
}

/**
 * Search indexes in plain ASCII strings, read in place (no decode step at
 * load). Numbers are fixed-width base 64.
 *
 * Sound: every reading of every entry as a run of syllables, grouped by first
 * syllable. `syllables` names the syllables (ids are positions; respellings are
 * derived at run time). `soundStart` holds 4 chars per syllable id (+1): where
 * its group starts in `sound`. A record in `sound` is entry id (3 chars),
 * reading index (1), syllable count n (1), then n x (syllable id x 6 + tone) (2 each).
 *
 * Meaning: English tokens of the senses, sorted, in `tokens` (each followed by
 * a newline), with `tokenStart` (4 chars per token, +1). `postingStart` (4 chars
 * per token, +1) points into `postings`, 3 chars per entry id, ascending.
 *
 * `prior`: one char per entry id, the search prior (`decodePrior` in
 * search-data.ts): HSK boost minus an obscurity penalty.
 */
export interface PackedSearch {
  readonly syllables: string
  readonly soundStart: string
  readonly sound: string
  readonly soundReadings: number
  readonly tokens: string
  readonly tokenStart: string
  readonly postingStart: string
  readonly postings: string
  readonly prior: string
}

export const COST_CHAR_BASE = 35
export const COST_LEVELS = 90
export const META_CHAR_BASE = 48
/** meta = META_CHAR_BASE + hsk (0..7) + 8 * flags */
export const META_FLAG_PARTICLE = 1
export const META_FLAG_PROPER_ONLY = 2
/** A word only when it is a clause on its own (好的 "OK", 知道了 "got it"); inside a longer clause it splits (好的东西, 我知道了). */
export const META_FLAG_ALONE = 4

export const READING_SEPARATOR = '`'
export const PINYIN_SEPARATOR = '~'
export const SENSE_SEPARATOR = '/'
export const ESCAPE_CHAR = '^'

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+_'
/** Base-64 character code → value (-1 for other characters). Exported for hot loops that decode inline. */
export const B64_VALUE: Int16Array = (() => {
  const table = new Int16Array(128).fill(-1)
  for (let i = 0; i < B64.length; i++) table[B64.charCodeAt(i)] = i
  return table
})()

export function encodeOffset(value: number): string {
  return (
    B64.charAt((value >>> 18) & 63) +
    B64.charAt((value >>> 12) & 63) +
    B64.charAt((value >>> 6) & 63) +
    B64.charAt(value & 63)
  )
}

export function decodeOffset(offsets: string, id: number): number {
  const p = id * 4
  return (
    (B64_VALUE[offsets.charCodeAt(p)]! << 18) |
    (B64_VALUE[offsets.charCodeAt(p + 1)]! << 12) |
    (B64_VALUE[offsets.charCodeAt(p + 2)]! << 6) |
    B64_VALUE[offsets.charCodeAt(p + 3)]!
  )
}

export function encodeFixed(value: number, width: number): string {
  let out = ''
  for (let shift = (width - 1) * 6; shift >= 0; shift -= 6) out += B64.charAt(Math.floor(value / 2 ** shift) & 63)
  return out
}

/** Reads a fixed-width base-64 number at `pos`. */
export function decodeFixed(text: string, pos: number, width: number): number {
  let value = 0
  for (let k = 0; k < width; k++) value = value * 64 + B64_VALUE[text.charCodeAt(pos + k)]!
  return value
}

export function escapeNonAscii(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 128) out += text.charAt(i)
    else out += ESCAPE_CHAR + code.toString(16).padStart(4, '0')
  }
  return out
}

export function unescapeNonAscii(text: string): string {
  if (text.indexOf(ESCAPE_CHAR) < 0) return text
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i)
    if (ch === ESCAPE_CHAR) {
      out += String.fromCharCode(parseInt(text.slice(i + 1, i + 5), 16))
      i += 4
    } else out += ch
  }
  return out
}
