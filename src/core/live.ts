import type { Analyzer } from './analyzer'
import { annotate, type AnnotatedToken } from './annotate'
import { Chunker, CHUNK_RULES, chunkIndexAt, TranslationAligner, type AlignTiming, type ChunkEnd, type ChunkRange } from './chunks'
import { toSimplified } from './hant'
import { ReadBackFilter, type HeardSource, type RecentSaid } from './readback'
import { splitReactions, type ReactionRun, type SaidSegment } from './reactions'
import type { Knowledge, WordState } from './knowledge'
import type { Language } from './log'
import { MAX_SEGMENT_LENGTH, type Token } from './segment'

/** One token of a caption line as a screen draws it. */
export interface WordView extends AnnotatedToken {
  /** Knowledge state for learnable words; null for particles, numbers, Latin, punctuation. */
  readonly state: WordState | null
  /** The turn's spotlight word: draw it in the accent. At most one per roommate turn; once set it never changes. */
  readonly spotlight: boolean
  /** Practising, and this is its first appearance in the conversation: draw the dotted underline. */
  readonly dots: boolean
  /** Index into the line's `chunks` of the chunk this word is in. */
  readonly chunk: number
}

/** Whose turn it is (calm-transcript 11.2). Today decided by the language of the turn's first chunk; later by the speaker. */
export type TurnSide = 'roommate' | 'owner'

/** One of a chunk's two lines (calm-transcript 10.17). */
export interface ChunkLine {
  readonly language: Language
  /** True: what was said (it arrives first and is the anchor). False: Ting's translation. */
  readonly said: boolean
  /** Settled text: never changes once the chunk is closed (said) or its translation is done. */
  readonly text: string
  /** Text still arriving after `text` (draw it as not yet final). */
  readonly partial: string
  /** Nothing has arrived for this line yet: hold one line of its language (10.17). False once the translation has ended without any for it. */
  readonly waiting: boolean
  /** This line will not change again. */
  readonly done: boolean
  /**
   * How much of the line (`text + partial`, UTF-16 length) is final for this chunk: whole words, with their marks, that
   * will never change or move to another chunk, whatever arrives next. It only grows, and equals the whole line once
   * `done`. Show a line word by word up to here (`displayWords` marks those words `settled`).
   */
  readonly settled: number
  /**
   * Chinese line: its words, with spotlight, dots and hold data. English line:
   * the Chinese words said inside it (tappable, 11.4), otherwise empty. Offsets
   * are into `stream`'s text.
   */
  readonly words: readonly WordView[]
  /** The text the words' offsets point into: what was said, or a translation stream. */
  readonly stream: 'said' | Language
  /** Offset into `stream`'s text of the line's first character (`text + partial` starts there). */
  readonly offset: number
}

/** When things happened to a chunk, on the caller's clock (the `at` of the updates), and its reading time (section 12). */
export interface ChunkTiming {
  /** Its first said word arrived. */
  readonly openedAt: number
  /** It closed (its said line is final). */
  readonly saidClosedAt: number | null
  /** The lead line's first text arrived. */
  readonly leadFirstAt: number | null
  /** The lead line is complete. */
  readonly leadDoneAt: number | null
  /** Time to read the lead line: 15 characters a second (a Han character counts 3), at least 1.5 s. Predicted until the lead is done. */
  readonly readMs: number
  /**
   * Read-by time for the subtitle model (12.1): the later of 1 s after the
   * lead's last word and its reading time from its first word. Predicted from
   * the said line until the lead is done; null before any lead text.
   */
  readonly readBy: number | null
  /** Lead line's length in characters, predicted (4.2 English characters per Han character, or the inverse) until it is done. */
  readonly leadChars: number
  /** Lines the lead takes at the one size (English 25 a line, Chinese 10 a line), predicted until it is done. */
  readonly leadLines: number
}

/** Reactions by the other side between this chunk and the speaker's next one (calm-transcript 11.11). */
export interface AckLine {
  /** Each wording once, at most three, newest last, joined with " · ". */
  readonly text: string
  /** The newest reaction's language. */
  readonly language: Language
  /** `atMs`: when it arrived (engine clock), for a reaction placed from the engine's events. */
  readonly parts: readonly { readonly id: string; readonly text: string; readonly language: Language; readonly atMs?: number }[]
  /** One of them grew into a turn after it was placed (the line stays exactly as it is; the turn opens under it). */
  readonly grew: boolean
}

/** A short piece of a turn (a sentence, or a clause of a long one) with its translation. */
export interface Chunk {
  /** Stable within the turn: "c0", "c1", …; never reused or renumbered. */
  readonly id: string
  readonly index: number
  /** UTF-16 offsets into the snapshot's `text`. A closed chunk's range never changes. */
  readonly start: number
  readonly end: number
  readonly closed: boolean
  /** Why it closed, or 'open' while still arriving. */
  readonly endsWith: ChunkEnd
  /** The chunk's English line: settled. Never moves once shown. */
  readonly english: string
  /** The English line still arriving. */
  readonly englishPartial: string
  /** The English line is a translation with none of its own: it shares the one of the chunk before it. */
  readonly joined: boolean
  /** Whose turn: decides which line leads. */
  readonly side: TurnSide
  /** The language this chunk was said in. */
  readonly said: Language
  /** First and heavier: the listener's language (English for a roommate's chunk, Chinese for the owner's). */
  readonly lead: ChunkLine
  /** Under it, lighter: the other language. */
  readonly secondary: ChunkLine
  readonly timing: ChunkTiming
  /** Acknowledgements placed after this chunk; null when none (or not placed yet). */
  readonly ack: AckLine | null
}

export interface LineSnapshot {
  /** The turn's Chinese as `update()` gives it: what was said (the default), or ZH's translation for a line created with `said: 'en'`. */
  readonly text: string
  readonly words: readonly WordView[]
  /** The turn in chunks, in order; every word's `chunk` indexes this. */
  readonly chunks: readonly Chunk[]
  /** EN's translation that arrived before the chunk it belongs to. */
  readonly englishWaiting: string
  /** Increases on every change (new text or a word state change). */
  readonly version: number
  /** Decided at the first chunk (or given when the line was created); null before any text. */
  readonly side: TurnSide | null
  /** Offset into `text` at or before which a word end is final: no text still to come re-splits a word that ends there. */
  readonly stableEnd: number
}

/** What a live line asks the core about its conversation. */
export interface LineMarks {
  /** True when `word` has not appeared earlier in the conversation than the line `lineId`. */
  isFirstAppearance(word: string, lineId: string | undefined): boolean
}

