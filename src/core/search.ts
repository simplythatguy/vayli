/**
 * Search for words and phrases: whatever the owner types (English, Chinese,
 * pinyin with or without tones, or the sound-it-out respelling) returns ranked
 * dictionary results fast enough for every keystroke. Phrases that are not
 * dictionary entries go to Gemini with `translate`. Saving goes through the
 * learning core's review deck and phrase bank. See docs/search-and-speech.md.
 */
import type { SyllableReading } from './annotate'
import type { LearningCore } from './core'
import { shortGloss, type Dictionary } from './dict/dictionary'
import { PINYIN_SEPARATOR, READING_SEPARATOR, SENSE_SEPARATOR, decodeOffset, unescapeNonAscii } from './dict/format'
import { generateJson, type FetchLike, type GeminiOptions } from './gemini'
import type { WordState } from './knowledge'
import type { WordView } from './live'
import { markSyllable, parseNumbered, type Tone } from './pinyin'
import { MANDARIN_SYLLABLES, respellSyllable } from './respell'
import type { KeyValueStorage } from './storage'

// ---------------------------------------------------------------------------
// Public types

/** Why a result matched, best first. */
export type MatchKind = 'word' | 'meaning' | 'sound' | 'starts-with' | 'contains' | 'in-sentence'

/** Where the owner last heard it at home. */
export interface HeardAt {
  /** Stable speaker id from the live module ("S1"); display names live there. */
  readonly speaker: string
  /** Epoch ms of the latest utterance it was heard in. */
  readonly time: number
  readonly utteranceId: string
  /** Utterances it was heard in. */
  readonly count: number
}

export interface SearchResult {
  /** `word`: one dictionary entry. `phrase`: a sentence or phrase typed in Chinese. */
  readonly kind: 'word' | 'phrase'
  /** The Chinese text. */
  readonly text: string
  /** Per syllable: pinyin, respelling and spoken tone (the reading aid). */
  readonly readings: readonly SyllableReading[]
  /** Spoken pinyin, words separated by spaces. */
  readonly pinyin: string
  /** Respelling, words separated by spaces. */
  readonly respelling: string
  /** Short English meaning. */
  readonly meaning: string
  /** Knowledge state; null for phrases, particles and non-words. */
  readonly state: WordState | null
  /** In the review deck (words) or saved in the phrase bank (phrases). */
  readonly saved: boolean
  /** Latest time it was heard at home, if ever. */
  readonly heard: HeardAt | null
  readonly match: MatchKind
  /** Dictionary id, -1 for phrases. */
  readonly entryId: number
  /** HSK level 1–6, 0 when not on the list. */
  readonly hsk: number
}

export interface SearchResponse {
  readonly query: string
  /** How the query was read. */
  readonly mode: 'empty' | 'chinese' | 'latin'
  readonly results: readonly SearchResult[]
  /**
   * True when the query looks like a phrase or sentence the dictionary cannot
   * answer whole: show a "translate" row that calls `search.translate(query)`.
   */
  readonly offerTranslation: boolean
}

/** A phrase translated by Gemini, in the phrase bank's terms, split and annotated offline. */
export interface TranslatedPhrase {
  readonly direction: 'en-zh' | 'zh-en'
  /** What the owner typed. */
  readonly source: string
  /** Natural spoken Mandarin. */
  readonly chinese: string
  /** Word-by-word English of the Chinese: 你好 → "you good". */
  readonly literal: string
  /** What it actually means: 你好 → "hello". */
  readonly meaning: string
  /** When people say it; "" when unknown. */
  readonly usage: string
  /** The Chinese split into words with states and reading aids. */
  readonly words: readonly WordView[]
  readonly readings: readonly SyllableReading[]
  readonly pinyin: string
  readonly respelling: string
  readonly saved: boolean
}

export type TranslateResult =
  | { readonly status: 'ok'; readonly phrase: TranslatedPhrase }
  /** No API key, no network, a timeout or a bad reply. Dictionary search keeps working. */
  | { readonly status: 'needs-connection'; readonly reason: 'no-key' | 'offline' }

export interface RecentSearch {
  readonly query: string
  readonly time: number
}

/** What search needs from the learning core. `isSaved` is the one call `LearningCore` does not have yet. */
export type SearchLearning = Pick<
  LearningCore,
  'dictionary' | 'view' | 'getState' | 'describeWord' | 'practise' | 'stopPractising' | 'savePhrase' | 'unsavePhrase' | 'phraseMeaning' | 'enrichPhrases' | 'log'
> & {
  /** True when the word or phrase has review cards. */
  isSaved(text: string): boolean
}

export interface SearchOptions {
  readonly learning: SearchLearning
  /** Where recent searches live (the learning store is fine; keys start with `q/`). */
  readonly storage: KeyValueStorage
  /** Gemini settings for `translate`; `apiKey` is read on every call. */
  readonly gemini?: { readonly apiKey?: () => string | undefined; readonly fetch?: FetchLike; readonly model?: string; readonly timeoutMs?: number }
  readonly now?: () => number
}

export interface IndexStats {
  /** ms spent building the sound (pinyin/respelling) index, or null before it is built. */
  readonly soundBuildMs: number | null
  /** ms spent building the English meaning index, or null before it is built. */
  readonly meaningBuildMs: number | null
  /** Bytes held by the typed arrays of both indexes (strings not counted). */
  readonly typedArrayBytes: number
  readonly meaningTokens: number
  readonly soundReadings: number
}

export interface Search {
  /** Ranked results for one keystroke's worth of input. Synchronous; never touches the network. */
  search(query: string, options?: { limit?: number }): SearchResponse
  /**
   * Builds the indexes in slices of about `sliceMs` between `yieldTo` calls, so
   * the first query does not pay for them. Call when the app is idle.
   */
  warmUp(yieldTo?: () => Promise<void>, sliceMs?: number): Promise<void>
  /** English → natural spoken Mandarin, or Mandarin → English, via Gemini. Never rejects. */
  translate(text: string): Promise<TranslateResult>
  /** Saves a word (review deck) or phrase (phrase bank + review deck). */
  save(text: string): void
  unsave(text: string): void
  isSaved(text: string): boolean
  /** Recent searches, newest first. */
  recent(): RecentSearch[]
  /** Records a search the owner acted on (submitted, or opened a result). */
  remember(query: string): void
  forget(query: string): void
  clearRecent(): void
  stats(): IndexStats
}

// ---------------------------------------------------------------------------
// Tunables

/** Recent searches kept. */
export const RECENT_LIMIT = 20
const RECENT_KEY = 'q/recent'
const DEFAULT_LIMIT = 30
/** Candidates scored in full after the cheap first pass. */
const REFINE = 40
/** Meaning-match candidates kept (lowest frequency cost first) before scoring. */
const MEANING_CANDIDATES = 400
/** Longest typed syllable (zhuang, shuang). Respellings can be longer. */
const MAX_SEGMENT = 9

/**
 * CC-CEDICT words household items formally ("refrigerator"). These everyday
 * English words also search the formal one.
 */
