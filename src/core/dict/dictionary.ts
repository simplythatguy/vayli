import {
  COST_CHAR_BASE,
  META_CHAR_BASE,
  META_FLAG_PARTICLE,
  META_FLAG_PROPER_ONLY,
  META_FLAG_ALONE,
  PINYIN_SEPARATOR,
  READING_SEPARATOR,
  SENSE_SEPARATOR,
  decodeOffset,
  unescapeNonAscii,
  type DictionaryData,
} from './format'
import { numberedToMarked, parseNumbered } from '../pinyin'
import { joinRespelling, respellSyllable } from '../respell'

export interface Reading {
  /** Numbered pinyin from CC-CEDICT, e.g. "ni3 hao3". */
  readonly numbered: string
  /** The same with tone marks, one space between syllables, e.g. "nǐ hǎo". */
  readonly marked: string
  /** English-style respelling (no tone marks), e.g. "nee-how". */
  readonly respelling: string
  /** English senses, most important first. */
  readonly senses: readonly string[]
}

export interface DictionaryEntry {
  readonly id: number
  readonly word: string
  /** Readings in preference order; `readings[0]` is the default out of context. */
  readonly readings: readonly Reading[]
  /** HSK 2.0 level 1..6, or 0 when the word is not on the list. */
  readonly hsk: number
  /** Function words (的 了 吗 呢 …) that are never coloured or counted. */
  readonly particle: boolean
  /** Every reading is a proper noun (surname, place, person). */
  readonly properOnly: boolean
  /** First sense of the default reading, shortened for display under a word. */
  readonly gloss: string
}

const MAX_GLOSS = 40
const RANGE_SCALE = 1 << 20

/** Shortens a sense for display: "to have a meal; to eat" → "to have a meal". */
export function shortGloss(sense: string): string {
  let text = sense.replace(/\s*\([^)]*\)\s*/g, ' ').trim()
  if (text.length === 0) text = sense
  const semicolon = text.indexOf(';')
  if (semicolon > 0) text = text.slice(0, semicolon)
  if (text.length > MAX_GLOSS) text = text.slice(0, MAX_GLOSS - 1).trimEnd() + '…'
  return text
}

/**
 * Read-only view over packed dictionary data. Construction is O(number of
 * distinct word lengths); every lookup is a binary search over one string.
 */
export class Dictionary {
  readonly data: DictionaryData
  /** Longest headword length in UTF-16 code units. */
  readonly maxWordLength: number
  readonly size: number
  private readonly counts: number[]
  private readonly entryCache = new Map<number, DictionaryEntry>()
  private readonly ranges: (Map<number, number> | undefined)[] = []
  private readonly readingsCache = new Map<number, string[]>()

  constructor(data: DictionaryData) {
    if (data.version !== 1) throw new Error(`Unsupported dictionary version ${String(data.version)}`)
    this.data = data
    this.counts = data.words.map((packed, length) => (length === 0 ? 0 : packed.length / length))
    this.maxWordLength = data.words.length - 1
    this.size = data.base[data.base.length - 1] ?? 0
  }