export interface LiveLineOptions {
  readonly id?: string
  readonly marks?: LineMarks
  /** What `update()` carries: 'zh' (the default) feeds what was said; 'en' makes `updateEnglish()` what was said and `update()` ZH's Chinese. */
  readonly said?: Language
  /** Whose turn, when known (speaker recognition). Otherwise decided by the language of the first chunk. */
  readonly side?: TurnSide
  readonly now?: () => number
  /** What was said lately, by anyone: translation text that reads it back in the same language is dropped (read-back). */
  readonly recent?: RecentSaid
  /** Set once the engine has sent reaction events: a short run of the other language waits for its decision. */
  readonly runs?: { readonly seen: boolean }
}

export interface UpdateOptions {
  readonly final?: boolean
  /** When this text arrived, on one clock for the whole turn (the engine's `timestampMs`). Turns on the time rules (10.4, 12.5). */
  readonly at?: number
  /**
   * `updateSaid` only: the source event's `segments` (the text by spoken language). With the engine's reaction events
   * (`line.reaction`, or `learning.acks.reaction`), a reaction said inside this turn is taken out of what was said and
   * shown as the acknowledgement line after the chunk it fell in.
   */
  readonly segments?: readonly SaidSegment[]
}

/**
 * Tokens that end at least this many characters before the first changed
 * character are never re-split, so revisions of the last few words of a
 * caption leave the rest of the line untouched.
 */
export const STABLE_LOOKBACK = 4

/** Reading model of section 12: characters a second, the minimum, and the take-in after the last word. */
export const READING = { cps: 15, minMs: 1500, takeInMs: 1000, hanWeight: 3, enPerHan: 4.2, enPerLine: 25, zhPerLine: 10 } as const

const EMPTY_WORDS: readonly WordView[] = []
const EMPTY: LineSnapshot = { text: '', words: [], chunks: [], englishWaiting: '', version: 0, side: null, stableEnd: 0 }

/** When each character of a growing text arrived. */
class Arrivals {
  private offsets: number[] = []
  private times: number[] = []
  /** Characters from `from` to `to` arrived at `at`; anything after `from` before is forgotten (it was revised). */
  record(from: number, to: number, at: number): void {
    while (this.offsets.length > 0 && this.offsets[this.offsets.length - 1]! >= from) {
      this.offsets.pop()
      this.times.pop()
    }
    if (to > from) {
      this.offsets.push(from)
      this.times.push(at)
    }
  }

  private index(offset: number): number {
    let lo = 0
    let hi = this.offsets.length - 1
    if (hi < 0 || offset < this.offsets[0]!) return -1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (this.offsets[mid]! <= offset) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  at(offset: number): number | undefined {
    const i = this.index(offset)
    return i < 0 ? undefined : this.times[i]
  }

  get first(): number | undefined {
    return this.times[0]
  }
}

const isHanCode = (code: number) => (code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf) || (code >= 0xf900 && code <= 0xfaff)

/**
 * What the segmenter's rules after its best split test the words after a word for (segment.ts): the clause ending, a
 * particle, a verb (把 looks for one: 你把电视 + 调), a thing, a title after a surname, a number. A word end that every one
 * of these continuations keeps does not depend on what those rules will see.
 */
const CONTINUATIONS = ['。', '了', '吃', '调', '人', '老师', '一']

/**
 * The offset of `text` up to which its words are final: no text still to come can re-split them (round 6). The words of
 * a turn's text are kept once they end `STABLE_LOOKBACK` characters before the arriving edge, which made every
 * Chinese word of ZH's translation wait for four more characters (owner direction: settle wait p50 966 ms). The edge
 * of what is certain can be found instead:
 *
 * - The segmenter's best split (a Viterbi pass) of the text up to any offset is fixed once that text has arrived. With
 *   more text, the split's last word that reaches the old end starts at some offset `q` whose text to the end begins a
 *   longer dictionary word (`Dictionary.continues`), or at the end itself; the words before it are the best split up
 *   to `q`. So a word end is certain from Viterbi's side when the best split up to every such `q` ends a word there.
 * - The rules after the split read the words after a word (segment.ts: 把 + object + verb, 最好 + particles, a surname
 *   + title, 得, 长, numbers), so the word (its start and its end, round 6B) must also survive each of `CONTINUATIONS`.
 * - A word that a rule reading the rest of its clause decides (你好 only as a clause of its own, 最好 + 好吃, 得了, 几分,
 *   妈的, 长得, everything after 把: `Segmenter.clauseOpenFrom`) is final only once its clause has ended (round 6B:
 *   你好吗 streamed showed 你好 "hello", which 你好吗洗发水 splits as 你 好).
 *
 * A mark that cannot go on ends every word before it; a Latin word, number, space or run of dots may still go on.
 */
function certainEnd(text: string, tokens: readonly Token[], keep: number, analyzer: Analyzer): number {
  const length = text.length
  const from = keep === 0 ? 0 : tokens[keep - 1]!.end
  const last = tokens[tokens.length - 1]
  if (last === undefined || last.end <= from) return from
  if (!isHanCode(text.charCodeAt(length - 1))) {
    if (last.kind === 'punct' && !'…—.'.includes(last.text.charAt(0))) return length
    // Latin letters may still go on, and may join the characters just before them into one word (卡拉 + OK, 唱 + K).
    const upTo = Math.min(last.start, analyzer.segmenter.latinJoinStart(text))
    let certain = from
    for (let k = keep; k < tokens.length && tokens[k]!.end <= upTo; k++) certain = tokens[k]!.end
    return certain
  }
  const segmenter = analyzer.segmenter
  // Words, not only word ends, must survive: a rule can keep an end and change the word before it (你好|吗 and
  // 你|好|吗|吃 both end a word after 好).
  const key = (token: Token) => `${token.start}:${token.end}`
  const words = new Set<string>()
  for (let k = keep; k < tokens.length; k++) if (tokens[k]!.end < length) words.add(key(tokens[k]!))
  const keepOnly = (split: readonly Token[], upTo: number) => {
    const here = new Set<string>()
    for (let k = keep; k < split.length; k++) here.add(key(split[k]!))
    for (const word of words) if (Number(word.slice(word.indexOf(':') + 1)) <= upTo && !here.has(word)) words.delete(word)
  }
  let runStart = length
  while (runStart > from && isHanCode(text.charCodeAt(runStart - 1))) runStart--
  // A word that a rule reading the rest of the clause decides is final only once the clause has ended (segment.ts).
  // The whole open clause is read, kept words too: a 把 kept already still holds the words after it.
  let bound = segmenter.clauseOpenFrom(text, tokens, 0)
  for (let q = Math.max(runStart, length - MAX_SEGMENT_LENGTH + 1); q < length; q++) {
    if (!analyzer.dictionary.continues(text, q, length - q)) continue
    bound = Math.min(bound, q)
    const split = tokens.slice(0, keep)
    segmenter.segmentFrom(text.slice(0, q), from, split)
    keepOnly(split, q)
  }
  for (const more of CONTINUATIONS) {
    const split = tokens.slice(0, keep)
    segmenter.segmentFrom(text + more, from, split)
    keepOnly(split, length)
  }
  // Every word before the edge is kept with it, so the edge is the last word end before the first one in doubt. The next
  // update splits the text after the edge on its own, and reads whether the clause already has other words from the word
  // just before the edge (segment.ts, `joined`): after a particle that is not so (这个吗 | 是的 would keep 是的 "yes"
  // whole), so the edge never falls after a particle with words before it in the same run.
  let certain = from
  for (let k = keep; k < tokens.length; k++) {
    const token = tokens[k]!
    if (token.end > bound || !words.has(key(token))) break
    const particle = token.kind === 'word' && analyzer.dictionary.isParticle(token.entryId)
    if (!particle || token.start <= runStartOf(text, token.start)) certain = token.end
  }
  return certain
}

/** Start of the run of Han characters that `at` is in. */
function runStartOf(text: string, at: number): number {
  let start = at
  while (start > 0 && isHanCode(text.charCodeAt(start - 1))) start--
  return start
}

/** One text of the turn with its tokens, revised incrementally. */
class TextStream {
  text = ''
  final = false
  tokens: Token[] = []
  words: readonly WordView[] = EMPTY_WORDS
  readonly arrivals = new Arrivals()
  /** Offsets before this did not change in the last update. */
  changedFrom = 0
  /** Tokens before this index are the same objects as before the last update (not re-split). */
  kept = 0
  /** The tokens annotated last, and their annotation (reused up to the last clause boundary before what changed). */
  annotatedFor: readonly Token[] = []
  annotated: readonly AnnotatedToken[] = []

