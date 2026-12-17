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
import { B64_VALUE, PINYIN_SEPARATOR, READING_SEPARATOR, SENSE_SEPARATOR, decodeFixed, decodeOffset, unescapeNonAscii, type PackedSearch } from './dict/format'
import { ENTRY_WIDTH, OBSCURE, OFFSET_WIDTH, TONES, decodePrior } from './dict/search-data'
import { requestJson, type GeminiOptions } from './gemini'
import type { WordState } from './knowledge'
import type { WordView } from './live'
import { markSyllable, parseNumbered, type Tone } from './pinyin'
import { respellSyllable } from './respell'
import type { KnownPhraseMeaning } from './phrases'
import type { KeyValueStorage } from './storage'
import { isVulgar } from './sense'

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

/** What search needs from the learning core. A `LearningCore` is one. */
export type SearchLearning = Pick<
  LearningCore,
  'dictionary' | 'view' | 'getState' | 'describeWord' | 'practise' | 'stopPractising' | 'savePhrase' | 'unsavePhrase' | 'phraseMeaning' | 'enrichPhrases' | 'log' | 'isSaved'
>

export interface SearchOptions {
  readonly learning: SearchLearning
  /** Where recent searches live (the learning store is fine; keys start with `q/`). */
  readonly storage: KeyValueStorage
  /** Gemini settings for `translate`; `apiKey` is read on every call. */
  readonly gemini?: Omit<GeminiOptions, 'apiKey'> & { readonly apiKey?: () => string | undefined }
  readonly now?: () => number
}

export interface IndexStats {
  /** Always 0: the indexes ship in the dictionary asset. Kept so existing callers compile. */
  readonly soundBuildMs: number | null
  /** Always 0, as `soundBuildMs`. */
  readonly meaningBuildMs: number | null
  /** Bytes of typed arrays: the per-query score table and the sound groups decoded so far (the packed strings not counted). */
  readonly typedArrayBytes: number
  readonly meaningTokens: number
  readonly soundReadings: number
}