const SYNONYMS: Readonly<Record<string, string>> = {
  fridge: 'refrigerator',
  tv: 'television',
  phone: 'telephone',
  cellphone: 'mobile phone',
  bathroom: 'toilet',
  restroom: 'toilet',
  loo: 'toilet',
  aircon: 'air conditioner',
  ac: 'air conditioner',
  trash: 'garbage',
  rubbish: 'garbage',
  bin: 'garbage can',
  microwave: 'microwave oven',
  wifi: 'wi-fi',
  mom: 'mother',
  mum: 'mother',
  dad: 'father',
  bye: 'goodbye',
  hi: 'hello',
  ok: 'okay',
  thanks: 'thank you',
}

const STOP_WORDS = new Set(['to', 'a', 'an', 'the', 'of', 'be', 'is', 'are', 'in', 'on', 'at', 'for', 'and', 'or', 'it', 'sb', 'sth', 'one'])

/** Sense text that marks an entry the owner is unlikely to want. */
const OBSCURE: readonly [RegExp, number][] = [
  [/\bvariant of\b/i, 14],
  [/\bold variant\b/i, 14],
  [/\(archaic\)|\barchaic\b/i, 12],
  [/\bsurname\b/i, 12],
  [/\bused in\b/i, 10],
  [/\(literary\)|\(classical\)|\(old\)|\(dialect\)|\(cantonese\)|\(tw\)|\(bound form\)/i, 8],
  [/\babbr\. for\b/i, 6],
  [/\berhua variant\b/i, 8],
]

// ---------------------------------------------------------------------------
// Text helpers

const ACCENTS: Readonly<Record<string, readonly [string, Tone]>> = (() => {
  const out: Record<string, readonly [string, Tone]> = {}
  const rows: [string, string][] = [
    ['a', 'āáǎà'], ['e', 'ēéěè'], ['i', 'īíǐì'], ['o', 'ōóǒò'], ['u', 'ūúǔù'], ['v', 'ǖǘǚǜ'],
  ]
  for (const [base, marks] of rows) for (let t = 0; t < 4; t++) out[marks.charAt(t)] = [base, (t + 1) as Tone]
  for (const ch of 'âäå') out[ch] = ['a', 0]
  for (const ch of 'êë') out[ch] = ['e', 0]
  for (const ch of 'îï') out[ch] = ['i', 0]
  for (const ch of 'ôö') out[ch] = ['o', 0]
  for (const ch of 'ûù') out[ch] = ['u', 0]
  out['ü'] = ['v', 0]
  out['ñ'] = ['n', 0]
  out['ç'] = ['c', 0]
  // Combining marks (pinyin typed as base letter + mark).
  out['̄'] = ['', 1]
  out['́'] = ['', 2]
  out['̌'] = ['', 3]
  out['̀'] = ['', 4]
  return out
})()

const isHan = (code: number) =>
  (code >= 0x3400 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xd840 && code <= 0xd87f)

function hasHan(text: string): boolean {
  for (let i = 0; i < text.length; i++) if (isHan(text.charCodeAt(i))) return true
  return false
}

/** Letters only, lowercase, accents removed: "Shyèh-shyeh" → "shyehshyeh". */
export function plainLetters(text: string): string {
  let out = ''
  for (const ch of text.toLowerCase()) {
    const accent = ACCENTS[ch]
    if (accent !== undefined) out += accent[0]
    else if (ch >= 'a' && ch <= 'z') out += ch
  }
  return out
}

/** Forgiving form of a spelling: drops an "h" that only lengthens a vowel and doubled letters ("sheeyeh" → "sheye"). */
function loose(letters: string): string {
  let out = ''
  for (let i = 0; i < letters.length; i++) {
    const ch = letters.charAt(i)
    const prev = out.charAt(out.length - 1)
    const next = letters.charAt(i + 1)
    if (ch === 'h' && 'aeiouy'.includes(prev) && prev !== '' && !'aeiouy'.includes(next)) continue
    if (ch === prev) continue
    out += ch
  }
  return out
}

/** English gloss normalised for comparison: no parentheses, no leading "to"/"a", no end punctuation. */
function normalGloss(text: string): string {
  return text
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[?!.,"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(to|a|an|the) /, '')
}

function englishTokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0)
}

// ---------------------------------------------------------------------------
// Raw dictionary access (no entry objects on the hot path)

function payloadOf(dictionary: Dictionary, id: number): string {
  const { data, offsets } = dictionary.data
  return data.slice(decodeOffset(offsets, id), decodeOffset(offsets, id + 1))
}

/** Frequency score: higher is more common. Cost is -ln p, about 3 (的) to 24 (never seen). */
const commonness = (dictionary: Dictionary, id: number) => 24 - dictionary.cost(id)

function hskBoost(dictionary: Dictionary, id: number): number {
  const level = dictionary.hsk(id)
  return level === 0 ? 0 : 2 + (6 - level) * 0.5
}

/** Penalty for archaic, variant, surname and proper-noun-only entries, from the default reading's senses. */
function obscurity(dictionary: Dictionary, id: number): number {
  if ((((dictionary.data.meta.charCodeAt(id) - 48) >> 3) & 2) !== 0) return 15 // proper noun only
  const payload = payloadOf(dictionary, id)
  const end = payload.indexOf(READING_SEPARATOR)
  const first = payload.slice(payload.indexOf(PINYIN_SEPARATOR) + 1, end < 0 ? payload.length : end)
  const firstSense = first.split(SENSE_SEPARATOR)[0] ?? ''
  let penalty = 0
  for (const [pattern, weight] of OBSCURE) if (pattern.test(firstSense)) penalty = Math.max(penalty, weight)
  return penalty
}

// ---------------------------------------------------------------------------
// Sound index: every reading of every entry as a sequence of syllable ids.

/** Syllables the owner can type. Interjections and erhua are left out of query parsing. */
const NOT_TYPED = new Set(['m', 'n', 'ng', 'hm', 'hng', 'r', 'ê'])

/** Numeric key of a toneless syllable: letters a–z = 1–26, ü/v = 27, ê = 28. Unique for ≤ 6 letters. */
function syllableKey(text: string): number {
  let key = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i)
    const code = ch === 'ü' || ch === 'v' ? 27 : ch === 'ê' ? 28 : ch.charCodeAt(0) - 96
    key = key * 29 + code
  }
  return key
}

interface SyllableTable {
  readonly names: readonly string[]
  readonly byKey: ReadonlyMap<number, number>
  readonly erhua: number
  /** Typed spellings → syllable ids, for query parsing. */
  readonly pinyin: ReadonlyMap<string, readonly number[]>
  readonly pinyinPrefix: ReadonlyMap<string, readonly number[]>
  readonly respelling: ReadonlyMap<string, readonly number[]>
  readonly respellingPrefix: ReadonlyMap<string, readonly number[]>
  readonly loose: ReadonlyMap<string, readonly number[]>
}

function addTo(map: Map<string, number[]>, key: string, id: number): void {
  if (key.length === 0) return
  const list = map.get(key)
  if (list === undefined) map.set(key, [id])
  else if (!list.includes(id)) list.push(id)
}