  /** Its words are kept as soon as they are final (`certainEnd`), not `STABLE_LOOKBACK` characters later. */
  private readonly exact: boolean
  /** With `exact`: the offset up to which no text still to come can re-split its words. */
  private certain = 0
  /**
   * With `exact`: the certain end found for each length the text has had (lengths rising). It holds for any text that
   * starts with the text of that length, so after a revision the one found for the longest unchanged length still holds.
   */
  private readonly certainAt: { readonly length: number; readonly certain: number }[] = []
  /** Where the words of the clause still arriving stop being final (`Segmenter.clauseOpenFrom`). */
  private open = 0

  constructor(exact = false) {
    this.exact = exact
  }

  /** Offset at or before which a word end is final: the next update keeps every word that ends there. */
  stableEnd(): number {
    return this.final ? this.text.length : Math.max(Math.min(this.text.length - STABLE_LOOKBACK, this.open), this.certain)
  }

  /** Returns true when the text changed. */
  set(text: string, at: number, analyzer: Analyzer | undefined): boolean {
    const previous = this.text
    if (text === previous) return false
    let common = 0
    const limit = Math.min(text.length, previous.length)
    while (common < limit && text.charCodeAt(common) === previous.charCodeAt(common)) common++
    this.arrivals.record(common, text.length, at)
    this.changedFrom = common
    this.text = text
    if (analyzer !== undefined) {
      // A revision: only what was found certain for a text the new one still starts with holds.
      while (this.certainAt.length > 0 && this.certainAt[this.certainAt.length - 1]!.length > common) this.certainAt.pop()
      const certain = this.certainAt[this.certainAt.length - 1]?.certain ?? 0
      // Words `STABLE_LOOKBACK` characters behind the edge are kept, but not one that a rule reading the rest of its clause
      // decides while that clause is still open in the text both share (把门锁上 | 了你是… : 门 锁上 or 门锁 上).
      const open = analyzer.segmenter.clauseOpenFrom(text.slice(0, common), this.tokens, 0)
      const stableEnd = Math.max(Math.min(common - STABLE_LOOKBACK, open), certain)
      let keep = 0
      while (keep < this.tokens.length && this.tokens[keep]!.end <= stableEnd) keep++
      const tokens = this.tokens.slice(0, keep)
      analyzer.segmenter.segmentFrom(text, keep === 0 ? 0 : tokens[keep - 1]!.end, tokens)
      this.tokens = tokens
      this.kept = Math.min(this.kept, keep)
      this.certain = this.exact ? certainEnd(text, tokens, keep, analyzer) : 0
      this.open = analyzer.segmenter.clauseOpenFrom(text, tokens, 0)
      if (this.exact) this.certainAt.push({ length: text.length, certain: this.certain })
    } else this.certain = 0
    return true
  }
}

function sameView(a: WordView, b: AnnotatedToken, state: WordState | null, spotlight: boolean, dots: boolean, chunk: number): boolean {
  return (
    a.spotlight === spotlight &&
    a.dots === dots &&
    a.chunk === chunk &&
    a.start === b.start &&
    a.end === b.end &&
    a.text === b.text &&
    a.kind === b.kind &&
    a.pinyin === b.pinyin &&
    a.respelling === b.respelling &&
    a.gloss === b.gloss &&
    a.particle === b.particle &&
    a.state === state
  )
}

const sameWords = (a: readonly WordView[], b: readonly WordView[]) => a.length === b.length && a.every((word, i) => word === b[i])


/** Reading time of a lead line of `chars` characters, `han` of them Han (each counts 3). */
export function readingMs(chars: number, han: number): number {
  return Math.max(READING.minMs, ((chars - han + han * READING.hanWeight) / READING.cps) * 1000)
}

const hanCount = (text: string) => {
  let n = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code >= 0x3400 && code <= 0x9fff) n++
  }
  return n
}

/** Per chunk: the times the chunk's events happened (set once each). */
interface ChunkEvents {
  saidHan: number | null
  saidEnd: number
  openedAt: number
  saidClosedAt: number | null
  leadFirstAt: number | null
  leadDoneAt: number | null
}

interface PendingAck {
  readonly id: string
  readonly text: string
  readonly language: Language
  readonly chunk: number
  readonly atMs?: number
  grew: boolean
}

/**
 * A turn that is still arriving. Feed it every partial and the final text of
 * what was said and of each translation; it re-splits only the changed tail,
 * chunks what was said, places each translation over the chunks it
 * translates, and reuses every `WordView`, `ChunkLine` and `Chunk` object that
 * did not change, so memoised rows skip re-rendering.
 */
