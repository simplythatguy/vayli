import {
  COST_CHAR_BASE,
  COST_LEVELS,
  META_CHAR_BASE,
  META_FLAG_PARTICLE,
  META_FLAG_PROPER_ONLY,
  META_FLAG_ALONE,
  PINYIN_SEPARATOR,
  READING_SEPARATOR,
  SENSE_SEPARATOR,
  encodeOffset,
  escapeNonAscii,
  type DictionaryData,
} from './format'
import { packSearch, type SearchSourceEntry } from './search-pack'

/** One headword as the build script (or a test) describes it. */
export interface SourceEntry {
  /** Simplified headword. */
  readonly word: string
  /** Readings in preference order; the first is the default. */
  readonly readings: readonly SourceReading[]
  /** -ln(probability) of the word; lower is more common. */
  readonly cost: number
  /** HSK 2.0 level 1..6, or 0. */
  readonly hsk?: number
  readonly particle?: boolean
  readonly properOnly?: boolean
  /** A word only as a clause of its own (`META_FLAG_ALONE`). */
  readonly alone?: boolean
}

export interface SourceReading {
  /** Numbered pinyin, syllables separated by spaces, e.g. "ni3 hao3". */
  readonly pinyin: string
  readonly senses: readonly string[]
}

export interface PackOptions {
  readonly costMin?: number
  readonly costStep?: number
  readonly unknownCost?: number
  readonly notice?: string
}

function sanitize(text: string): string {
  return text.replace(/[`~^]/g, ' ').replace(/\//g, ' ').trim()
}

export function packDictionary(entries: readonly SourceEntry[], options: PackOptions = {}): DictionaryData {
  const costMin = options.costMin ?? 2
  const costStep = options.costStep ?? 0.25
  const unknownCost = options.unknownCost ?? costMin + costStep * (COST_LEVELS - 1)
  const byLength: SourceEntry[][] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    if (entry.word.length === 0 || seen.has(entry.word)) continue
    seen.add(entry.word)
    const bucket = byLength[entry.word.length] ?? (byLength[entry.word.length] = [])
    bucket.push(entry)
  }
  const words: string[] = ['']
  const base: number[] = [0]
  let cost = ''
  let meta = ''
  let offsets = ''
  let data = ''
  let id = 0
  const searchEntries: SearchSourceEntry[] = []
  for (let length = 1; length < byLength.length; length++) {
    const bucket = (byLength[length] ?? []).slice().sort((a, b) => (a.word < b.word ? -1 : a.word > b.word ? 1 : 0))
    base[length] = id
    words[length] = bucket.map((entry) => entry.word).join('')
    for (const entry of bucket) {
      const level = Math.max(0, Math.min(COST_LEVELS - 1, Math.round((entry.cost - costMin) / costStep)))
      cost += String.fromCharCode(COST_CHAR_BASE + level)
      const flags = (entry.particle ? META_FLAG_PARTICLE : 0) | (entry.properOnly ? META_FLAG_PROPER_ONLY : 0) | (entry.alone ? META_FLAG_ALONE : 0)
      meta += String.fromCharCode(META_CHAR_BASE + Math.max(0, Math.min(7, entry.hsk ?? 0)) + 8 * flags)
      offsets += encodeOffset(data.length)
      searchEntries.push({
        word: entry.word,
        readings: entry.readings.map((reading) => ({ pinyin: sanitize(reading.pinyin), senses: reading.senses.map(sanitize).filter((sense) => sense.length > 0) })),
        hsk: Math.max(0, Math.min(7, entry.hsk ?? 0)),
        properOnly: entry.properOnly === true,
      })
      data += entry.readings
        .map(
          (reading) =>
            sanitize(reading.pinyin) +
            PINYIN_SEPARATOR +
            reading.senses.map((sense) => escapeNonAscii(sanitize(sense))).filter((sense) => sense.length > 0).join(SENSE_SEPARATOR),
        )
        .join(READING_SEPARATOR)
      id++
    }
  }
  base[byLength.length] = id
  offsets += encodeOffset(data.length)
  return {
    version: 1,
    words,
    base,
    cost,
    meta,
    offsets,
    data,
    costMin,
    costStep,
    unknownCost,
    notice: options.notice ?? '',
    search: packSearch(searchEntries),
  }
}