export interface Search {
  /** Ranked results for one keystroke's worth of input. Synchronous; never touches the network. */
  search(query: string, options?: { limit?: number }): SearchResponse
  /** Resolves at once: the indexes ship in the dictionary asset. Kept so existing callers compile. */
  warmUp(yieldTo?: () => Promise<void>, sliceMs?: number): Promise<void>
  /** English → natural spoken Mandarin, or Mandarin → English, via Gemini. Never rejects. */
  translate(text: string): Promise<TranslateResult>
  /**
   * Saves a word (review deck) or phrase (phrase bank + review deck). Pass the
   * meanings of a translated phrase (`translate`'s literal, meaning, usage) so
   * they are stored as they are, with no second Gemini request.
   */
  save(text: string, meaning?: KnownPhraseMeaning): void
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
/** A meaning match at least this good answers the query whole ("to eat" for "eat"). */
const EXACT_MEANING = 34
/** Sound match quality for exactly the typed syllables. */
const SOUND_EXACT = 38
/** The last typed syllable is only the start of one. */
const STILL_TYPING = 6
/** Per syllable the word has beyond those typed (about e^-1 in frequency terms). */
const EXTRA_SYLLABLE = 1
const EXTRA_SYLLABLE_AFTER_TONE = 6
/** Per sense before the matched one: a word's frequency mostly belongs to its first sense. */
const LATER_SENSE = 3
/** Toneless sound matches step back when the query is an English word some gloss answers exactly. */
const ENGLISH_FIRST = 10
/** English words skipped when a sentence is looked up word by word. */
const SENTENCE_GLUE = new Set(['a', 'an', 'the', 'is', 'are', 'am', 'was', 'be', 'to', 'of', 'it', 'do', 'does', 'i', 'you', 'my', 'your', 'and', 'or', 'in', 'on', 'at', 'for', 'me', 'we', 'us', 'please'])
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

/** Words separated by spaces, as the owner typed them. */
const spacedWords = (text: string) => text.trim().split(/\s+/).filter((word) => word.length > 0)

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

/**
 * Senses that answer an English word only as a joke or a slang loan (round 9 fixes, council A5): 三克油 "thank you
 * (humorous phonetic rendering…)". Not "(loanword)": 咖啡 "(loanword) coffee" and 饭 "(loanword) fan" are the answers.
 */
const JOKE_SENSE: readonly (readonly [RegExp, number])[] = [
  [/\bhumorous\b/i, 20],
  [/\((internet )?slang\)/i, 6],
]
/** A vulgar word, whatever sense the query matched (奶子 "(coll.) milk" is first a word for breasts): `demotion`. */
const VULGAR_SEARCH = /\bboob(y|ies|s)?\b/i
/** A cheap first look at the packed entry before the full vulgar test. */
const VULGAR_PAYLOAD = /vulgar|taboo|boob|fuck|cunt|twat|wank|dick|pussy|shit|bitch|asshole|slut|whore|schlong/i
const DEMOTE_VULGAR = 12
/** Another form of a commoner character with the same sound and sense: 靣 and 麫 for 面, 稲 for 稻, 闗 and 関 for 关. */
const DEMOTE_VARIANT = 14
/** A character with no HSK level and almost never seen (湩 "milk", 溍 "water"). */
const DEMOTE_RARE = 10
/** A character this rare (cost, −ln p) with no HSK level is one nobody types for its meaning. */
const RARE_COST = 15

/** Commonness plus the packed search prior (HSK level, minus obscurity for variants, archaic words, surnames and names). */
const standing = (dictionary: Dictionary, id: number) => commonness(dictionary, id) + decodePrior(dictionary.data.search.prior, id)

// ---------------------------------------------------------------------------
// Sound index: every reading of every entry as a sequence of syllable ids.

/** Syllables the owner can type. Interjections and erhua are left out of query parsing. */
const NOT_TYPED = new Set(['m', 'n', 'ng', 'hm', 'hng', 'r', 'ê'])

interface SyllableTable {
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

/** Typed spellings of the packed syllables. Respellings come from `respell.ts` now, so a new scheme needs no rebuild. */
function buildSyllables(names: readonly string[]): SyllableTable {
  const pinyin = new Map<string, number[]>()
  const pinyinPrefix = new Map<string, number[]>()
  const respelling = new Map<string, number[]>()
  const respellingPrefix = new Map<string, number[]>()
  const looseMap = new Map<string, number[]>()
  names.forEach((name, id) => {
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
  return { pinyin, pinyinPrefix, respelling, respellingPrefix, loose: looseMap }
}

/** The readings that start with one syllable, decoded from the packed string on first use. */
interface SoundGroup {
  readonly entry: Int32Array
  readonly reading: Uint8Array
  readonly length: Uint8Array
  /** Start of each reading's syllable codes in `codes`. */
  readonly at: Int32Array
  /** Syllable id × TONES + tone. */
  readonly codes: Uint16Array
}

/**
 * Every reading of every entry as syllables, from the packed dictionary. A
 * first-syllable group is decoded into typed arrays the first time a query
 * touches it and kept: nothing is built at launch, and typing a word letter by
 * letter reuses the same few groups (Hermes reads typed arrays far faster than
 * it calls charCodeAt).
 */
class SoundIndex {
  readonly syllables: SyllableTable
  readonly readCount: number
  private readonly sound: string
  private readonly start: string
  private readonly groups: (SoundGroup | undefined)[] = []
  decodedBytes = 0

  constructor(dictionary: Dictionary) {
    const packed = dictionary.data.search
    this.syllables = buildSyllables(packed.syllables.split(' '))
    this.sound = packed.sound
    this.start = packed.soundStart
    this.readCount = packed.soundReadings
  }

  private group(first: number): SoundGroup {
    const cached = this.groups[first]
    if (cached !== undefined) return cached
    const sound = this.sound
    const V = B64_VALUE
    const begin = decodeFixed(this.start, first * OFFSET_WIDTH, OFFSET_WIDTH)
    const end = decodeFixed(this.start, (first + 1) * OFFSET_WIDTH, OFFSET_WIDTH)
    // Record: entry (3), reading index (1), syllable count (1), syllables (2 each).
    let count = 0
    let syllableCount = 0
    for (let pos = begin; pos < end; ) {
      const length = V[sound.charCodeAt(pos + 4)]!
      count++
      syllableCount += length
      pos += 5 + length * 2
    }
    const group: SoundGroup = {
      entry: new Int32Array(count),
      reading: new Uint8Array(count),
      length: new Uint8Array(count),
      at: new Int32Array(count),
      codes: new Uint16Array(syllableCount),
    }
    let r = 0
    let c = 0
    for (let pos = begin; pos < end; r++) {
      group.entry[r] = (V[sound.charCodeAt(pos)]! * 64 + V[sound.charCodeAt(pos + 1)]!) * 64 + V[sound.charCodeAt(pos + 2)]!
      group.reading[r] = V[sound.charCodeAt(pos + 3)]!
      const length = V[sound.charCodeAt(pos + 4)]!
      group.length[r] = length
      group.at[r] = c
      for (let k = 0; k < length; k++) group.codes[c++] = V[sound.charCodeAt(pos + 5 + k * 2)]! * 64 + V[sound.charCodeAt(pos + 6 + k * 2)]!
      pos += 5 + length * 2
    }
    this.decodedBytes += count * 13 + syllableCount * 2
    this.groups[first] = group
    return group
  }

  /** Readings whose syllables start with the parsed query. Calls `hit` once per matching reading. */
  match(segments: readonly Segment[], hit: (entry: number, readingIndex: number, extraSyllables: number, toneScore: number) => void): void {
    const wanted = segments.length
    for (const first of segments[0]!.ids) {
      const { entry, reading, length, at, codes } = this.group(first)
      for (let r = 0; r < entry.length; r++) {
        const size = length[r]!
        if (size < wanted) continue
        const base = at[r]!
        let ok = true
        let toneScore = 0
        for (let j = 0; j < wanted; j++) {
          const segment = segments[j]!
          const code = codes[base + j]!
          if (j > 0 && !segment.ids.includes((code / TONES) | 0)) {
            ok = false
            break
          }
          if (segment.tone !== 0) {
            const actual = code % TONES
            toneScore += actual === segment.tone || (segment.tone === 5 && actual === 0) ? 2 : -6
          }
        }
        if (ok) hit(entry[r]!, reading[r]!, size - wanted, toneScore)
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

/** English gloss token → entry ids, read in place from the packed dictionary. */
class MeaningIndex {
  readonly tokenCount: number
  private readonly packed: PackedSearch

  constructor(dictionary: Dictionary) {
    this.packed = dictionary.data.search
    this.tokenCount = this.packed.tokenStart.length / OFFSET_WIDTH - 1
  }

  /** Token positions already looked up: a query is typed a letter at a time, so the same prefixes repeat. */
  private readonly bounds = new Map<string, number>()

  private offset(index: number): number {
    const start = this.packed.tokenStart
    const V = B64_VALUE
    const p = index * 4
    return ((V[start.charCodeAt(p)]! * 64 + V[start.charCodeAt(p + 1)]!) * 64 + V[start.charCodeAt(p + 2)]!) * 64 + V[start.charCodeAt(p + 3)]!
  }

  private token(index: number): string {
    return this.packed.tokens.slice(this.offset(index), this.offset(index + 1) - 1)
  }

  /** Index of the first token ≥ `text` in sort order. */
  private lowerBound(text: string): number {
    const known = this.bounds.get(text)
    if (known !== undefined) return known
    let lo = 0
    let hi = this.tokenCount
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (this.token(mid) < text) lo = mid + 1
      else hi = mid
    }
    if (this.bounds.size > 2048) this.bounds.clear()
    this.bounds.set(text, lo)
    return lo
  }

  private posting(index: number, into: number[]): void {
    const { postings, postingStart } = this.packed
    const V = B64_VALUE
    const from = decodeFixed(postingStart, index * OFFSET_WIDTH, OFFSET_WIDTH) * ENTRY_WIDTH
    const to = decodeFixed(postingStart, (index + 1) * OFFSET_WIDTH, OFFSET_WIDTH) * ENTRY_WIDTH
    for (let p = from; p < to; p += 3) into.push((V[postings.charCodeAt(p)]! * 64 + V[postings.charCodeAt(p + 1)]!) * 64 + V[postings.charCodeAt(p + 2)]!)
  }

  /** Sorted entry ids whose senses contain the token. */
  entries(token: string): Int32Array {
    const index = this.lowerBound(token)
    if (index >= this.tokenCount || this.token(index) !== token) return new Int32Array(0)
    const out: number[] = []
    this.posting(index, out)
    return Int32Array.from(out)
  }

  /** Sorted entry ids whose senses contain a token starting with `prefix` (at most `maxTokens` tokens, shortest first). */
  entriesWithPrefix(prefix: string, maxTokens = 48): Int32Array {
    const matches: { index: number; length: number }[] = []
    for (let k = this.lowerBound(prefix); k < this.tokenCount; k++) {
      const text = this.token(k)
      if (!text.startsWith(prefix)) break
      matches.push({ index: k, length: text.length })
    }
    if (matches.length > maxTokens) {
      matches.sort((a, b) => a.length - b.length)
      matches.length = maxTokens
    }
    const ids: number[] = []
    for (const match of matches) this.posting(match.index, ids)
    return Int32Array.from(new Set(ids)).sort()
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
        // Round 9 fixes (council A5): the same thing said whole or named more closely is the answer too: 对不起 "I'm
        // sorry" for "sorry", 牛奶 "cow's milk" for "milk"; and a bracket that names the query is the sense meant: 辣
        // "hot (spicy)" for "spicy".
        else if (gloss.replace(/^(i'm|i am|it's|it is) /, '') === query || new RegExp(`^[a-z]+'s ${query.replace(/[^a-z0-9 ]/g, '')}$`).test(gloss)) q = 39 - gi * 0.5
        else if (/\(([^)]*)\)/.exec(glosses[gi]!.toLowerCase())?.[1]?.trim() === query) q = 34 - gi * 0.5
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
      quality -= ri * 3 + si * LATER_SENSE
      for (const [pattern, weight] of OBSCURE) if (pattern.test(raw)) quality -= weight
      for (const [pattern, weight] of JOKE_SENSE) if (pattern.test(raw)) quality -= weight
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

  const homeBoost = (word: string): number => {
    const state = learning.getState(word)
    if (state !== 'new') return 6
    return learning.describeWord(word).heardCount > 0 ? 4 : 0
  }

  const ranker = new Ranker(dictionary.size)

  /**
   * How far a word steps back whatever matched it (round 9 fixes, council A5): a vulgar word, a character that is
   * another form of a commoner one with the same sound and sense (CC-CEDICT's variants and Japanese forms; the
   * dictionary build keeps their sense but not the "variant of" note), and a character with no HSK level that is almost
   * never seen. Worked out once per word, on first need.
   */
  const demotions = new Map<number, number>()
  const prior = (id: number) => decodePrior(dictionary.data.search.prior, id)
  /** A character's first reading and first sense, read from the packed entry without building it: "mian4|noodles". */
  const firstSense = (id: number): string => {
    const payload = payloadOf(dictionary, id)
    const cut = payload.indexOf(READING_SEPARATOR)
    const reading = cut < 0 ? payload : payload.slice(0, cut)
    const split = reading.indexOf(PINYIN_SEPARATOR)
    const senses = reading.slice(split + 1)
    const end = senses.indexOf(SENSE_SEPARATOR)
    const sense = end < 0 ? senses : senses.slice(0, end)
    return `${reading.slice(0, split).toLowerCase()}|${sense.indexOf('^') >= 0 ? unescapeNonAscii(sense) : sense}`
  }
  /** Characters HSK words are written with (search prior above 0), by first reading and sense; built on first need. */
  let standard: Map<string, number> | undefined
  const standardFor = (key: string): number | undefined => {
    if (standard === undefined) {
      standard = new Map()
      const singles = dictionary.data.base[2] ?? dictionary.size
      for (let id = 0; id < singles; id++) {
        if (prior(id) <= 0) continue
        const at = firstSense(id)
        const held = standard.get(at)
        if (held === undefined || prior(id) > prior(held) || (prior(id) === prior(held) && dictionary.cost(id) < dictionary.cost(held))) standard.set(at, id)
      }
    }
    return standard.get(key)
  }
  const demotion = (id: number): number => {
    const known = demotions.get(id)
    if (known !== undefined) return known
    let down = 0
    const payload = payloadOf(dictionary, id)
    if (VULGAR_PAYLOAD.test(payload) && dictionary.entry(id).readings.some((reading) => reading.senses.some((sense) => isVulgar(sense) || VULGAR_SEARCH.test(sense)))) down = DEMOTE_VULGAR
    if (wordLength(dictionary, id) === 1 && prior(id) <= 0) {
      // Another form of a character HSK words are written with: same sound, same first sense (稲 for 稻, 靣 for 面).
      const other = standardFor(firstSense(id))
      if (other !== undefined && other !== id) down = Math.max(down, DEMOTE_VARIANT)
      else if (dictionary.cost(id) >= RARE_COST) down = Math.max(down, DEMOTE_RARE)
    }
    demotions.set(id, down)
    return down
  }

  /** Returns true when some word answers the query whole (an exact meaning or an exact sound). */
  const searchLatin = (query: string, into: Ranker): boolean => {
    const trimmed = query.trim()
    const tokens = englishTokens(trimmed)
    const partialLast = /[a-z0-9]$/i.test(query) && tokens.length > 0
    let answered = false
    let englishAnswered = false
    // English meanings.
    if (tokens.length > 0) {
      const typed = tokens.join(' ')
      const queries = [{ text: typed, tokens, partial: partialLast }]
      // "shoes" also searches "shoe" (round 9 fixes, council A5): CC-CEDICT names most things in the singular.
      const last = tokens[tokens.length - 1]!
      const singular = last.length > 3 && last.endsWith('s') && !last.endsWith('ss') ? last.replace(/ies$/, 'y').replace(/(ch|sh|x|s)es$/, '$1').replace(/s$/, '') : undefined
      if (singular !== undefined && singular !== last) queries.push({ text: [...tokens.slice(0, -1), singular].join(' '), tokens: [...tokens.slice(0, -1), singular], partial: false })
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
          if (quality >= EXACT_MEANING) englishAnswered = true
          into.add(id, quality + standing(dictionary, id) - demotion(id), 'meaning', -1)
        }
      }
    }
    // Sound: pinyin or respelling.
    const parses = parseSound(query, sound.syllables)
    for (const parse of parses) {
      const segments = parse.segments
      const typedPinyin = segments.every((segment) => segment.how === 'pinyin')
      const partial = segments[segments.length - 1]!.partial
      const toned = segments.some((segment) => segment.tone !== 0)
      // A tone typed on the last syllable ("lu:4") says the owner meant that syllable to end the word.
      const extraCost = segments[segments.length - 1]!.tone !== 0 ? EXTRA_SYLLABLE_AFTER_TONE : EXTRA_SYLLABLE
      sound.match(segments, (id, readingIndex, extra, toneScore) => {
        // Frequency decides between the typed syllables and longer words that start with them:
        // "sheeyeh" is 谢谢 before 写, because 谢谢 is said more often.
        let quality = SOUND_EXACT - (partial ? STILL_TYPING : 0) - extraCost * extra
        quality -= (parse.cost - segments.length) * 4 // respelling and forgiving spellings rank a little lower
        quality += toneScore - readingIndex * 8
        if (!typedPinyin && segments.some((segment) => segment.how === 'loose')) quality -= 4
        // A real English word that a gloss answers exactly ("fan", "he") means the English first.
        if (englishAnswered && !toned) quality -= ENGLISH_FIRST
        if (extra === 0 && !partial) answered = true
        into.add(id, quality + standing(dictionary, id) - demotion(id), 'sound', readingIndex)
      })
    }
    return answered || englishAnswered
  }

  /**
   * An English sentence the dictionary cannot answer whole: the best word for
   * each content word, in sentence order ("where is the charger" → 哪里, 充电器).
   */
  const sentenceWords = (query: string, scratch: Ranker): Candidate[] => {
    const out: Candidate[] = []
    const seen = new Set<number>()
    const words = englishTokens(query).filter((word) => word.length > 1 && !SENTENCE_GLUE.has(word))
    words.forEach((word, index) => {
      scratch.reset()
      searchLatin(word + ' ', scratch) // trailing space: the word is complete, not a prefix
      const best = scratch.top(1)[0]
      scratch.reset()
      if (best === undefined || seen.has(best.id) || !hasHan(dictionary.wordOf(best.id))) return
      seen.add(best.id)
      out.push({ id: best.id, score: 150 - index, match: 'in-sentence', reading: best.reading })
    })
    return out
  }

  const searchChinese = (query: string, into: Ranker): { sentence: string | null } => {
    const text = compactChinese(query)
    if (text.length === 0) return { sentence: null }
    const exact = dictionary.idOf(text)
    if (exact >= 0) {
      into.add(exact, 200, 'word', -1)
      for (const id of wordsStartingWith(dictionary, text, 400)) into.add(id, 30 + standing(dictionary, id) - (wordLength(dictionary, id) - text.length), 'starts-with', -1)
      for (const id of wordsContaining(dictionary, text, 400)) into.add(id, 20 + standing(dictionary, id) - (wordLength(dictionary, id) - text.length), 'contains', -1)
      return { sentence: null }
    }
    // Not one dictionary word: a phrase or sentence. Its words, in order.
    const words = learning.view(query).filter((token) => token.kind === 'word' || token.kind === 'unknown')
    if (words.length <= 1) {
      for (const id of wordsStartingWith(dictionary, text, 400)) into.add(id, 30 + standing(dictionary, id) - (wordLength(dictionary, id) - text.length), 'starts-with', -1)
      if (into.size === 0) for (const id of wordsContaining(dictionary, text, 400)) into.add(id, 20 + standing(dictionary, id), 'contains', -1)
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

  const save = (text: string, meaning?: KnownPhraseMeaning) => {
    const trimmed = text.trim()
    const id = dictionary.idOf(trimmed)
    if (id >= 0 && !dictionary.isParticle(id)) learning.practise(trimmed)
    else if (meaning !== undefined) learning.savePhrase(trimmed, meaning)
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
        const answered = searchLatin(query, candidates)
        // Three or more English words read as a sentence even when a dictionary gloss matches part of it.
        offerTranslation = !answered || spacedWords(query).length >= 3
      }
      // Cheap scores first; then home boosts for the best few.
      let ranked = candidates.top(Math.max(REFINE, limit + 10)).filter((candidate) => hasHan(dictionary.wordOf(candidate.id))) // drops "3Q", "AA"
      candidates.reset()
      for (const candidate of ranked) {
        if (candidate.match === 'word' || candidate.match === 'in-sentence') continue
        candidate.score += homeBoost(dictionary.wordOf(candidate.id))
      }
      ranked.sort((a, b) => b.score - a.score || dictionary.cost(a.id) - dictionary.cost(b.id))
      // An English sentence: the words it is made of come first, then whatever matched it whole.
      if (mode === 'latin' && offerTranslation && spacedWords(query).length >= 2 && /^[a-z\s'?!.,]+$/i.test(query)) {
        const words = sentenceWords(query, candidates)
        const inSentence = new Set(words.map((word) => word.id))
        ranked = [...words, ...ranked.filter((candidate) => !inSentence.has(candidate.id))]
      }
      const results: SearchResult[] = []
      if (sentence !== null) results.push(phraseResult(sentence))
      for (const candidate of ranked) {
        if (results.length >= limit) break
        results.push(wordResult(candidate))
      }
      return { query, mode, results, offerTranslation }
    },

    // The indexes ship inside the dictionary asset; there is nothing left to build.
    warmUp: () => Promise.resolve(),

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
      soundBuildMs: 0,
      meaningBuildMs: 0,
      typedArrayBytes: ranker.bytes + sound.decodedBytes,
      meaningTokens: meaning.tokenCount,
      soundReadings: sound.readCount,
    }),
  }
}

// ---------------------------------------------------------------------------
// Gemini translation

const TRANSLATE_SCHEMA = {
  type: 'object',
  properties: {
    chinese: { type: 'string' },
    literal: { type: 'string' },
    meaning: { type: 'string' },
    usage: { type: 'string' },
  },
  required: ['chinese', 'literal', 'meaning', 'usage'],
}

function translatePrompt(source: string, direction: 'en-zh' | 'zh-en'): string {
  const common = [
    '- literal: the Chinese glossed word by word, in Chinese word order, plain English words with no explanation (你好 → "you good", 好吃 → "good eat").',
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

interface TranslateReply {
  readonly chinese: string
  readonly literal: string
  readonly meaning: string
  readonly usage: string
}

/** Checks a translation reply: Chinese with Han characters (English → Chinese), an English meaning. */
function parseTranslation(direction: 'en-zh' | 'zh-en', source: string): (value: unknown) => TranslateReply | undefined {
  return (value) => {
    if (typeof value !== 'object' || value === null) return undefined
    const reply = value as Record<string, unknown>
    const field = (name: string) => (typeof reply[name] === 'string' ? (reply[name] as string).trim() : '')
    const chinese = direction === 'zh-en' ? source : field('chinese')
    const meaning = field('meaning')
    if (chinese.length === 0 || !hasHan(chinese) || meaning.length === 0 || hasHan(meaning)) return undefined
    return { chinese, literal: field('literal'), meaning, usage: field('usage') }
  }
}

async function translateWithGemini(source: string, gemini: GeminiOptions, learning: SearchLearning): Promise<TranslateResult> {
  const direction = hasHan(source) ? 'zh-en' : 'en-zh'
  const result = await requestJson({ task: 'translate', prompt: translatePrompt(source, direction), schema: TRANSLATE_SCHEMA, parse: parseTranslation(direction, source) }, gemini)
  if (!result.ok) return { status: 'needs-connection', reason: 'offline' }
  const { chinese, literal, meaning: meaningText, usage } = result.value
  const words = learning.view(chinese)
  return {
    status: 'ok',
    phrase: {
      direction,
      source,
      chinese,
      literal,
      meaning: meaningText,
      usage,
      words,
      readings: words.flatMap((word) => word.readings),
      pinyin: words.map((word) => word.pinyin).filter((part) => part.length > 0).join(' '),
      respelling: words.map((word) => word.respelling).filter((part) => part.length > 0).join(' '),
      saved: learning.isSaved(chinese),
    },
  }
}