export class LiveLine {
  private readonly analyzer: Analyzer
  private readonly knowledge: Knowledge
  private readonly onDispose: (line: LiveLine) => void
  private readonly marks: LineMarks | undefined
  private readonly mode: Language
  private readonly now: () => number
  private lineId: string | undefined
  private side: TurnSide | null
  private snapshot: LineSnapshot = EMPTY
  private readonly said = new TextStream()
  private readonly en = new TextStream()
  private readonly zh = new TextStream(true)
  private readonly chunker: Chunker
  private readonly enAligner = new TranslationAligner('en')
  private readonly zhAligner = new TranslationAligner('zh')
  private ranges: ChunkRange[] = []
  /** Times were given with the updates: the time rules apply. */
  private timed = false
  private lastAt = 0
  private readonly events: ChunkEvents[] = []
  private readonly acks: PendingAck[] = []
  /** Bumped by anything that can change a closed chunk (word states, the spotlight, acknowledgements). */
  private generation = 0
  /** Per chunk: the generation at which it was complete (closed, both lines done, timed); it is reused as is until that changes. */
  private readonly frozen: number[] = []
  private spot: { readonly start: number; readonly word: string } | null = null
  private readonly listeners = new Set<() => void>()
  private readonly settledListeners = new Set<() => void>()
  private settledBefore = false
  private readonly recent: RecentSaid | undefined
  /** Source text as the engine gave it, its segments, and the engine's runs of the other language in it (reactions). */
  private rawSaid = ''
  private segments: readonly SaidSegment[] | undefined
  private readonly runs = new Map<string, ReactionRun>()
  private readonly runsSeen: { readonly seen: boolean } | undefined
  private readonly filters: { readonly en: ReadBackFilter; readonly zh: ReadBackFilter } | undefined
  private static sources = 0
  private readonly sourceKey = `line:${++LiveLine.sources}`

  constructor(analyzer: Analyzer, knowledge: Knowledge, onDispose: (line: LiveLine) => void, options: LiveLineOptions = {}) {
    this.analyzer = analyzer
    this.knowledge = knowledge
    this.onDispose = onDispose
    this.lineId = options.id
    this.marks = options.marks
    this.mode = options.said ?? 'zh'
    this.side = options.side ?? null
    this.now = options.now ?? (() => Date.now())
    this.chunker = new Chunker(this.mode)
    this.recent = options.recent
    this.runsSeen = options.runs
    this.filters = options.recent === undefined ? undefined : { en: new ReadBackFilter('en', options.recent, (at, before) => this.owed('en', at, before), this.sourceKey), zh: new ReadBackFilter('zh', options.recent, (at, before) => this.owed('zh', at, before), this.sourceKey) }
  }

  /**
   * A translation stream as the line keeps it: the engine's text minus what read back the speaker's own words in the
   * same language (see `readBack`). This is what the chunks show and what is logged as the translation.
   */
  translationText(language: Language): string {
    return (language === 'en' ? this.en : this.zh).text
  }

  /** Text of a translation stream that was dropped as read-back (the speaker's own words in the same language). */
  readBack(language: Language): string {
    return this.filters?.[language].readBack ?? ''
  }

  /** What `update()` carries: 'zh' when it is what was said (the default), 'en' when `updateEnglish()` is. */
  get feeds(): Language {
    return this.mode
  }

  /** The turn id this line shows, once known (`createLiveLine(id)` or when it is logged). */
  get id(): string | undefined {
    return this.lineId
  }

  /** Current text split into words, and into chunks with their lines. */
  getSnapshot = (): LineSnapshot => this.snapshot

  /** For `useSyncExternalStore(line.subscribe, line.getSnapshot)`. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** The turn's Chinese: what was said (default), or ZH's translation for a line created with `said: 'en'`. `final` closes the last chunk. */
  update(text: string, options?: UpdateOptions): LineSnapshot {
    return this.mode === 'zh' ? this.updateSaid(text, options) : this.updateTranslation('zh', text, options)
  }

  /** The turn's English: EN's translation (default), or what was said for a line created with `said: 'en'`. */
  updateEnglish(text: string, options?: UpdateOptions): LineSnapshot {
    return this.mode === 'zh' ? this.updateTranslation('en', text, options) : this.updateSaid(text, options)
  }

  /** What was said, in whatever language or mix (the engine's source transcript). Traditional characters become Simplified. */
  updateSaid(text: string, options?: UpdateOptions): LineSnapshot {
    const at = this.stamp(options)
    const final = options?.final ?? this.said.final
    if (options?.segments !== undefined) this.segments = options.segments
    else if (text !== this.rawSaid) this.segments = undefined
    this.rawSaid = text
    return this.applySaid(final, at)
  }

  /**
   * The engine's decision about a run of the other language inside this turn (`ReactionEvent`, sent when it appears
   * and each time it changes). A `reaction` is taken out of what was said and placed as the acknowledgement line after
   * the chunk it fell in (once that chunk closes); `pending` holds back what was said from that run on until decided;
   * a `turn` or an `embedded` word stays where it was said. `learning.acks.reaction` calls this with the decision.
   */
  reaction(run: ReactionRun): LineSnapshot {
    const before = this.runs.get(run.reactionId)
    if (before !== undefined && before.decision === run.decision && before.text === run.text) return this.snapshot
    this.runs.set(run.reactionId, run)
    return this.applySaid(this.said.final, this.lastAt)
  }

  /** What was said, with reactions taken out (when segments and the engine's runs say where they are). */
  private applySaid(final: boolean, at: number): LineSnapshot {
    const holder: Language = this.side === null ? this.mode : this.side === 'roommate' ? 'zh' : 'en'
    const split = this.segments === undefined ? undefined : splitReactions(this.rawSaid, this.segments, [...this.runs.values()], holder, this.runsSeen?.seen === true, at, final)
    const simplified = this.simplify(split === undefined ? this.rawSaid : split.said, 'said')
    const changed = this.said.set(simplified, at, this.analyzer)
    if (changed) this.noteSaid(at)
    const fresh = split === undefined ? [] : split.reactions.filter((item) => !this.acks.some((ack) => ack.id === item.id))
    if (!changed && final === this.said.final && fresh.length === 0) return this.snapshot
    this.said.final = final
    this.chunker.update(this.said.text, this.said.tokens, final, this.said.text.length - STABLE_LOOKBACK)
    if (fresh.length > 0) {
      // Each falls after the chunk holding the text said before it.
      const ranges = this.chunker.ranges()
      for (const item of fresh) this.acks.push({ id: item.id, text: item.text, language: item.language, chunk: item.offset === 0 ? 0 : chunkIndexAt(ranges, item.offset - 1), atMs: item.atMs, grew: false })
      this.generation++
    }
    this.rebuild(at)
    return this.snapshot
  }