  /** Entry id of `text.slice(start, start + length)`, or -1. Allocates nothing after warm-up. */
  idAt(text: string, start: number, length: number): number {
    const packed = this.data.words[length]
    if (packed === undefined || length === 0) return -1
    // Narrow to the words of this length that share the first character.
    const range = this.firstCharRange(length).get(text.charCodeAt(start))
    if (range === undefined) return -1
    let lo = Math.floor(range / RANGE_SCALE)
    let hi = lo + (range % RANGE_SCALE) - 1
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1
      const offset = mid * length
      let cmp = 0
      for (let k = 1; k < length; k++) {
        const a = packed.charCodeAt(offset + k)
        const b = text.charCodeAt(start + k)
        if (a !== b) {
          cmp = a < b ? -1 : 1
          break
        }
      }
      if (cmp === 0) return this.data.base[length]! + mid
      if (cmp < 0) lo = mid + 1
      else hi = mid - 1
    }
    return -1
  }

  /** First code unit → (first index × RANGE_SCALE + count) for one word length. Built on first use. */
  private firstCharRange(length: number): Map<number, number> {
    const cached = this.ranges[length]
    if (cached !== undefined) return cached
    const packed = this.data.words[length]!
    const count = this.counts[length]!
    const map = new Map<number, number>()
    let i = 0
    while (i < count) {
      const code = packed.charCodeAt(i * length)
      let j = i + 1
      while (j < count && packed.charCodeAt(j * length) === code) j++
      map.set(code, i * RANGE_SCALE + (j - i))
      i = j
    }
    this.ranges[length] = map
    return map
  }

  /**
   * True when `text.slice(start, start + length)` is the start of a longer headword: text still to come could make it
   * part of one word. One binary search per longer word length.
   */
  continues(text: string, start: number, length: number): boolean {
    for (let longer = length + 1; longer < this.data.words.length; longer++) {
      if (this.counts[longer] === 0) continue
      const packed = this.data.words[longer]!
      const range = this.firstCharRange(longer).get(text.charCodeAt(start))
      if (range === undefined) continue
      // The first word of this length whose opening `length` characters are not below the prefix.
      let lo = Math.floor(range / RANGE_SCALE)
      let hi = lo + (range % RANGE_SCALE) - 1
      const compare = (index: number) => {
        const offset = index * longer
        for (let k = 1; k < length; k++) {
          const a = packed.charCodeAt(offset + k)
          const b = text.charCodeAt(start + k)
          if (a !== b) return a < b ? -1 : 1
        }
        return 0
      }
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (compare(mid) < 0) lo = mid + 1
        else hi = mid
      }
      if (compare(lo) === 0) return true
    }
    return false
  }

  idOf(word: string): number {
    return this.idAt(word, 0, word.length)
  }

  has(word: string): boolean {
    return this.idOf(word) >= 0
  }

  /** Segmentation cost (-ln p) of an entry id. */
  cost(id: number): number {
    return this.data.costMin + (this.data.cost.charCodeAt(id) - COST_CHAR_BASE) * this.data.costStep
  }

  hsk(id: number): number {
    return (this.data.meta.charCodeAt(id) - META_CHAR_BASE) & 7
  }

  isParticle(id: number): boolean {
    return (((this.data.meta.charCodeAt(id) - META_CHAR_BASE) >> 3) & META_FLAG_PARTICLE) !== 0
  }

  /** A word only as a clause of its own (好的 "OK"); the splitter divides it inside a longer clause (好的东西). */
  isAlone(id: number): boolean {
    return (((this.data.meta.charCodeAt(id) - META_CHAR_BASE) >> 3) & META_FLAG_ALONE) !== 0
  }

  /** The headword of an entry id. */
  wordOf(id: number): string {
    const base = this.data.base
    let length = 1
    while (length + 1 < base.length && base[length + 1]! <= id) length++
    const offset = (id - base[length]!) * length
    return this.data.words[length]!.slice(offset, offset + length)
  }

  /** Raw numbered pinyin of every reading, without decoding senses. */
  numberedReadings(id: number): readonly string[] {
    const cached = this.readingsCache.get(id)
    if (cached !== undefined) return cached
    const readings = this.payload(id)
      .split(READING_SEPARATOR)
      .map((reading) => reading.slice(0, reading.indexOf(PINYIN_SEPARATOR)))
    if (this.readingsCache.size > 8192) this.readingsCache.clear()
    this.readingsCache.set(id, readings)
    return readings
  }

  entry(id: number): DictionaryEntry {
    const cached = this.entryCache.get(id)
    if (cached !== undefined) return cached
    const flags = (this.data.meta.charCodeAt(id) - META_CHAR_BASE) >> 3
    const readings = this.payload(id)
      .split(READING_SEPARATOR)
      .map((reading): Reading => {
        const split = reading.indexOf(PINYIN_SEPARATOR)
        const numbered = reading.slice(0, split)
        const sensesText = reading.slice(split + 1)
        return {
          numbered,
          marked: numberedToMarked(numbered),
          respelling: joinRespelling(parseNumbered(numbered).map((syllable) => ({ base: syllable.base, respelling: respellSyllable(syllable.base) }))),
          senses: sensesText.length === 0 ? [] : sensesText.split(SENSE_SEPARATOR).map(unescapeNonAscii),
        }
      })
    const first = readings[0]?.senses[0] ?? ''
    const entry: DictionaryEntry = {
      id,
      word: this.wordOf(id),
      readings,
      hsk: this.hsk(id),
      particle: (flags & META_FLAG_PARTICLE) !== 0,
      properOnly: (flags & META_FLAG_PROPER_ONLY) !== 0,
      gloss: shortGloss(first),
    }
    if (this.entryCache.size > 4096) this.entryCache.clear()
    this.entryCache.set(id, entry)
    return entry
  }

  lookup(word: string): DictionaryEntry | undefined {
    const id = this.idOf(word)
    return id < 0 ? undefined : this.entry(id)
  }

  /** Entry ids with the given HSK levels, in id order. Scans one string. */
  idsWithHsk(levels: readonly number[]): number[] {
    const wanted = new Set(levels)
    const out: number[] = []
    const meta = this.data.meta
    for (let id = 0; id < meta.length; id++) {
      if (wanted.has((meta.charCodeAt(id) - META_CHAR_BASE) & 7)) out.push(id)
    }
    return out
  }

  private payload(id: number): string {
    return this.data.data.slice(decodeOffset(this.data.offsets, id), decodeOffset(this.data.offsets, id + 1))
  }
}