function buildSyllables(): SyllableTable {
  const names = MANDARIN_SYLLABLES.slice()
  const byKey = new Map<number, number>()
  const pinyin = new Map<string, number[]>()
  const pinyinPrefix = new Map<string, number[]>()
  const respelling = new Map<string, number[]>()
  const respellingPrefix = new Map<string, number[]>()
  const looseMap = new Map<string, number[]>()
  names.forEach((name, id) => {
    byKey.set(syllableKey(name), id)
    if (NOT_TYPED.has(name)) return
    const typed = name.replace(/ü/g, 'v')
    const spellings = [typed]
    // nü/lü typed as nu/lu is ambiguous (奴/路), but lue/nue only mean lüe/nüe.
    if (typed === 'lve' || typed === 'nve') spellings.push(typed.replace('v', 'u'))
    for (const spelling of spellings) {
      addTo(pinyin, spelling, id)
      for (let n = 1; n < spelling.length; n++) addTo(pinyinPrefix, spelling.slice(0, n), id)
    }
    const respelled = plainLetters(respellSyllable(name))
    addTo(respelling, respelled, id)
    for (let n = 1; n < respelled.length; n++) addTo(respellingPrefix, respelled.slice(0, n), id)
    addTo(looseMap, loose(respelled), id)
  })
  return { names, byKey, erhua: byKey.get(syllableKey('r')) ?? -1, pinyin, pinyinPrefix, respelling, respellingPrefix, loose: looseMap }
}

class SoundIndex {
  readonly syllables: SyllableTable
  /** Concatenated syllable ids of every indexed reading. */
  private syl = new Uint16Array(1 << 19)
  private tone = new Uint8Array(1 << 19)
  private sylCount = 0
  /** Per reading: start into `syl`, syllable count, entry id, reading index within the entry. */
  private readStart = new Int32Array(1 << 18)
  private readLength = new Uint8Array(1 << 18)
  private readEntry = new Int32Array(1 << 18)
  private readIndex = new Uint8Array(1 << 18)
  readCount = 0
  /** First syllable → readings (CSR). */
  private firstStart = new Int32Array(0)
  private firstList = new Int32Array(0)
  private cursor = 0
  done = false
  buildMs = 0

  constructor(private readonly dictionary: Dictionary) {
    this.syllables = buildSyllables()
  }

  get bytes(): number {
    return (
      this.syl.byteLength + this.tone.byteLength + this.readStart.byteLength + this.readLength.byteLength +
      this.readEntry.byteLength + this.readIndex.byteLength + this.firstStart.byteLength + this.firstList.byteLength
    )
  }

  /** Indexes entries until `deadline` (performance-style ms); returns true when finished. */
  step(deadline: number, clock: () => number): boolean {
    if (this.done) return true
    const start = clock()
    const { data, offsets } = this.dictionary.data
    const size = this.dictionary.size
    const byKey = this.syllables.byKey
    const erhua = this.syllables.erhua
    while (this.cursor < size) {
      const id = this.cursor++
      // Work on the entry's own slice: indexOf on the 5.6 MB payload string is unbounded and slow in Hermes.
      const payload = data.slice(decodeOffset(offsets, id), decodeOffset(offsets, id + 1))
      const end = payload.length
      let pos = 0
      let readingIndex = 0
      while (pos < end) {
        // One reading: "<numbered pinyin>~<senses>".
        this.ensure(16)
        const first = this.sylCount
        let valid = true
        let key = 0
        let tone = 0
        let letters = 0
        for (;;) {
          const c = pos < end ? payload.charCodeAt(pos) : 126
          if (c === 32 || c === 126) {
            if (letters > 0) {
              const syllable = byKey.get(key)
              if (syllable === undefined || letters > 6) valid = false
              else if (!(syllable === erhua && this.sylCount > first)) {
                this.syl[this.sylCount] = syllable
                this.tone[this.sylCount++] = tone
              }
            }
            key = 0
            tone = 0
            letters = 0
            if (c === 126) break
          } else if (c >= 49 && c <= 53) tone = c - 48
          else if (c === 58) key += 6 // "u:" → ü: u (21) becomes 27 in the last digit
          else if ((c >= 97 && c <= 122) || (c >= 65 && c <= 90)) {
            key = key * 29 + ((c | 32) === 118 ? 27 : (c | 32) - 96)
            letters++
          }
          pos++
        }
        const length = this.sylCount - first
        if (valid && length > 0 && length < 256) {
          this.ensureReadings()
          const r = this.readCount++
          this.readStart[r] = first
          this.readLength[r] = length
          this.readEntry[r] = id
          this.readIndex[r] = Math.min(readingIndex, 255)
        } else this.sylCount = first
        const next = payload.indexOf(READING_SEPARATOR, pos)
        pos = next < 0 ? end : next + 1
        readingIndex++
      }
      if ((id & 1023) === 0 && clock() >= deadline) {
        this.buildMs += clock() - start
        return false
      }
    }
    this.finish()
    this.buildMs += clock() - start
    this.done = true
    return true
  }

  private ensure(extra: number): void {
    if (this.sylCount + extra <= this.syl.length) return
    const syl = new Uint16Array(this.syl.length * 2)
    syl.set(this.syl)
    this.syl = syl
    const tone = new Uint8Array(this.tone.length * 2)
    tone.set(this.tone)
    this.tone = tone
  }

  private ensureReadings(): void {
    if (this.readCount < this.readStart.length) return
    const grow = <T extends Int32Array | Uint8Array>(array: T, make: (n: number) => T): T => {
      const next = make(array.length * 2)
      next.set(array)
      return next
    }
    this.readStart = grow(this.readStart, (n) => new Int32Array(n))
    this.readLength = grow(this.readLength, (n) => new Uint8Array(n))
    this.readEntry = grow(this.readEntry, (n) => new Int32Array(n))
    this.readIndex = grow(this.readIndex, (n) => new Uint8Array(n))
  }

  private finish(): void {
    // Trim to size and build the first-syllable lists.
    this.syl = this.syl.slice(0, this.sylCount)
    this.tone = this.tone.slice(0, this.sylCount)
    this.readStart = this.readStart.slice(0, this.readCount)
    this.readLength = this.readLength.slice(0, this.readCount)
    this.readEntry = this.readEntry.slice(0, this.readCount)
    this.readIndex = this.readIndex.slice(0, this.readCount)
    const count = this.syllables.names.length
    const starts = new Int32Array(count + 1)
    for (let r = 0; r < this.readCount; r++) starts[this.syl[this.readStart[r]!]! + 1]!++
    for (let s = 0; s < count; s++) starts[s + 1]! += starts[s]!
    const fill = starts.slice(0, count)
    const list = new Int32Array(this.readCount)
    for (let r = 0; r < this.readCount; r++) list[fill[this.syl[this.readStart[r]!]!]!++] = r
    this.firstStart = starts
    this.firstList = list
  }