  /** A translation stream: 'en' is EN's English (of what was said in Chinese), 'zh' is ZH's Chinese (of what was said in English). */
  updateTranslation(language: Language, text: string, options?: UpdateOptions): LineSnapshot {
    const at = this.stamp(options)
    const stream = language === 'en' ? this.en : this.zh
    const final = options?.final ?? (language === 'en' && this.mode === 'zh' ? false : stream.final)
    const given = language === 'zh' ? this.simplify(text, 'zh') : text
    const kept = this.filters === undefined ? given : this.filters[language].update(given, at, final)
    const changed = stream.set(kept, at, language === 'zh' ? this.analyzer : undefined)
    if (!changed && final === stream.final) return this.snapshot
    stream.final = final
    this.rebuild(at, language === 'en')
    return this.snapshot
  }

  /**
   * A pause in speech. Closes the chunk still arriving when it stands alone
   * (rule 3), or, for a shorter pause of `gapMs` from 250 ms, after a
   * sentence-final particle (rule 4). Without `gapMs` the pause is long.
   */
  pause(gapMs?: number, options?: { at?: number }): LineSnapshot {
    if (this.chunker.pause(gapMs)) this.rebuild(this.stamp(options))
    return this.snapshot
  }

  /** True when what was said and every translation it needs are final: the chunks and their lines will not change. */
  get settled(): boolean {
    if (!this.said.final) return false
    const needs = { en: false, zh: false }
    for (const range of this.ranges) needs[range.language === 'en' ? 'zh' : 'en'] = true
    // ZH's Chinese is waited for only once some has arrived (a feed that sends none still settles).
    return (!needs.en || this.en.final) && (!needs.zh || this.zh.final || this.zh.text.length === 0)
  }

  /** Re-reads word states after they changed. Called by the core. */
  refreshStates(changed: ReadonlySet<string>): void {
    if (!this.snapshot.words.some((word) => changed.has(word.text)) && !this.zh.words.some((word) => changed.has(word.text))) return
    this.generation++
    this.rebuild(this.lastAt)
  }

  /** Sets the turn's spotlight. Called by the core when it is chosen; it never changes after. */
  setSpotlight(spotlight: { readonly start: number; readonly word: string } | null): void {
    if (this.spot !== null || spotlight === null) return
    this.spot = { start: spotlight.start, word: spotlight.word }
    this.generation++
    this.rebuild(this.lastAt)
  }

  /**
   * Speaker recognition corrected whose turn this is before any of it was shown: the lead follows the new side. The
   * owner's own Chinese carries no spotlight (11.6).
   */
  setSide(side: TurnSide): void {
    if (this.side === side) return
    this.side = side
    if (side === 'owner') this.spot = null
    this.generation++
    this.rebuild(this.lastAt)
  }

  /** Names the line once it is logged. Called by the core. */
  bind(id: string): void {
    this.lineId ??= id
  }

  /**
   * An acknowledgement by the other side that fell in chunk `chunk` (11.11).
   * It shows as that chunk's `ack` once the chunk is closed; until then it is
   * held. Called by the core's acknowledgement detector.
   */
  addAck(ack: { readonly id: string; readonly text: string; readonly language: Language; readonly chunk: number }): void {
    if (this.acks.some((item) => item.id === ack.id)) return
    this.acks.push({ ...ack, grew: false })
    this.generation++
    this.rebuild(this.lastAt)
  }

  /**
   * The acknowledgement became a turn. Before it was placed it is removed
   * (it never shows); after, it stays exactly as it is. Returns true when it
   * had been placed.
   */
  upgradeAck(id: string): boolean {
    const index = this.acks.findIndex((item) => item.id === id)
    if (index < 0) return false
    const placed = this.isPlaced(this.acks[index]!.chunk)
    if (placed) this.acks[index]!.grew = true
    else this.acks.splice(index, 1)
    this.generation++
    this.rebuild(this.lastAt)
    return placed
  }

  /** The chunk a reaction is held for (it shows as that chunk's `ack` once the chunk closes); undefined when none. */
  heldAck(id: string): number | undefined {
    return this.acks.find((ack) => ack.id === id)?.chunk
  }

  /** The chunk an acknowledgement starting now falls in: the open chunk, or the last one. -1 before any text. */
  currentChunk(): number {
    return this.ranges.length - 1
  }

  /** Called once when the line becomes settled. Used by the core to store the chunks with the logged line. */
  onSettled(listener: () => void): () => void {
    this.settledListeners.add(listener)
    return () => {
      this.settledListeners.delete(listener)
    }
  }

  dispose(): void {
    this.listeners.clear()
    this.settledListeners.clear()
    this.onDispose(this)
  }

  /** The text as given last, per stream, and whether it held any Traditional character. */
  private readonly raw = { said: { text: '', out: '' }, zh: { text: '', out: '' } }

  /** Traditional → Simplified; an appended text that has had none so far is only scanned where it is new. */
  private simplify(text: string, stream: 'said' | 'zh'): string {
    const raw = this.raw[stream]
    if (raw.text === raw.out && text.length >= raw.text.length && text.startsWith(raw.text)) {
      const tail = text.slice(raw.text.length)
      if (toSimplified(tail) === tail) {
        raw.text = text
        raw.out = text
        return text
      }
    }
    const out = toSimplified(text)
    raw.text = text
    raw.out = out
    return out
  }

  private stamp(options: { at?: number } | undefined): number {
    if (options?.at !== undefined) {
      this.timed = true
      this.lastAt = options.at
    } else this.lastAt = this.timed ? this.lastAt : this.now()
    return this.lastAt
  }


