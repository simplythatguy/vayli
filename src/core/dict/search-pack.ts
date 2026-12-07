/**
 * Builds the search indexes into the dictionary asset (build time only; see
 * `PackedSearch` in format.ts). Doing it here instead of on the phone saves
 * the index build at launch (about 320 ms and a 70 MB memory peak in Hermes).
 */
import { encodeFixed, type PackedSearch } from './format'
import { ENTRY_WIDTH, OBSCURE, OFFSET_WIDTH, PROPER_ONLY_PENALTY, SYLLABLE_WIDTH, TONES, encodePrior, hskBoost, senseTokens } from './search-data'
import { parseNumbered } from '../pinyin'
import { MANDARIN_SYLLABLES } from '../respell'

export interface SearchSourceEntry {
  readonly word: string
  /** Numbered pinyin and cleaned senses, in reading order. */
  readonly readings: readonly { readonly pinyin: string; readonly senses: readonly string[] }[]
  readonly hsk: number
  readonly properOnly: boolean
}

/** Entries in entry-id order. */
export function packSearch(entries: readonly SearchSourceEntry[]): PackedSearch {
  return { ...packSound(entries), ...packMeaning(entries), prior: packPriors(entries) }
}

function packSound(entries: readonly SearchSourceEntry[]): Pick<PackedSearch, 'syllables' | 'soundStart' | 'sound' | 'soundReadings'> {
  const names = MANDARIN_SYLLABLES
  const idOf = new Map(names.map((name, id) => [name, id]))
  const erhua = idOf.get('r') ?? -1
  const groups: string[][] = names.map(() => [])
  let soundReadings = 0
  entries.forEach((entry, id) => {
    entry.readings.forEach((reading, readingIndex) => {
      const codes: number[] = []
      for (const syllable of parseNumbered(reading.pinyin)) {
        const base = syllable.base.toLowerCase()
        const syllableId = idOf.get(base)
        if (syllableId === undefined) return // a reading with letters that are not pinyin (Latin, "3Q") is not indexed
        if (syllableId === erhua && codes.length > 0) continue // erhua joins the syllable before it
        codes.push(syllableId * TONES + syllable.tone)
      }
      if (codes.length === 0 || codes.length > 63) return
      groups[Math.floor(codes[0]! / TONES)]!.push(
        encodeFixed(id, ENTRY_WIDTH) + encodeFixed(Math.min(readingIndex, 63), 1) + encodeFixed(codes.length, 1) + codes.map((code) => encodeFixed(code, SYLLABLE_WIDTH)).join(''),
      )
      soundReadings++
    })
  })
  let sound = ''
  let soundStart = ''
  for (const group of groups) {
    soundStart += encodeFixed(sound.length, OFFSET_WIDTH)
    sound += group.join('')
  }
  soundStart += encodeFixed(sound.length, OFFSET_WIDTH)
  return { syllables: names.join(' '), soundStart, sound, soundReadings }
}

function packMeaning(entries: readonly SearchSourceEntry[]): Pick<PackedSearch, 'tokens' | 'tokenStart' | 'postingStart' | 'postings'> {
  const postings = new Map<string, number[]>()
  entries.forEach((entry, id) => {
    const seen = new Set<string>()
    for (const reading of entry.readings) {
      for (const sense of reading.senses) {
        for (const token of senseTokens(sense)) {
          if (seen.has(token)) continue
          seen.add(token)
          const list = postings.get(token)
          if (list === undefined) postings.set(token, [id])
          else list.push(id)
        }
      }
    }
  })
  // Default string order: the same order the run-time binary search compares in.
  const tokens = Array.from(postings.keys()).sort()
  let tokenText = ''
  let tokenStart = ''
  let postingStart = ''
  const postingParts: string[] = []
  let postingCount = 0
  for (const token of tokens) {
    tokenStart += encodeFixed(tokenText.length, OFFSET_WIDTH)
    tokenText += token + '\n'
    postingStart += encodeFixed(postingCount, OFFSET_WIDTH)
    const ids = postings.get(token)!
    postingParts.push(ids.map((id) => encodeFixed(id, ENTRY_WIDTH)).join(''))
    postingCount += ids.length
  }
  tokenStart += encodeFixed(tokenText.length, OFFSET_WIDTH)
  postingStart += encodeFixed(postingCount, OFFSET_WIDTH)
  return { tokens: tokenText, tokenStart, postingStart, postings: postingParts.join('') }
}

/**
 * HSK boost minus obscurity. A character the HSK list leaves out takes the
 * level of the HSK words it forms (饭 from 米饭, 说 from 说话): the 2.0 lists
 * name few single characters, and without this 翻 (HSK 5) outranked 饭.
 */
function packPriors(entries: readonly SearchSourceEntry[]): string {
  const charLevel = new Map<string, number>()
  for (const entry of entries) {
    if (entry.word.length < 2 || entry.hsk === 0) continue
    for (const char of entry.word) {
      const level = charLevel.get(char)
      if (level === undefined || entry.hsk < level) charLevel.set(char, entry.hsk)
    }
  }
  let prior = ''
  for (const entry of entries) {
    const level = entry.hsk !== 0 ? entry.hsk : entry.word.length === 1 ? (charLevel.get(entry.word) ?? 0) : 0
    prior += encodePrior(hskBoost(level) - obscurity(entry))
  }
  return prior
}

function obscurity(entry: SearchSourceEntry): number {
  if (entry.properOnly) return PROPER_ONLY_PENALTY
  const firstSense = entry.readings[0]?.senses[0] ?? ''
  let penalty = 0
  for (const [pattern, weight] of OBSCURE) if (pattern.test(firstSense)) penalty = Math.max(penalty, weight)
  return penalty
}