  /** Readings whose syllables start with the parsed query. Calls `hit` once per matching reading. */
  match(segments: readonly Segment[], hit: (entry: number, readingIndex: number, extraSyllables: number, toneScore: number) => void): void {
    const firstIds = segments[0]!.ids
    for (const first of firstIds) {
      for (let k = this.firstStart[first]!; k < this.firstStart[first + 1]!; k++) {
        const r = this.firstList[k]!
        const length = this.readLength[r]!
        if (length < segments.length) continue
        const start = this.readStart[r]!
        let ok = true
        let toneScore = 0
        for (let j = 0; j < segments.length; j++) {
          const segment = segments[j]!
          const syllable = this.syl[start + j]!
          if (j > 0 && !segment.ids.includes(syllable)) {
            ok = false
            break
          }
          if (segment.tone !== 0) {
            const actual = this.tone[start + j]!
            toneScore += actual === segment.tone || (segment.tone === 5 && actual === 0) ? 2 : -6
          }
        }
        if (ok) hit(this.readEntry[r]!, this.readIndex[r]!, length - segments.length, toneScore)
      }
    }
  }
}

/** One parsed piece of typed sound. */
interface Segment {
  readonly ids: readonly number[]
  /** 0 when not typed. */
  readonly tone: Tone
  readonly how: 'pinyin' | 'respelling' | 'loose'
  /** The last piece is only the start of a syllable (still typing). */
  readonly partial: boolean
}

interface Parse {
  readonly segments: readonly Segment[]
  readonly cost: number
}

/**
 * Splits typed letters into syllables every way the pinyin, respelling and
 * forgiving spellings allow, keeping the few best splits. Spaces, hyphens,
 * apostrophes and tone digits are hard boundaries.
 */
function parseSound(query: string, table: SyllableTable, keep = 6): Parse[] {
  let letters = ''
  const tones: Tone[] = []
  const boundary = new Set<number>()
  for (const ch of query.toLowerCase()) {
    const accent = ACCENTS[ch]
    if (accent !== undefined) {
      if (accent[0].length > 0) {
        letters += accent[0]
        tones.push(accent[1])
      } else if (letters.length > 0) tones[letters.length - 1] = accent[1]
    } else if (ch >= 'a' && ch <= 'z') {
      letters += ch
      tones.push(0)
    } else if (ch === ':' && letters.endsWith('u')) {
      letters = letters.slice(0, -1) + 'v' // "lu:" is lü
    } else if (ch >= '1' && ch <= '5') {
      if (letters.length > 0) tones[letters.length - 1] = Number(ch) as Tone
      boundary.add(letters.length)
    } else if (letters.length > 0) boundary.add(letters.length)
  }
  const n = letters.length
  if (n === 0) return []
  const typingLast = !boundary.has(n) && /[a-zÀ-ɏ]$/i.test(query)
  const best: Parse[][] = [[{ segments: [], cost: 0 }]]
  for (let i = 1; i <= n; i++) best[i] = []
  for (let i = 0; i < n; i++) {
    const from = best[i]!
    if (from.length === 0) continue
    for (let j = i + 1; j <= Math.min(n, i + MAX_SEGMENT); j++) {
      let crosses = false
      for (const b of boundary) if (b > i && b < j) crosses = true
      if (crosses) break
      const piece = letters.slice(i, j)
      let tone: Tone = 0
      for (let k = i; k < j; k++) if (tones[k] !== 0) tone = tones[k]!
      const options: { ids: readonly number[]; how: Segment['how']; partial: boolean; cost: number }[] = []
      const exactPinyin = table.pinyin.get(piece)
      if (exactPinyin !== undefined) options.push({ ids: exactPinyin, how: 'pinyin', partial: false, cost: 1 })
      const exactRespelling = table.respelling.get(piece)
      if (exactRespelling !== undefined) options.push({ ids: exactRespelling, how: 'respelling', partial: false, cost: 1.1 })
      if (exactPinyin === undefined && exactRespelling === undefined) {
        const forgiving = table.loose.get(loose(piece))
        if (forgiving !== undefined) options.push({ ids: forgiving, how: 'loose', partial: false, cost: 1.6 })
      }
      if (j === n && typingLast) {
        const partialPinyin = table.pinyinPrefix.get(piece)
        if (partialPinyin !== undefined) options.push({ ids: partialPinyin, how: 'pinyin', partial: true, cost: 1.5 })
        // One typed letter is a prefix of too many respellings to mean anything yet.
        const partialRespelling = piece.length >= 2 ? table.respellingPrefix.get(piece) : undefined
        if (partialRespelling !== undefined) options.push({ ids: partialRespelling, how: 'respelling', partial: true, cost: 1.6 })
      }
      for (const option of options) {
        const target = best[j]!
        for (const parse of from) {
          target.push({
            segments: [...parse.segments, { ids: option.ids, tone, how: option.how, partial: option.partial }],
            cost: parse.cost + option.cost,
          })
        }
        if (target.length > keep * 3) {
          target.sort((a, b) => a.cost - b.cost)
          target.length = keep
        }
      }
    }
  }
  return best[n]!.sort((a, b) => a.cost - b.cost).slice(0, keep)
}

// ---------------------------------------------------------------------------
// Meaning index: English gloss token → entry ids.

class MeaningIndex {
  /** Distinct lowercase tokens, in first-seen order. */
  private vocab: string[] = []
  private readonly ids = new Map<string, number>()
  /** The same tokens in code-unit order, for prefix lookups. */
  private sortedVocab: string[] = []
  private lastEntry: Int32Array = new Int32Array(1 << 16)
  /** Growing (token, entry) pairs, deduplicated per entry. */
  private pairToken = new Int32Array(1 << 19)
  private pairEntry = new Int32Array(1 << 19)
  private pairCount = 0
  private postingStart = new Int32Array(0)
  private postings = new Int32Array(0)
  private fill = new Int32Array(0)
  private cursor = 0
  private phase = 0
  private phaseCursor = 0
  done = false
  buildMs = 0

  constructor(private readonly dictionary: Dictionary) {}

  get tokenCount(): number {
    return this.vocab.length
  }

  get bytes(): number {
    return this.postingStart.byteLength + this.postings.byteLength + this.pairToken.byteLength + this.pairEntry.byteLength + this.lastEntry.byteLength
  }

  step(deadline: number, clock: () => number): boolean {
    if (this.done) return true
    const started = clock()
    const { data, offsets } = this.dictionary.data
    const size = this.dictionary.size
    // Tokenising with the regex engine keeps the per-character loop in native code (Hermes interprets JS loops).
    const word = /[a-z0-9]+/g
    while (this.cursor < size) {
      const id = this.cursor++
      const payload = data.slice(decodeOffset(offsets, id), decodeOffset(offsets, id + 1)).toLowerCase()
      let pos = 0
      while (pos < payload.length) {
        const senses = payload.indexOf(PINYIN_SEPARATOR, pos) + 1
        let next = payload.indexOf(READING_SEPARATOR, senses)
        if (next < 0) next = payload.length
        const tokens = payload.slice(senses, next).match(word)
        if (tokens !== null) for (const token of tokens) this.add(token, id)
        pos = next + 1
      }
      if ((id & 511) === 0 && clock() >= deadline) {
        this.buildMs += clock() - started
        return false
      }
    }
    const finished = this.finish(deadline, clock)
    this.buildMs += clock() - started
    this.done = finished
    return finished
  }