  /**
   * Expected length of the `language` translation of what this line said in the other language before offset
   * `before`, or by `at`: Han characters for ZH (English letters ÷ 4), letters for EN (Han characters × 3.3).
   */
  private owed(language: Language, at: number, before?: number): number {
    const text = this.said.text
    let han = 0
    let latin = 0
    const end = before ?? text.length
    for (let i = 0; i < end; i++) {
      if (before === undefined && (this.said.arrivals.at(i) ?? at) > at) break
      const code = text.charCodeAt(i)
      if (code >= 0x3400 && code <= 0x9fff) han++
      else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) latin++
    }
    return language === 'zh' ? latin / 4 : han * 3.3
  }

  private saidAt = 0
  /** This line's said text as `RecentSaid` reads it (made once). */
  private readonly heard: HeardSource = { key: this.sourceKey, text: () => this.said.text, at: (offset) => this.said.arrivals.at(offset), lastAt: () => this.saidAt }
  private noteSaid(at: number): void {
    this.saidAt = at
    this.recent?.note(this.heard)
  }

  private isPlaced(chunk: number): boolean {
    const range = this.ranges[chunk]
    return range !== undefined && (range.endsWith !== 'open' || this.said.final)
  }

  private rebuild(at: number, englishOnly = false): void {
    const ranges = this.chunker.ranges()
    this.ranges = ranges
    if (this.side === null && ranges.length > 0) this.side = ranges[0]!.language === 'en' ? 'owner' : 'roommate'
    // Each translation is aligned with the chunks said in the other language, in order.
    const zhIndex: number[] = []
    const enIndex: number[] = []
    for (let k = 0; k < ranges.length; k++) (ranges[k]!.language === 'en' ? enIndex : zhIndex).push(k)
    // The common turn is said in one language: its chunks are the ranges themselves.
    const pick = (indexes: readonly number[]) => (indexes.length === ranges.length ? ranges : indexes.map((k) => ranges[k]!))
    const timing = (stream: TextStream, indexes: readonly number[]): AlignTiming | undefined =>
      this.timed
        ? {
            translationAt: (offset) => stream.arrivals.at(offset),
            sourceEndAt: (i) => {
              const k = indexes[i]
              return k === undefined ? undefined : this.said.arrivals.at(Math.max(0, ranges[k]!.end - 1))
            },
          }
        : undefined
    const enTiming = timing(this.en, zhIndex)
    const openKeeps = this.chunker.settledEnd()
    this.enAligner.update(this.said.text, pick(zhIndex), this.en.text, this.en.final, this.said.final, {
      moreAfter: zhIndex.length > 0 && zhIndex[zhIndex.length - 1]! < ranges.length - 1,
      openKeeps,
      ...(enTiming === undefined ? {} : { timing: enTiming }),
    })
    if (!englishOnly && (enIndex.length > 0 || this.zh.text.length > 0)) {
      let ends: Set<number> | undefined
      const wordEnds = (offset: number) => {
        if (ends === undefined) {
          ends = new Set<number>()
          for (const token of this.zh.tokens) ends.add(token.end)
        }
        return ends.has(offset)
      }
      const zhTiming = timing(this.zh, enIndex)
      this.zhAligner.update(this.said.text, pick(enIndex), this.zh.text, this.zh.final, this.said.final, {
        moreAfter: enIndex.length > 0 && enIndex[enIndex.length - 1]! < ranges.length - 1,
        wordEnds,
        stableEnd: this.zh.stableEnd(),
        openKeeps,
        ...(zhTiming === undefined ? {} : { timing: zhTiming }),
      })
    }
    // Which aligned piece of each translation belongs to which chunk.
    const slot = new Array<number>(ranges.length)
    zhIndex.forEach((k, i) => (slot[k] = i))
    enIndex.forEach((k, i) => (slot[k] = i))

    // Words: what was said, and ZH's Chinese. Only these change with the English.
    let saidWords = this.said.words
    let zhWords = this.zh.words
    if (!englishOnly) {
      // Words come in order, so the chunk index only moves forward.
      let cursor = 0
      saidWords = this.buildWords(
        this.said,
        (start) => {
          while (cursor + 1 < ranges.length && start >= ranges[cursor]!.end) cursor++
          return cursor
        },
        true,
      )
      const zhChunkAt = (start: number) => {
        for (const k of enIndex) {
          const span = this.zhAligner.spanOf(slot[k]!)
          if (start >= span.start && start < Math.max(span.end, span.start + 1)) return k
        }
        return enIndex.length > 0 ? enIndex[Math.min(enIndex.length - 1, this.zhHead(enIndex))]! : ranges.length
      }
      zhWords = this.buildWords(this.zh, zhChunkAt, false, saidWords)
      this.said.words = saidWords
      this.zh.words = zhWords
    }
    const chunks = this.buildChunks(ranges, slot, at)
    const words = this.mode === 'zh' ? saidWords : zhWords
    const text = this.mode === 'zh' ? this.said.text : this.zh.text
    const stableEnd = (this.mode === 'zh' ? this.said : this.zh).stableEnd()
    const englishWaiting = this.enAligner.englishWaiting
    const previous = this.snapshot
    if (
      previous.text === text &&
      previous.stableEnd === stableEnd &&
      previous.words === words &&
      previous.englishWaiting === englishWaiting &&
      previous.side === this.side &&
      previous.chunks.length === chunks.length &&
      chunks.every((chunk, i) => chunk === previous.chunks[i])
    ) {
      this.notifySettled()
      return
    }
    this.publish({ text, words, chunks, englishWaiting, version: previous.version + 1, side: this.side, stableEnd })
  }

  /** Index into the en-said chunks of the one ZH's text is arriving for. */
  private zhHead(enIndex: readonly number[]): number {
    for (let i = 0; i < enIndex.length; i++) if (!this.zhAligner.doneOf(i)) return i
    return enIndex.length - 1
  }

  /**
   * The stream's tokens annotated. Tone changes never cross a mark, a Latin word or a symbol, and a word's reading
   * looks only at its neighbours, so annotation restarts at the last such boundary before the first re-split token;
   * everything before it is reused as it was.
   */
  private annotated(stream: TextStream): readonly AnnotatedToken[] {
    const tokens = stream.tokens
    if (stream.annotatedFor === tokens) return stream.annotated
    const old = stream.annotated
    // The boundary token and the one after it must both be unchanged.
    let boundary = Math.min(stream.kept, old.length) - 2
    while (boundary >= 0 && !isClauseBoundary(tokens[boundary]!)) boundary--
    const annotated = boundary < 0 ? annotate(this.analyzer.dictionary, tokens) : old.slice(0, boundary + 1).concat(annotate(this.analyzer.dictionary, tokens.slice(boundary)).slice(1))
    stream.annotatedFor = tokens
    stream.annotated = annotated
    stream.kept = tokens.length
    return annotated
  }

  private buildWords(stream: TextStream, chunkOf: (start: number) => number, spotlights: boolean, dottedBefore?: readonly WordView[]): readonly WordView[] {
    if (stream.tokens.length === 0) return EMPTY_WORDS
    const annotated = this.annotated(stream)
    const old = stream.words
    const words: WordView[] = new Array(annotated.length)
    let dotted: Set<string> | undefined
    if (dottedBefore !== undefined) for (const word of dottedBefore) if (word.dots) (dotted ??= new Set()).add(word.text)
    for (let i = 0; i < annotated.length; i++) {
      const token = annotated[i]!
      const chunk = chunkOf(token.start)
      const state = token.learnable ? this.knowledge.getState(token.text) : null
      let dots = false
      if (state === 'practising' && this.marks !== undefined) {
        dotted ??= new Set()
        if (!dotted.has(token.text)) {
          dotted.add(token.text)
          dots = this.marks.isFirstAppearance(token.text, this.lineId)
        }
      }
      const spotlight = spotlights && this.spot !== null && token.start === this.spot.start && token.text === this.spot.word
      const previous = old[i]
      words[i] = previous !== undefined && sameView(previous, token, state, spotlight, dots, chunk) ? previous : { ...token, state, spotlight, dots, chunk }
    }
    return old.length === words.length && words.every((word, i) => word === old[i]) ? old : words
  }

  private buildChunks(ranges: readonly ChunkRange[], slot: readonly number[], at: number): Chunk[] {
    const old = this.snapshot.chunks
    const side = this.side ?? 'roommate'
    return ranges.map((range, index) => {
      const previous = old[index]
      // A complete chunk never changes again until something bumps the generation: reuse it without looking.
      if (previous !== undefined && this.frozen[index] === this.generation && previous.endsWith === range.endsWith) return previous
      const chunk = this.buildChunk(range, index, slot, at, previous, side)
      const t = chunk.timing
      if (chunk.closed && chunk.lead.done && chunk.secondary.done && t.readBy !== null && t.leadDoneAt !== null && t.saidClosedAt !== null) this.frozen[index] = this.generation
      return chunk
    })
  }

  private buildChunk(range: ChunkRange, index: number, slot: readonly number[], at: number, previous: Chunk | undefined, side: TurnSide): Chunk {
    {
      const said: Language = range.language ?? this.mode
      const aligner = said === 'zh' ? this.enAligner : this.zhAligner
      const i = slot[index]!
      const translationStream = said === 'zh' ? this.en : this.zh
      const closed = range.endsWith !== 'open'
      // What was said: the chunk's slice; the tail of an open chunk is not final yet.
      const saidText = this.said.text.slice(range.start, range.end)
      const stableAt = closed ? saidText.length : Math.max(0, this.said.text.length - STABLE_LOOKBACK - range.start)
      const priorSaid = previous === undefined ? undefined : previous.lead.said ? previous.lead : previous.secondary
      const saidWords = this.wordsIn(this.said.words, range.start, range.end, said === 'zh' ? priorSaid?.words : undefined)
      const saidSettled = closed ? saidText.length : Math.max(0, Math.min(stableAt, this.chunker.settledEnd() - range.start))
      const saidLine = this.line(previous, said, true, saidText.slice(0, stableAt), saidText.slice(stableAt), false, closed, said === 'zh' ? saidWords : saidWords.filter(isHanWord), 'said', saidSettled, range.start)
      // The translation over it.
      const translated = aligner.englishOf(i)
      const partial = aligner.partialOf(i)
      const joined = aligner.joinedOf(i)
      const done = aligner.doneOf(i) || (translationStream.final && this.said.final && closed)
      const other: Language = said === 'zh' ? 'en' : 'zh'
      let otherWords: readonly WordView[] = EMPTY_WORDS
      if (other === 'zh') {
        const span = aligner.spanOf(i)
        const prior = previous === undefined ? undefined : previous.lead.said ? previous.secondary : previous.lead
        otherWords = span.end > span.start ? this.wordsIn(this.zh.words, span.start, span.end, prior?.words) : EMPTY_WORDS
      }
      const waiting = translated.length === 0 && partial.length === 0 && !joined && !(translationStream.final && this.said.final)
      const translationLine = this.line(previous, other, false, translated, partial, waiting, done, otherWords, other, done ? translated.length + partial.length : aligner.settledOf(i), aligner.lineStart(i))
      const leadLanguage = side === 'roommate' ? 'en' : 'zh'
      const lead = leadLanguage === said ? saidLine : translationLine
      const secondary = leadLanguage === said ? translationLine : saidLine
      const english = said === 'en' ? saidLine : translationLine
      const leadStream = lead.said ? undefined : translationStream
      const leadSpan = lead.said ? undefined : aligner.spanOf(i)
      const timing = this.timingOf(index, range, lead, closed, at, leadStream === undefined || leadSpan === undefined || leadSpan.end <= leadSpan.start ? undefined : { first: leadStream.arrivals.at(leadSpan.start), last: leadStream.arrivals.at(leadSpan.end - 1) })
      const ack = this.ackFor(index, closed || this.said.final, previous?.ack ?? null)
      // The legacy range: offsets into the snapshot's text.
      let start = range.start
      let end = range.end
      if (this.mode === 'en') {
        const span = said === 'en' ? this.zhAligner.spanOf(i) : { start: 0, end: 0 }
        start = span.start
        end = span.end
      }
      const englishText = english.text
      const englishPartial = english.partial
      const legacyJoined = !english.said && joined
      if (
        previous !== undefined &&
        previous.start === start &&
        previous.end === end &&
        previous.endsWith === range.endsWith &&
        previous.english === englishText &&
        previous.englishPartial === englishPartial &&
        previous.joined === legacyJoined &&
        previous.side === side &&
        previous.said === said &&
        previous.lead === lead &&
        previous.secondary === secondary &&
        previous.timing === timing &&
        previous.ack === ack
      ) {
        return previous
      }
      return {
        id: `c${index}`,
        index,
        start,
        end,
        closed,
        endsWith: range.endsWith,
        english: englishText,
        englishPartial,
        joined: legacyJoined,
        side,
        said,
        lead,
        secondary,
        timing,
        ack,
      }
    }
  }

  /** The words of a stream inside [start, end). (A line keeps its previous object when these are the same words.) */
  private wordsIn(words: readonly WordView[], start: number, end: number, prior: readonly WordView[] | undefined): readonly WordView[] {
    let lo = 0
    let hi = words.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (words[mid]!.end <= start) lo = mid + 1
      else hi = mid
    }
    const from = lo
    let to = from
    while (to < words.length && words[to]!.start < end) to++
    if (to === from) return EMPTY_WORDS
    if (prior !== undefined && prior.length === to - from) {
      let same = true
      for (let k = 0; k < prior.length && same; k++) same = prior[k] === words[from + k]
      if (same) return prior
    }
    return words.slice(from, to)
  }

  private line(previous: Chunk | undefined, language: Language, said: boolean, text: string, partial: string, waiting: boolean, done: boolean, words: readonly WordView[], stream: ChunkLine['stream'], settled: number, offset: number): ChunkLine {
    if (previous !== undefined) {
      const before = previous.lead.language === language ? previous.lead : previous.secondary
      if (before.said === said && before.text === text && before.partial === partial && before.waiting === waiting && before.done === done && before.stream === stream && before.settled === settled && before.offset === offset && (before.words === words || sameWords(before.words, words))) return before
    }
    return { language, said, text, partial, waiting, done, settled, words, stream, offset }
  }

  /** `arrived`: when the lead's first and last characters arrived (a translation lead), so the times are the text's, not when it was noticed. */
  private timingOf(index: number, range: ChunkRange, lead: ChunkLine, closed: boolean, at: number, arrived?: { first: number | undefined; last: number | undefined }): ChunkTiming {
    let events = this.events[index]
    if (events === undefined) {
      events = { saidHan: null, saidEnd: -1, openedAt: this.said.arrivals.at(range.start) ?? at, saidClosedAt: null, leadFirstAt: null, leadDoneAt: null }
      this.events[index] = events
    }
    if (closed && events.saidClosedAt === null) events.saidClosedAt = at
    const leadText = lead.text + lead.partial
    if (events.leadFirstAt === null && leadText.trim().length > 0) events.leadFirstAt = lead.said ? events.openedAt : (arrived?.first ?? at)
    if (events.leadDoneAt === null && lead.done && leadText.trim().length > 0) events.leadDoneAt = lead.said ? (events.saidClosedAt ?? at) : (arrived?.last ?? at)
    // Predicted from the said line until the lead is done.
    const saidChars = range.end - range.start
    // A closed chunk's said text is fixed: count its Han characters once.
    let saidHan = events.saidHan
    if (saidHan === null || events.saidEnd !== range.end || !closed) {
      saidHan = 0
      for (let k = range.start; k < range.end; k++) {
        const code = this.said.text.charCodeAt(k)
        if (code >= 0x3400 && code <= 0x9fff) saidHan++
      }
      events.saidHan = saidHan
      events.saidEnd = range.end
    }
    const predicted = lead.language === 'en' ? Math.round(Math.max(saidHan, 1) * READING.enPerHan + (saidChars - saidHan)) : Math.max(1, Math.round((saidChars - saidHan) / READING.enPerHan + saidHan))
    const leadChars = lead.done ? leadText.length : Math.max(leadText.length, lead.said ? leadText.length : predicted)
    const leadHan = lead.language === 'zh' ? (lead.done ? hanCount(leadText) : leadChars) : 0
    const readMs = readingMs(leadChars, leadHan)
    const leadLines = Math.max(1, Math.ceil(leadChars / (lead.language === 'en' ? READING.enPerLine : READING.zhPerLine)))
    let readBy: number | null = null
    if (events.leadFirstAt !== null) {
      readBy = events.leadFirstAt + readMs
      if (events.leadDoneAt !== null) readBy = Math.max(events.leadDoneAt + READING.takeInMs, readBy)
    }
    const p = this.snapshot.chunks[index]?.timing
    if (p !== undefined && p.openedAt === events.openedAt && p.saidClosedAt === events.saidClosedAt && p.leadFirstAt === events.leadFirstAt && p.leadDoneAt === events.leadDoneAt && p.readMs === readMs && p.readBy === readBy && p.leadChars === leadChars && p.leadLines === leadLines) return p
    return { openedAt: events.openedAt, saidClosedAt: events.saidClosedAt, leadFirstAt: events.leadFirstAt, leadDoneAt: events.leadDoneAt, readMs, readBy, leadChars, leadLines }
  }

  private ackFor(index: number, placed: boolean, previous: AckLine | null): AckLine | null {
    if (!placed || this.acks.length === 0) return previous
    const mine = this.acks.filter((ack) => ack.chunk === index)
    if (mine.length === 0) return null
    // Each wording once, newest last, at most three.
    const parts: { id: string; text: string; language: Language }[] = []
    for (const ack of mine) {
      const key = ack.text.trim().toLowerCase()
      const same = parts.findIndex((part) => part.text.trim().toLowerCase() === key)
      if (same >= 0) parts.splice(same, 1)
      parts.push({ id: ack.id, text: ack.text.trim(), language: ack.language, ...(ack.atMs === undefined ? {} : { atMs: ack.atMs }) })
    }
    const shown = parts.slice(-3)
    const fresh: AckLine = { text: shown.map((part) => part.text).join(' · '), language: shown[shown.length - 1]!.language, parts: shown, grew: mine.some((ack) => ack.grew) }
    if (previous !== null && previous.text === fresh.text && previous.grew === fresh.grew && previous.language === fresh.language) return previous
    return fresh
  }

  private publish(snapshot: LineSnapshot): void {
    this.snapshot = snapshot
    for (const listener of this.listeners) listener()
    this.notifySettled()
  }

  private notifySettled(): void {
    if (this.settled && !this.settledBefore) {
      this.settledBefore = true
      for (const listener of [...this.settledListeners]) listener()
    }
  }
}