  private add(text: string, entry: number): void {
    let token = this.ids.get(text)
    if (token === undefined) {
      token = this.vocab.length
      this.vocab.push(text)
      this.ids.set(text, token)
      if (token >= this.lastEntry.length) {
        const next = new Int32Array(this.lastEntry.length * 2)
        next.set(this.lastEntry)
        this.lastEntry = next
      }
      this.lastEntry[token] = -1
    }
    if (this.lastEntry[token] === entry) return
    this.lastEntry[token] = entry
    if (this.pairCount === this.pairToken.length) {
      const tokens = new Int32Array(this.pairToken.length * 2)
      tokens.set(this.pairToken)
      this.pairToken = tokens
      const entries = new Int32Array(this.pairEntry.length * 2)
      entries.set(this.pairEntry)
      this.pairEntry = entries
    }
    this.pairToken[this.pairCount] = token
    this.pairEntry[this.pairCount++] = entry
  }

  /** Turns the (token, entry) pairs into per-token posting lists, in resumable phases. Returns true when done. */
  private finish(deadline: number, clock: () => number): boolean {
    const tokens = this.vocab.length
    const chunk = 1 << 14
    if (this.phase === 0) {
      this.postingStart = new Int32Array(tokens + 1)
      this.phase = 1
      this.phaseCursor = 0
    }
    if (this.phase === 1) {
      const starts = this.postingStart
      while (this.phaseCursor < this.pairCount) {
        const stop = Math.min(this.pairCount, this.phaseCursor + chunk)
        for (let p = this.phaseCursor; p < stop; p++) starts[this.pairToken[p]! + 1]!++
        this.phaseCursor = stop
        if (clock() >= deadline) return false
      }
      for (let t = 0; t < tokens; t++) starts[t + 1]! += starts[t]!
      this.fill = starts.slice(0, tokens)
      this.postings = new Int32Array(this.pairCount)
      this.phase = 2
      this.phaseCursor = 0
    }
    if (this.phase === 2) {
      // Pairs were added in entry order, so each token's list comes out sorted.
      const fill = this.fill
      while (this.phaseCursor < this.pairCount) {
        const stop = Math.min(this.pairCount, this.phaseCursor + chunk)
        for (let p = this.phaseCursor; p < stop; p++) this.postings[fill[this.pairToken[p]!]!++] = this.pairEntry[p]!
        this.phaseCursor = stop
        if (clock() >= deadline) return false
      }
      this.phase = 3
      return clock() < deadline && this.finish(deadline, clock)
    }
    // The default sort compares strings natively; a comparator function costs ~50 ms more in Hermes.
    this.sortedVocab = this.vocab.slice().sort()
    this.pairToken = new Int32Array(0)
    this.pairEntry = new Int32Array(0)
    this.lastEntry = new Int32Array(0)
    this.fill = new Int32Array(0)
    return true
  }

  /** Sorted entry ids whose senses contain the token. */
  entries(token: string): Int32Array {
    const index = this.ids.get(token) ?? -1
    return index < 0 ? new Int32Array(0) : this.postings.subarray(this.postingStart[index]!, this.postingStart[index + 1]!)
  }

  /** Sorted entry ids whose senses contain a token starting with `prefix` (at most `maxTokens` tokens, shortest first). */
  entriesWithPrefix(prefix: string, maxTokens = 48): Int32Array {
    let lo = 0
    let hi = this.sortedVocab.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (this.sortedVocab[mid]! < prefix) lo = mid + 1
      else hi = mid
    }
    const tokens: number[] = []
    for (let k = lo; k < this.sortedVocab.length; k++) {
      const text = this.sortedVocab[k]!
      if (!text.startsWith(prefix)) break
      tokens.push(this.ids.get(text)!)
    }
    if (tokens.length > maxTokens) {
      tokens.sort((a, b) => this.vocab[a]!.length - this.vocab[b]!.length)
      tokens.length = maxTokens
    }
    const seen = new Set<number>()
    for (const token of tokens) {
      for (let p = this.postingStart[token]!; p < this.postingStart[token + 1]!; p++) seen.add(this.postings[p]!)
    }
    return Int32Array.from(seen).sort()
  }
}

function intersect(a: Int32Array, b: Int32Array): Int32Array {
  const out: number[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i]! === b[j]!) {
      out.push(a[i]!)
      i++
      j++
    } else if (a[i]! < b[j]!) i++
    else j++
  }
  return Int32Array.from(out)
}

/** How well an entry's senses match an English query. 0 = no match. */
/** The `count` most common entry ids (lowest cost), by one pass over cost levels: no comparison sort. */
function mostCommon(dictionary: Dictionary, ids: Int32Array, count: number): Int32Array {
  const costs = dictionary.data.cost
  const histogram = new Int32Array(128)
  for (const id of ids) histogram[costs.charCodeAt(id)]!++
  let threshold = 0
  let kept = 0
  while (threshold < 128 && kept + histogram[threshold]! <= count) kept += histogram[threshold++]!
  const out: number[] = []
  let atThreshold = count - kept
  for (const id of ids) {
    const level = costs.charCodeAt(id)
    if (level < threshold) out.push(id)
    else if (level === threshold && atThreshold > 0) {
      out.push(id)
      atThreshold--
    }
  }
  return Int32Array.from(out)
}

function meaningMatch(dictionary: Dictionary, id: number, query: string, tokens: readonly string[], partialLast: boolean, probe: string): number {
  const payload = payloadOf(dictionary, id)
  let best = 0
  const readings = payload.split(READING_SEPARATOR)
  for (let ri = 0; ri < readings.length; ri++) {
    const reading = readings[ri]!
    const senses = reading.slice(reading.indexOf(PINYIN_SEPARATOR) + 1).split(SENSE_SEPARATOR)
    for (let si = 0; si < senses.length; si++) {
      const raw = senses[si]!
      const sense = raw.indexOf('^') >= 0 ? unescapeNonAscii(raw) : raw
      const glosses = sense.split(';')
      let quality = 0
      for (let gi = 0; gi < glosses.length; gi++) {
        if (glosses[gi]!.toLowerCase().indexOf(probe) < 0) continue // cheap reject before normalising
        const gloss = normalGloss(glosses[gi]!)
        if (gloss.length === 0) continue
        let q = 0
        // A qualified gloss ("hello (when answering the phone)") is a narrower match.
        if (gloss === query) q = 40 - gi * 0.5 - (glosses[gi]!.includes('(') ? 4 : 0)
        else if (gloss.startsWith(query + ' ')) q = 24
        else if ((' ' + gloss + ' ').includes(' ' + query + ' ')) q = 16
        else if (partialLast) {
          const words = gloss.split(/[^a-z0-9]+/)
          const last = tokens[tokens.length - 1]!
          const all = tokens.slice(0, -1).every((token) => words.includes(token)) && words.some((word) => word.startsWith(last))
          if (all) q = words[0]?.startsWith(last) && words.length <= tokens.length + 1 ? 14 : 10
        }
        quality = Math.max(quality, q)
      }
      if (quality === 0) continue
      quality -= ri * 3 + si * 1.5
      for (const [pattern, weight] of OBSCURE) if (pattern.test(raw)) quality -= weight
      best = Math.max(best, quality)
    }
  }
  return best
}

// ---------------------------------------------------------------------------
// Chinese lookups over the packed headword strings

/** Headword length of an entry id without building the string. */
function wordLength(dictionary: Dictionary, id: number): number {
  const base = dictionary.data.base
  let length = 1
  while (length + 1 < base.length && base[length + 1]! <= id) length++
  return length
}

/** Entry ids of words longer than `prefix` that start with it, at most `cap`. */
function wordsStartingWith(dictionary: Dictionary, prefix: string, cap: number): number[] {
  const { words, base } = dictionary.data
  const out: number[] = []
  for (let length = prefix.length + 1; length < words.length && out.length < cap; length++) {
    const packed = words[length]!
    const count = packed.length / length
    let lo = 0
    let hi = count
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (packed.slice(mid * length, mid * length + prefix.length) < prefix) lo = mid + 1
      else hi = mid
    }
    for (let k = lo; k < count && out.length < cap; k++) {
      if (!packed.startsWith(prefix, k * length)) break
      out.push(base[length]! + k)
    }
  }
  return out
}

/** Entry ids of words that contain `text` but do not start with it, at most `cap`. */
function wordsContaining(dictionary: Dictionary, text: string, cap: number): number[] {
  const { words, base } = dictionary.data
  const out: number[] = []
  for (let length = text.length + 1; length < words.length && out.length < cap; length++) {
    const packed = words[length]!
    let at = packed.indexOf(text)
    while (at >= 0 && out.length < cap) {
      const k = Math.floor(at / length)
      const offset = at - k * length
      if (offset > 0 && offset + text.length <= length) out.push(base[length]! + k)
      at = packed.indexOf(text, at + 1)
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Search

interface Candidate {
  id: number
  score: number
  match: MatchKind
  /** Reading index that matched a sound query, -1 otherwise. */
  reading: number
}

const MATCHES: readonly MatchKind[] = ['word', 'meaning', 'sound', 'starts-with', 'contains', 'in-sentence']

/**
 * Best score per entry for one query, in typed arrays reused across queries so
 * a keystroke that touches thousands of readings allocates almost nothing.
 */
class Ranker {
  private readonly score: Float64Array
  private readonly match: Uint8Array
  private readonly reading: Int16Array
  private readonly seen: Uint8Array
  private touched: number[] = []

  constructor(size: number) {
    this.score = new Float64Array(size)
    this.match = new Uint8Array(size)
    this.reading = new Int16Array(size)
    this.seen = new Uint8Array(size)
  }

  get bytes(): number {
    return this.score.byteLength + this.match.byteLength + this.reading.byteLength + this.seen.byteLength
  }

  get size(): number {
    return this.touched.length
  }

  add(id: number, score: number, match: MatchKind, reading = -1): void {
    if (this.seen[id] === 0) {
      this.seen[id] = 1
      this.touched.push(id)
    } else if (this.score[id]! >= score) return
    this.score[id] = score
    this.match[id] = MATCHES.indexOf(match)
    this.reading[id] = reading
  }

  /** The `k` best candidates, best first (min-heap selection: no sort of the whole set). */
  top(k: number): Candidate[] {
    const heap: number[] = []
    const less = (a: number, b: number) => this.score[a]! < this.score[b]!
    for (const id of this.touched) {
      if (heap.length < k) {
        heap.push(id)
        let i = heap.length - 1
        while (i > 0) {
          const parent = (i - 1) >> 1
          if (!less(heap[i]!, heap[parent]!)) break
          ;[heap[i], heap[parent]] = [heap[parent]!, heap[i]!]
          i = parent
        }
      } else if (less(heap[0]!, id)) {
        heap[0] = id
        let i = 0
        for (;;) {
          const left = 2 * i + 1
          const right = left + 1
          let smallest = i
          if (left < heap.length && less(heap[left]!, heap[smallest]!)) smallest = left
          if (right < heap.length && less(heap[right]!, heap[smallest]!)) smallest = right
          if (smallest === i) break
          ;[heap[i], heap[smallest]] = [heap[smallest]!, heap[i]!]
          i = smallest
        }
      }
    }
    return heap
      .map((id) => ({ id, score: this.score[id]!, match: MATCHES[this.match[id]!]!, reading: this.reading[id]! }))
      .sort((a, b) => b.score - a.score)
  }

  reset(): void {
    for (const id of this.touched) this.seen[id] = 0
    this.touched = []
  }
}

declare function setTimeout(callback: () => void, ms: number): unknown

const defaultClock = (): number => {
  const perf = (globalThis as { performance?: { now(): number } }).performance
  return perf !== undefined ? perf.now() : Date.now()
}

const yieldToTimer = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** Strips punctuation and spaces for comparing Chinese text: "冰箱？" → "冰箱". */
export function compactChinese(text: string): string {
  return text.replace(/[\s，。！？、；：“”‘’（）《》〈〉【】…—～·,.!?;:'"()[\]{}<>~\-]/g, '')
}

export function createSearch(options: SearchOptions): Search {
  const { learning, storage } = options
  const dictionary = learning.dictionary
  const now = options.now ?? (() => Date.now())
  const sound = new SoundIndex(dictionary)
  const meaning = new MeaningIndex(dictionary)
  const heardCache = new Map<string, { heardCount: number; heard: HeardAt | null }>()
  const translations = new Map<string, Promise<TranslateResult>>()

  /** Latin queries need both indexes; Chinese queries use the packed headwords directly. */
  const ready = () => {
    if (!sound.done) sound.step(Infinity, defaultClock)
    if (!meaning.done) meaning.step(Infinity, defaultClock)
  }

  const homeBoost = (word: string): number => {
    const state = learning.getState(word)
    if (state !== 'new') return 6
    return learning.describeWord(word).heardCount > 0 ? 4 : 0
  }

  const ranker = new Ranker(dictionary.size)

  /** Returns true when some word answers the query whole (an exact meaning or an exact sound). */
  const searchLatin = (query: string, into: Ranker): boolean => {
    const trimmed = query.trim()
    const tokens = englishTokens(trimmed)
    const partialLast = /[a-z0-9]$/i.test(query) && tokens.length > 0
    let answered = false
    // English meanings.
    if (tokens.length > 0) {
      const typed = tokens.join(' ')
      const queries = [{ text: typed, tokens, partial: partialLast }]
      // "fridge" (and "fridg" while typing) also searches "refrigerator".
      for (const [word, formal] of Object.entries(SYNONYMS)) {
        if (word === typed || word === tokens.join('') || (partialLast && typed.length >= 3 && word.startsWith(typed))) {
          queries.push({ text: formal, tokens: englishTokens(formal), partial: false })
        }
      }
      for (const q of queries) {
        const content = q.tokens.filter((token) => !STOP_WORDS.has(token))
        const lookup = content.length > 0 ? content : q.tokens
        let ids: Int32Array | undefined
        for (let t = 0; t < lookup.length; t++) {
          const token = lookup[t]!
          const isLast = token === q.tokens[q.tokens.length - 1] && t === lookup.length - 1
          const list = isLast && q.partial && token.length >= 3 ? meaning.entriesWithPrefix(token) : meaning.entries(token)
          ids = ids === undefined ? list : intersect(ids, list)
          if (ids.length === 0) break
        }
        if (ids === undefined || ids.length === 0) continue
        const pool = ids.length > MEANING_CANDIDATES ? mostCommon(dictionary, ids, MEANING_CANDIDATES) : ids
        const normalQuery = normalGloss(q.text)
        const probe = q.tokens[q.tokens.length - 1]!
        for (const id of pool) {
          const quality = meaningMatch(dictionary, id, normalQuery, q.tokens, q.partial, probe)
          if (quality <= 0) continue
          if (quality >= 34) answered = true
          into.add(id, quality + commonness(dictionary, id) + hskBoost(dictionary, id), 'meaning', -1)
        }
      }
    }
    // Sound: pinyin or respelling.
    const parses = parseSound(query, sound.syllables)
    for (const parse of parses) {
      const segments = parse.segments
      const typedPinyin = segments.every((segment) => segment.how === 'pinyin')
      const partial = segments[segments.length - 1]!.partial
      sound.match(segments, (id, readingIndex, extra, toneScore) => {
        let quality = extra === 0 ? (partial ? 24 : 38) : Math.max(6, (partial ? 16 : 20) - 2 * extra)
        quality -= (parse.cost - segments.length) * 4 // respelling and forgiving spellings rank a little lower
        quality += toneScore - readingIndex * 8
        if (!typedPinyin && segments.some((segment) => segment.how === 'loose')) quality -= 4
        if (extra === 0 && !partial) answered = true
        into.add(id, quality + commonness(dictionary, id) + hskBoost(dictionary, id), 'sound', readingIndex)
      })
    }
    return answered
  }

  const searchChinese = (query: string, into: Ranker): { sentence: string | null } => {
    const text = compactChinese(query)
    if (text.length === 0) return { sentence: null }
    const exact = dictionary.idOf(text)
    if (exact >= 0) {
      into.add(exact, 200, 'word', -1)
      for (const id of wordsStartingWith(dictionary, text, 400)) into.add(id, 30 + commonness(dictionary, id) + hskBoost(dictionary, id) - (wordLength(dictionary, id) - text.length), 'starts-with', -1)
      for (const id of wordsContaining(dictionary, text, 400)) into.add(id, 20 + commonness(dictionary, id) + hskBoost(dictionary, id) - (wordLength(dictionary, id) - text.length), 'contains', -1)
      return { sentence: null }
    }
    // Not one dictionary word: a phrase or sentence. Its words, in order.
    const words = learning.view(query).filter((token) => token.kind === 'word' || token.kind === 'unknown')
    if (words.length <= 1) {
      for (const id of wordsStartingWith(dictionary, text, 400)) into.add(id, 30 + commonness(dictionary, id) + hskBoost(dictionary, id) - (wordLength(dictionary, id) - text.length), 'starts-with', -1)
      if (into.size === 0) for (const id of wordsContaining(dictionary, text, 400)) into.add(id, 20 + commonness(dictionary, id), 'contains', -1)
      if (words.length === 0 || into.size > 0) return { sentence: null }
    }
    words.forEach((word, index) => {
      if (word.entryId >= 0) into.add(word.entryId, 150 - index, 'in-sentence', -1)
    })
    return { sentence: query.trim() }
  }

  const heardAt = (text: string, kind: 'word' | 'phrase'): HeardAt | null => {
    if (kind === 'word') {
      const heardCount = learning.describeWord(text).heardCount
      if (heardCount === 0) return null
      const cached = heardCache.get(text)
      if (cached !== undefined && cached.heardCount === heardCount) return cached.heard
      const utterances = learning.log.byWord(text)
      const latest = utterances[utterances.length - 1]
      const heard = latest === undefined ? null : { speaker: latest.speaker, time: latest.time, utteranceId: latest.id, count: utterances.length }
      if (heardCache.size > 512) heardCache.clear()
      heardCache.set(text, { heardCount, heard })
      return heard
    }
    // A phrase: look through the utterances of its least-heard word.
    const compact = compactChinese(text)
    const words = learning.view(text).filter((token) => token.learnable)
    if (words.length === 0) return null
    let rarest = words[0]!.text
    let fewest = Infinity
    for (const word of words) {
      const count = learning.describeWord(word.text).heardCount
      if (count < fewest) {
        fewest = count
        rarest = word.text
      }
    }
    if (fewest === 0) return null
    const matches = learning.log.byWord(rarest).filter((utterance) => compactChinese(utterance.text).includes(compact))
    const latest = matches[matches.length - 1]
    return latest === undefined ? null : { speaker: latest.speaker, time: latest.time, utteranceId: latest.id, count: matches.length }
  }

  const wordResult = (candidate: Candidate): SearchResult => {
    const entry = dictionary.entry(candidate.id)
    const word = entry.word
    const views = learning.view(word)
    const readingIndex = candidate.reading >= 0 ? candidate.reading : -1
    const chosen = readingIndex > 0 ? entry.readings[readingIndex] : undefined
    let readings: SyllableReading[]
    let pinyin: string
    let respelling: string
    let meaningText: string
    if (chosen !== undefined && (views.length !== 1 || views[0]!.numbered !== chosen.numbered)) {
      // The owner typed a reading other than the default (行 háng): show that one.
      readings = parseNumbered(chosen.numbered).map((syllable) => ({ pinyin: markSyllable(syllable.base, syllable.tone), respelling: respellSyllable(syllable.base), tone: syllable.tone }))
      pinyin = readings.map((reading) => reading.pinyin).join('')
      respelling = readings.map((reading) => reading.respelling).join('-')
      meaningText = shortGloss(chosen.senses[0] ?? '')
    } else {
      readings = views.flatMap((view) => view.readings)
      pinyin = views.map((view) => view.pinyin).filter((part) => part.length > 0).join(' ')
      respelling = views.map((view) => view.respelling).filter((part) => part.length > 0).join(' ')
      meaningText = views.length === 1 && views[0]!.gloss.length > 0 ? views[0]!.gloss : entry.gloss
    }
    return {
      kind: 'word',
      text: word,
      readings,
      pinyin,
      respelling,
      meaning: meaningText,
      state: entry.particle ? null : learning.getState(word),
      saved: learning.isSaved(word),
      heard: heardAt(word, 'word'),
      match: candidate.match,
      entryId: candidate.id,
      hsk: entry.hsk,
    }
  }

  const phraseResult = (text: string): SearchResult => {
    const views = learning.view(text)
    return {
      kind: 'phrase',
      text,
      readings: views.flatMap((view) => view.readings),
      pinyin: views.map((view) => view.pinyin).filter((part) => part.length > 0).join(' '),
      respelling: views.map((view) => view.respelling).filter((part) => part.length > 0).join(' '),
      meaning: learning.phraseMeaning(text).meaning,
      state: null,
      saved: learning.isSaved(text),
      heard: heardAt(text, 'phrase'),
      match: 'word',
      entryId: -1,
      hsk: 0,
    }
  }

  const readRecent = (): RecentSearch[] => {
    const raw = storage.getString(RECENT_KEY)
    if (raw === undefined) return []
    try {
      const parsed = JSON.parse(raw) as unknown
      return Array.isArray(parsed) ? (parsed as RecentSearch[]).filter((item) => typeof item?.query === 'string' && typeof item.time === 'number') : []
    } catch {
      return []
    }
  }
  const writeRecent = (items: readonly RecentSearch[]) => {
    if (items.length === 0) storage.remove(RECENT_KEY)
    else storage.set(RECENT_KEY, JSON.stringify(items))
  }
  const sameQuery = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

  const save = (text: string) => {
    const trimmed = text.trim()
    const id = dictionary.idOf(trimmed)
    if (id >= 0 && !dictionary.isParticle(id)) learning.practise(trimmed)
    else {
      learning.savePhrase(trimmed)
      // Stores Gemini's literal and real meaning, usage and replies in the phrase bank; offline it changes nothing.
      void learning.enrichPhrases([trimmed])
    }
  }

  return {
    search(query, searchOptions = {}) {
      const limit = searchOptions.limit ?? DEFAULT_LIMIT
      if (query.trim().length === 0) return { query, mode: 'empty', results: [], offerTranslation: false }
      const candidates = ranker
      candidates.reset()
      let sentence: string | null = null
      let offerTranslation: boolean
      let mode: SearchResponse['mode']
      if (hasHan(query)) {
        mode = 'chinese'
        sentence = searchChinese(query, candidates).sentence
        offerTranslation = sentence !== null || candidates.size === 0
      } else {
        mode = 'latin'
        ready()
        const answered = searchLatin(query, candidates)
        // Three or more English words read as a sentence even when a dictionary gloss matches part of it.
        offerTranslation = !answered || query.trim().split(/\s+/).length >= 3
      }
      // Cheap scores first; then penalties and home boosts for the best few.
      const ranked = candidates.top(Math.max(REFINE, limit + 10)).filter((candidate) => hasHan(dictionary.wordOf(candidate.id))) // drops "3Q", "AA"
      candidates.reset()
      for (const candidate of ranked) {
        if (candidate.match === 'word' || candidate.match === 'in-sentence') continue
        candidate.score -= obscurity(dictionary, candidate.id)
        candidate.score += homeBoost(dictionary.wordOf(candidate.id))
      }
      ranked.sort((a, b) => b.score - a.score || dictionary.cost(a.id) - dictionary.cost(b.id))
      const results: SearchResult[] = []
      if (sentence !== null) results.push(phraseResult(sentence))
      for (const candidate of ranked) {
        if (results.length >= limit) break
        results.push(wordResult(candidate))
      }
      return { query, mode, results, offerTranslation }
    },

    async warmUp(yieldTo = yieldToTimer, sliceMs = 8) {
      while (!sound.done) {
        sound.step(defaultClock() + sliceMs, defaultClock)
        if (!sound.done) await yieldTo()
      }
      while (!meaning.done) {
        meaning.step(defaultClock() + sliceMs, defaultClock)
        if (!meaning.done) await yieldTo()
      }
    },

    translate(text) {
      const source = text.trim()
      const apiKey = options.gemini?.apiKey?.()?.trim()
      if (source.length === 0 || apiKey === undefined || apiKey.length === 0) return Promise.resolve({ status: 'needs-connection', reason: 'no-key' })
      const cached = translations.get(source)
      if (cached !== undefined) return cached.then((result) => (result.status === 'ok' ? { status: 'ok', phrase: { ...result.phrase, saved: learning.isSaved(result.phrase.chinese) } } : result))
      const gemini: GeminiOptions = { ...options.gemini, apiKey }
      const pending = translateWithGemini(source, gemini, learning).then((result) => {
        if (result.status !== 'ok') translations.delete(source) // retry next time
        return result
      })
      if (translations.size > 64) translations.clear()
      translations.set(source, pending)
      return pending
    },

    save,
    unsave(text) {
      const trimmed = text.trim()
      const id = dictionary.idOf(trimmed)
      if (id >= 0 && !dictionary.isParticle(id)) learning.stopPractising(trimmed)
      else learning.unsavePhrase(trimmed)
    },
    isSaved: (text) => learning.isSaved(text.trim()),

    recent: readRecent,
    remember(query) {
      const trimmed = query.trim()
      if (trimmed.length === 0) return
      const items = [{ query: trimmed, time: now() }, ...readRecent().filter((item) => !sameQuery(item.query, trimmed))].slice(0, RECENT_LIMIT)
      writeRecent(items)
    },
    forget(query) {
      writeRecent(readRecent().filter((item) => !sameQuery(item.query, query)))
    },
    clearRecent: () => writeRecent([]),

    stats: () => ({
      soundBuildMs: sound.done ? sound.buildMs : null,
      meaningBuildMs: meaning.done ? meaning.buildMs : null,
      typedArrayBytes: sound.bytes + meaning.bytes + ranker.bytes,
      meaningTokens: meaning.tokenCount,
      soundReadings: sound.readCount,
    }),
  }
}

// ---------------------------------------------------------------------------
// Gemini translation

const TRANSLATE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    chinese: { type: 'STRING' },
    literal: { type: 'STRING' },
    meaning: { type: 'STRING' },
    usage: { type: 'STRING' },
  },
  required: ['chinese', 'literal', 'meaning', 'usage'],
}

function translatePrompt(source: string, direction: 'en-zh' | 'zh-en'): string {
  const common = [
    '- literal: a word-by-word English rendering of the Chinese (你好 → "you good").',
    '- meaning: what the Chinese actually means, in natural English (你好 → "hello").',
    '- usage: one short sentence on when people say it.',
  ]
  return direction === 'en-zh'
    ? [
        'You help an English speaker talk with the Chinese roommates they live with.',
        'Say the following in natural, everyday spoken Mandarin, the way a young person in mainland China would say it at home. Simplified characters, no pinyin.',
        '- chinese: the Mandarin.',
        ...common,
        `English: ${source}`,
      ].join('\n')
    : [
        'You help an English speaker learn the Mandarin their Chinese roommates use at home.',
        '- chinese: copy the Chinese below exactly.',
        ...common,
        `Chinese: ${source}`,
      ].join('\n')
}

async function translateWithGemini(source: string, gemini: GeminiOptions, learning: SearchLearning): Promise<TranslateResult> {
  const direction = hasHan(source) ? 'zh-en' : 'en-zh'
  const reply = (await generateJson(translatePrompt(source, direction), TRANSLATE_SCHEMA, gemini)) as Record<string, unknown> | undefined
  const field = (name: string) => (typeof reply?.[name] === 'string' ? (reply[name] as string).trim() : '')
  const chinese = direction === 'zh-en' ? source : field('chinese')
  const meaningText = field('meaning')
  if (reply === undefined || chinese.length === 0 || !hasHan(chinese) || meaningText.length === 0) return { status: 'needs-connection', reason: 'offline' }
  const words = learning.view(chinese)
  return {
    status: 'ok',
    phrase: {
      direction,
      source,
      chinese,
      literal: field('literal'),
      meaning: meaningText,
      usage: field('usage'),
      words,
      readings: words.flatMap((word) => word.readings),
      pinyin: words.map((word) => word.pinyin).filter((part) => part.length > 0).join(' '),
      respelling: words.map((word) => word.respelling).filter((part) => part.length > 0).join(' '),
      saved: learning.isSaved(chinese),
    },
  }
}