const isHanWord = (word: WordView) => word.kind === 'word' || word.kind === 'unknown'
/** Tone changes stop at these (annotate's `sameClause`). */
const isClauseBoundary = (token: Token) => token.kind === 'punct' || token.kind === 'latin' || token.kind === 'other'



/** One finished chunk, for a logged line (History): its lines from stored text, no times. */
export interface FinishedChunkInput {
  readonly index: number
  readonly side: TurnSide
  readonly said: Language
  /** Offsets into the line's Chinese (the `text` of `LineView`). */
  readonly start: number
  readonly end: number
  readonly endsWith: ChunkEnd
  /** The chunk's English line. */
  readonly english: string
  readonly joined: boolean
  /** The chunk's Chinese line and its words. */
  readonly chinese: string
  readonly words: readonly WordView[]
}

/** A `Chunk` for a line that is already logged: both lines done, no times. */
export function finishedChunk(input: FinishedChunkInput): Chunk {
  const zhLine: ChunkLine = { language: 'zh', said: input.said === 'zh', text: input.chinese, partial: '', waiting: false, done: true, settled: input.chinese.length, words: input.words, stream: input.said === 'zh' ? 'said' : 'zh', offset: input.start }
  const enLine: ChunkLine = { language: 'en', said: input.said === 'en', text: input.english, partial: '', waiting: false, done: true, settled: input.english.length, words: EMPTY_WORDS, stream: input.said === 'en' ? 'said' : 'en', offset: 0 }
  const lead = input.side === 'roommate' ? enLine : zhLine
  const secondary = input.side === 'roommate' ? zhLine : enLine
  const leadHan = lead.language === 'zh' ? hanCount(lead.text) : 0
  const timing: ChunkTiming = {
    openedAt: 0,
    saidClosedAt: null,
    leadFirstAt: null,
    leadDoneAt: null,
    readMs: readingMs(lead.text.length, leadHan),
    readBy: null,
    leadChars: lead.text.length,
    leadLines: Math.max(1, Math.ceil(lead.text.length / (lead.language === 'en' ? READING.enPerLine : READING.zhPerLine))),
  }
  return {
    id: `c${input.index}`,
    index: input.index,
    start: input.start,
    end: input.end,
    closed: true,
    endsWith: input.endsWith,
    english: input.english,
    englishPartial: '',
    joined: input.joined,
    side: input.side,
    said: input.said,
    lead,
    secondary,
    timing,
    ack: null,
  }
}

