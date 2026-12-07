/**
 * Chunks: a turn shown as short pieces (a sentence, or a clause when a
 * sentence runs long), each with its translation directly over it.
 *
 * `Chunker` splits what was said as it arrives, in either language and in any
 * mix of the two: each chunk has the language of its first run of text that is
 * not an embedded word or two of the other script (calm-transcript 11.4, 11.7).
 * A closed chunk never changes its range or re-breaks. `TranslationAligner`
 * places a translation stream (EN's English, or ZH's Chinese) over the chunks
 * said in the other language, in order; translation already placed under a
 * closed chunk never moves. Every threshold is in `CHUNK_RULES`. See
 * docs/learning-core.md, "Chunks".
 */
import type { Language } from './log'
import type { Token } from './segment'

export const CHUNK_RULES = {
  /** A Chinese chunk closes at a sentence-final mark only once it is this many ems wide (so 嗯。好的… stays together). The design's MIN. */
  minChars: 4,
  /** Once a Chinese chunk is this many ems wide, the next comma-class mark closes it. The design's CLAUSE_MIN. */
  commaAfter: 8,
  /**
   * The widest a Chinese chunk may grow, in ems of its Chinese size (a Han
   * character is 1; a Latin or digit run is `latinEm` a character plus
   * `runEm`). The word that would take it past this opens the next chunk; a
   * word is never split. The design's MAX (calm-transcript 10.17: 20 ems). It
   * was 18 characters before the one-size layout.
   */
  maxChars: 20,
  /** Width of one Latin letter or digit in ems of the Chinese size (calm-transcript 11.4). */
  latinEm: 0.55,
  /** A thin space: between a Han character and a Latin or digit run, and for a space in the text (11.4). */
  thinEm: 0.25,
  /**
   * With no punctuation, break before a clause opener (因为, 所以, a pronoun) or after a final particle when one leaves
   * at least 8 ems, instead of right before the word that passes the cap (the design's rule 5, which is the `false`
   * setting). Measured on the unpunctuated hand-checked paragraphs: see docs/learning-core.md, "Chunks".
   */
  preferClauseBreak: true as boolean,
  /** Marks that end a chunk like a sentence (semicolons too, as in the design's mockup builder). */
  sentenceEnd: '。？！；?!;…',
  /** Clause marks. */
  clauseEnd: '，、：,:',
  /** A run of the other script this long is a switch of language, not an embedded word: Latin words. */
  switchLatinWords: 3,
  /** The same for Han characters inside English. */
  switchHanChars: 4,
  /** English chunks (what the owner said): a sentence end closes once the chunk has this many words. */
  enSentenceWords: 3,
  /** A clause mark closes an English chunk once it has this many words (calm-transcript 10.17). */
  enClauseWords: 5,
  /** A pause closes an English chunk once it has this many words. */
  enPauseWords: 3,
  /** The longest English chunk, in characters (two secondary lines at 20 pt). A Han character counts 2. */
  enMaxChars: 70,
  /** Silence that closes the open chunk (rule 3). */
  pauseMs: 450,
  /** Shorter silence that closes it after a sentence-final particle (rule 4). */
  particlePauseMs: 250,
  /** A sentence end does not close a chunk that opened less than this long ago (speech time) while the next sentence may still fit (12.5). */
  minOpenMs: 1200,
  /** English characters per Chinese character in household speech (median 4.0 over 163 hand-checked lines). */
  englishPerChar: 4.0,
  /** A punctuation or conjunction break in the translation is accepted between these multiples of the expected length. */
  englishMin: 0.5,
  englishMax: 1.8,
  /** A plain word break (no punctuation) is accepted between these multiples, after a chunk that closed on length or a pause. */
  wordMin: 0.9,
  wordMax: 1.4,
  /** A translation this many times longer than expected, with no break, means the translator joined two chunks: the next chunk shares it. */
  englishJoin: 2.2,
  /** Translation lag before any is measured (10.4: L starts at 1.0 s). */
  lagMs: 1000,
  /** The time gate's tolerance: a break may be taken when its source time is at least the chunk's last word minus this (10.4). */
  gateMs: 150,
  /** With no break, the translation moves on at the next word once its source time is this far past the chunk's last word (10.4). */
  forceMs: 1200 as number,
} as const

/** Why a chunk closed. `switch`: the speaker changed language. `open` is the chunk still arriving. */
export type ChunkEnd = 'sentence' | 'clause' | 'length' | 'pause' | 'switch' | 'final' | 'open'

export interface ChunkRange {
  /** UTF-16 offsets into the said text. */
  readonly start: number
  readonly end: number
  readonly endsWith: ChunkEnd
  /** The language this chunk was said in (its first run that is not an embedded word of the other script). */
  readonly language?: Language
}

/** Speech time (ms) of the character at a said-text offset, when the caller gives times. */
export type TimeAt = (offset: number) => number | undefined

const isHanCode = (code: number) => (code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf) || (code >= 0xf900 && code <= 0xfaff)
const isHanText = (text: string) => text.length > 0 && isHanCode(text.charCodeAt(0))

const CLOSERS = '」』”"’）)'
const isSentenceChar = (ch: string) => CHUNK_RULES.sentenceEnd.includes(ch) || ch === '.'
const isClauseChar = (ch: string) => CHUNK_RULES.clauseEnd.includes(ch)
const NOT_COUNTED = /[\s\p{P}]/u
/** Characters that count towards a chunk's length: not punctuation, not space. Han characters take the fast path. */
function counts(text: string, i: number): boolean {
  const code = text.charCodeAt(i)
  if (code >= 0x4e00 && code <= 0x9fff) return true
  if ((code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) return true
  return !NOT_COUNTED.test(text.charAt(i))
}

/** Characters that count (punctuation and spaces excluded). */
export function countChars(text: string, from: number, to: number): number {
  let n = 0
  for (let i = from; i < to; i++) if (counts(text, i)) n++
  return n
}

const isLatinBox = (token: Token) => token.kind === 'latin' || (token.kind === 'number' && !isHanText(token.text))

/**
 * Width of one token in ems of the Chinese size: a Han character is 1, a
 * Latin letter or digit `latinEm`, a space a thin space; punctuation hangs and
 * counts 0. `previous`: the token before it, for the thin space between Han
 * and a Latin or digit run.
 */
export function emWidth(token: Token, previous?: Token): number {
  if (token.kind === 'punct') return 0
  if (token.kind === 'space') return CHUNK_RULES.thinEm
  const latin = isLatinBox(token)
  const own = latin ? token.text.length * CHUNK_RULES.latinEm : token.text.length
  const boundary = previous !== undefined && previous.kind !== 'space' && previous.kind !== 'punct' && isLatinBox(previous) !== latin ? CHUNK_RULES.thinEm : 0
  return own + boundary
}

const SENTENCE_PARTICLES = /^(吗|呢|吧|啊|呀|嘛|啦)$/

/** A token's script for language runs: Han, Latin, or neither (digits, punctuation, spaces). */
const scriptOf = (token: Token): Language | null =>
  token.kind === 'latin' ? 'en' : token.kind === 'word' || token.kind === 'unknown' || (token.kind === 'other' && isHanText(token.text)) ? 'zh' : null

interface Run {
  readonly script: Language
  /** Offset where the run starts. */
  readonly start: number
  /** Latin words, or Han characters. */
  size: number
  /** Width of the run (ems for Han and Latin inside Chinese). */
  ems: number
}

/** The open chunk being measured. */
class Measure {
  ems = 0
  words = 0
  chars = 0
  readonly runs: Run[] = []
  private previous: Token | undefined

  /** Width the token would add. */
  width(token: Token): number {
    return emWidth(token, this.previous)
  }

  add(token: Token): void {
    const script = scriptOf(token)
    const width = emWidth(token, this.previous)
    this.previous = token
    this.ems += width
    if (token.kind !== 'space' && token.kind !== 'punct') this.words += script === 'zh' ? 1 : token.kind === 'latin' || token.kind === 'number' ? 1 : 0
    this.chars += token.kind === 'space' ? 1 : script === 'zh' ? token.text.length * 2 : token.text.length
    if (script === null) return
    const last = this.runs[this.runs.length - 1]
    const size = script === 'zh' ? token.text.length : 1
    if (last !== undefined && last.script === script) {
      last.size += size
      last.ems += width
    } else this.runs.push({ script, start: token.start, size, ems: width })
  }

  /**
   * The chunk's language: its first long run (a clause's worth of one
   * script), else its first run. A short run of the other script is an
   * embedded word: "Amy 说她…" and "明天去 Costco" are Chinese, "好的, let's
   * go to the market" is English.
   */
  language(fallback: Language): Language {
    const runs = this.runs
    for (let i = 0; i < runs.length; i++) if (isLong(runs[i]!)) return runs[i]!.script
    return runs.length > 0 ? runs[0]!.script : fallback
  }

  /** Big enough to stand alone, in its language's measure. */
  standsAlone(language: Language): boolean {
    return language === 'zh' ? this.ems >= CHUNK_RULES.minChars : this.words >= CHUNK_RULES.enSentenceWords
  }
}

const isLong = (run: Run) => (run.script === 'en' ? run.size >= CHUNK_RULES.switchLatinWords : run.size >= CHUNK_RULES.switchHanChars)

/** Words that open a clause: a Chinese chunk with no punctuation breaks before one when it can. */
const CLAUSE_OPENERS = /^(因为|由于|所以|因此|但是|可是|不过|但|然后|接着|如果|要是|虽然|而且|并且|或者|还是|等到|我|你|他|她|我们|你们|他们|她们|咱们)$/
/** Particles that end a clause: a chunk breaks after one when it can. */
const CLAUSE_CLOSERS = /^(了|吧|吗|呢|啊|呀|啦|嘛)$/
/** A preferred break leaves at least this many ems in the chunk. */
const PREFERRED_MIN_CHARS = 8

/**
 * Splits a turn's said text into chunks as it arrives. Feed it the whole text
 * so far each time, with the line's tokens. Closed chunks are never re-broken;
 * only the open chunk at the end changes.
 */
export class Chunker {
  private closed: ChunkRange[] = []
  private openStart = 0
  private text = ''
  private tokens: readonly Token[] = []
  private openLanguage: Language
  private readonly fallback: Language

  /** `language`: what the turn is expected to be said in, used only before any text shows its script. */
  constructor(language: Language = 'zh') {
    this.fallback = language
    this.openLanguage = language
  }

  /**
   * `stableEnd`: offsets at or before this end tokens that will not be
   * re-split (the live line's settled words). A length break waits for one.
   * `timeAt`: speech time of a character, for the minimum open time (12.5);
   * without it that rule is off.
   */
  update(text: string, tokens: readonly Token[], final: boolean, stableEnd: number, timeAt?: TimeAt): void {
    this.text = text
    this.tokens = tokens
    // The engine deleted text that was already in a closed chunk (rare): reopen from there.
    while (this.closed.length > 0 && this.closed[this.closed.length - 1]!.end > text.length) this.openStart = this.closed.pop()!.start
    const limit = final ? text.length : stableEnd
    let k = firstTokenAt(tokens, this.openStart)
    let start = this.openStart
    let measure = new Measure()
    /** A sentence end held open by the minimum open time: where to close if the next sentence does not fit. */
    let deferred = -1
    const close = (end: number, endsWith: ChunkEnd, language: Language) => {
      this.closed.push({ start, end, endsWith, language })
      start = end
      measure = new Measure()
      deferred = -1
    }
    for (; k < tokens.length; k++) {
      const token = tokens[k]!
      if (token.start < start) continue
      const language = measure.runs.length === 0 && scriptOf(token) === null ? this.fallback : measure.language(this.fallback)
      // A switch: a run of the other script has become long. Close before it when what comes before stands alone.
      const script = scriptOf(token)
      if (script !== null && measure.runs.length > 0) {
        const runs = measure.runs
        const last = runs[runs.length - 1]!
        const continues = last.script === script
        const runStart = continues ? last.start : token.start
        const size = (continues ? last.size : 0) + (script === 'zh' ? token.text.length : 1)
        const wasLong = continues && isLong(last)
        const otherBefore = continues ? runs.length >= 2 : true
        if (!wasLong && otherBefore && size >= (script === 'en' ? CHUNK_RULES.switchLatinWords : CHUNK_RULES.switchHanChars) && runStart <= limit) {
          const head = measureRange(tokens, start, runStart)
          const headLanguage = head.language(this.fallback)
          if (headLanguage !== script && head.standsAlone(headLanguage)) {
            close(runStart, 'switch', headLanguage)
            k = firstTokenAt(tokens, start) - 1
            continue
          }
        }
      }
      // Length: close before the word that would take the chunk past its cap.
      const cap = this.capReached(measure, token, language)
      if (cap) {
        if (token.start > limit) break
        const at = deferred > start ? deferred : language === 'zh' && CHUNK_RULES.preferClauseBreak ? preferredBreak(text, tokens, start, token.start, limit) : token.start
        if (at > start) {
          close(at, deferred > start ? 'sentence' : 'length', language)
          k = firstTokenAt(tokens, start) - 1
          continue
        }
      }
      measure.add(token)
      if (token.kind !== 'punct') continue
      const mark = markOf(text, token)
      if (mark === null) continue
      let end = token.end
      // Closing quotes and further marks right after belong to this chunk.
      while (k + 1 < tokens.length && tokens[k + 1]!.kind === 'punct' && tokens[k + 1]!.start === end && [...tokens[k + 1]!.text].every((ch) => CLOSERS.includes(ch) || isSentenceChar(ch))) {
        k++
        end = tokens[k]!.end
      }
      const lang = measure.language(this.fallback)
      // A mark inside a short run of the other script that goes on to be long ("我刚下班， so tired, man."): the switch closes before the run instead.
      const tailRun = measure.runs[measure.runs.length - 1]
      if (tailRun !== undefined && tailRun.script !== lang && !isLong(tailRun) && tailRun.start <= limit && runGrowsLong(tokens, k + 1, tailRun)) {
        const head = measureRange(tokens, start, tailRun.start)
        const headLanguage = head.language(this.fallback)
        if (headLanguage !== tailRun.script && head.standsAlone(headLanguage)) {
          close(tailRun.start, 'switch', headLanguage)
          k = firstTokenAt(tokens, start) - 1
          continue
        }
      }
      if (mark === 'sentence' && (lang === 'zh' ? measure.ems >= CHUNK_RULES.minChars : measure.words >= CHUNK_RULES.enSentenceWords)) {
        // 12.5: a sentence end soon after the chunk opened keeps it open when the next sentence fits. That is decided
        // as soon as the text after the mark arrives, so nothing shown in this chunk ever moves to the next one.
        if (timeAt !== undefined && !final && lang === 'zh' && tooSoon(timeAt, start, end) && nextSentenceFits(tokens, k + 1, measure)) {
          deferred = end
          continue
        }
        close(end, 'sentence', lang)
      } else if (mark === 'clause' && deferred < 0 && (lang === 'zh' ? measure.ems >= CHUNK_RULES.commaAfter : measure.words >= CHUNK_RULES.enClauseWords)) {
        close(end, 'clause', lang)
      }
    }
    this.openStart = start
    this.openLanguage = measure.runs.length > 0 ? measure.language(this.fallback) : this.lastLanguage()
    if (final && start < text.length && countChars(text, start, text.length) > 0) {
      this.closed.push({ start, end: text.length, endsWith: 'final', language: measure.language(this.fallback) })
      this.openStart = text.length
    }
  }

  /**
   * A pause in speech of `gapMs` (default: long enough). Closes the open chunk
   * when it stands alone (rule 3), or after a sentence-final particle on a
   * shorter pause (rule 4). Returns true when it closed one.
   */
  pause(gapMs = Number.POSITIVE_INFINITY): boolean {
    const { text, openStart } = this
    if (openStart >= text.length) return false
    const measure = measureRange(this.tokens, openStart, text.length)
    const language = measure.language(this.fallback)
    if (!measure.standsAlone(language)) return false
    if (gapMs < CHUNK_RULES.pauseMs) {
      if (gapMs < CHUNK_RULES.particlePauseMs || language !== 'zh') return false
      const last = lastWord(this.tokens, openStart, text.length)
      if (last === undefined || !SENTENCE_PARTICLES.test(last.text)) return false
    }
    this.closed.push({ start: openStart, end: text.length, endsWith: 'pause', language })
    this.openStart = text.length
    return true
  }

  /** Closed chunks, then the open one if it has any text. */
  ranges(): ChunkRange[] {
    const out = this.closed.slice()
    if (this.openStart < this.text.length && this.text.slice(this.openStart).trim().length > 0) out.push({ start: this.openStart, end: this.text.length, endsWith: 'open', language: this.openLanguage })
    return out
  }

  private lastLanguage(): Language {
    return this.closed[this.closed.length - 1]?.language ?? this.fallback
  }

  private capReached(measure: Measure, token: Token, language: Language): boolean {
    if (token.kind === 'space' || token.kind === 'punct') return false
    if (language === 'zh') return measure.ems > 0 && measure.ems + measure.width(token) > CHUNK_RULES.maxChars + 1e-9
    const width = scriptOf(token) === 'zh' ? token.text.length * 2 : token.text.length
    return measure.words > 0 && measure.chars + width > CHUNK_RULES.enMaxChars
  }
}

/** True when the run `run` (ending at token `from` - 1) continues in the visible text until it is long. */
function runGrowsLong(tokens: readonly Token[], from: number, run: Run): boolean {
  let size = run.size
  for (let k = from; k < tokens.length; k++) {
    const token = tokens[k]!
    const script = scriptOf(token)
    if (script === null) continue
    if (script !== run.script) return false
    size += script === 'zh' ? token.text.length : 1
    if (size >= (script === 'en' ? CHUNK_RULES.switchLatinWords : CHUNK_RULES.switchHanChars)) return true
  }
  return false
}

function firstTokenAt(tokens: readonly Token[], offset: number): number {
  let lo = 0
  let hi = tokens.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (tokens[mid]!.start < offset) lo = mid + 1
    else hi = mid
  }
  return lo
}

function measureRange(tokens: readonly Token[], from: number, to: number): Measure {
  const measure = new Measure()
  for (let k = firstTokenAt(tokens, from); k < tokens.length && tokens[k]!.start < to; k++) measure.add(tokens[k]!)
  return measure
}

function lastWord(tokens: readonly Token[], from: number, to: number): Token | undefined {
  for (let k = tokens.length - 1; k >= 0; k--) {
    const token = tokens[k]!
    if (token.end > to) continue
    if (token.start < from) return undefined
    if (token.kind !== 'punct' && token.kind !== 'space') return token
  }
  return undefined
}

/** 'sentence', 'clause' or null for a punctuation token. An ASCII full stop between digits is a decimal point. */
function markOf(text: string, token: Token): 'sentence' | 'clause' | null {
  let clause = false
  for (let i = token.start; i < token.end; i++) {
    const ch = text.charAt(i)
    if (ch === '.') {
      if (/\d/.test(text.charAt(i - 1)) && /\d/.test(text.charAt(i + 1))) continue
      return 'sentence'
    }
    if (isSentenceChar(ch)) return 'sentence'
    if (isClauseChar(ch)) clause = true
  }
  return clause ? 'clause' : null
}

/** The chunk opened (its first character) less than `minOpenMs` before its sentence end (the mark's character) arrived on screen. */
function tooSoon(timeAt: TimeAt, start: number, end: number): boolean {
  const opened = timeAt(start)
  const now = timeAt(Math.max(start, end - 1))
  return opened !== undefined && now !== undefined && now - opened < CHUNK_RULES.minOpenMs
}

/**
 * After a sentence end at token `from` - 1: true while nothing has arrived
 * after it yet (wait for the next text), or when the next sentence has
 * already arrived whole and fits under the cap with what the chunk holds.
 */
function nextSentenceFits(tokens: readonly Token[], from: number, measure: Measure): boolean {
  let ems = measure.ems
  let previous: Token | undefined
  let any = false
  for (let k = from; k < tokens.length; k++) {
    const token = tokens[k]!
    if (token.kind === 'space') continue
    any = true
    ems += emWidth(token, previous)
    previous = token
    if (ems > CHUNK_RULES.maxChars + 1e-9) return false
    if (token.kind === 'punct' && [...token.text].some(isSentenceChar)) return true
  }
  return !any
}

/**
 * Where a Chinese chunk with no punctuation closes when the next word would
 * pass the cap (`before`): the latest settled token end that leaves at least
 * `minChars`, preferring one before a clause opener (因为, 所以, a pronoun…) or
 * after a final particle (了 吧 …) that leaves at least 8 ems. `start` when
 * there is none yet.
 */
function preferredBreak(text: string, tokens: readonly Token[], start: number, before: number, limit: number): number {
  let latest = start
  let best = start
  let bestScore = -1
  let ems = 0
  for (let k = firstTokenAt(tokens, start); k < tokens.length; k++) {
    const token = tokens[k]!
    if (token.end > before || token.end > limit) break
    ems += emWidth(token, k > 0 && tokens[k - 1]!.start >= start ? tokens[k - 1] : undefined)
    if (ems < CHUNK_RULES.minChars) continue
    latest = token.end
    if (ems < PREFERRED_MIN_CHARS) continue
    const next = tokens[k + 1]
    const score = next !== undefined && CLAUSE_OPENERS.test(next.text) ? 2 : CLAUSE_CLOSERS.test(token.text) ? 1 : 0
    if (score > 0 && score >= bestScore) {
      best = token.end
      bestScore = score
    }
  }
  void text
  return bestScore > 0 ? best : latest
}

/** Chunks of a finished text in one call (logged lines, History). */
export function chunkFinal(text: string, tokens: readonly Token[], language: Language = 'zh'): ChunkRange[] {
  const chunker = new Chunker(language)
  chunker.update(text, tokens, true, text.length)
  return chunker.ranges()
}

/** Index of the chunk containing offset `at` (the last chunk when past the end). */
export function chunkIndexAt(ranges: readonly ChunkRange[], at: number): number {
  for (let k = 0; k < ranges.length; k++) if (at < ranges[k]!.end) return k
  return Math.max(0, ranges.length - 1)
}

// ---------------------------------------------------------------------------
// Translation

/** Chinese words that open a clause, and the English words that usually translate them. */
const CUES: readonly (readonly [RegExp, RegExp])[] = [
  [/^(因为|由于)/, /^(because|since|as)\b/i],
  [/^(所以|因此)/, /^(so|therefore)\b/i],
  [/^(但是|可是|不过|但)/, /^(but|however|though)\b/i],
  [/^(然后|接着)/, /^(then|and then|after that)\b/i],
  [/^(如果|要是)/, /^(if)\b/i],
  [/^(虽然)/, /^(although|though)\b/i],
  [/^(而且|并且)/, /^(and|also|plus)\b/i],
  [/^(或者|还是)/, /^(or)\b/i],
  [/^(等|等到)/, /^(when|once|until)\b/i],
  [/^(我们|咱们)/, /^((and|so|but) )?(we|us|let's)\b/i],
  [/^(你们)/, /^((and|so|but) )?(you|you guys)\b/i],
  [/^(他们|她们)/, /^((and|so|but) )?(they|them)\b/i],
  [/^我/, /^((and|so|but) )?(i|i'm|i'll|i've|me|my)\b/i],
  [/^你/, /^((and|so|but) )?(you|you're|you'll|your)\b/i],
  [/^他/, /^((and|so|but) )?(he|he's|he'll|him|his)\b/i],
  [/^她/, /^((and|so|but) )?(she|she's|she'll|her)\b/i],
]

/** The same cues the other way: the next English chunk opens with "because", so its Chinese opens with 因为. */
const CUES_TO_ZH: readonly (readonly [RegExp, RegExp])[] = CUES.map(([zh, en]) => [en, zh] as const)

export interface AlignedChunk {
  /** Translation settled under this chunk. */
  readonly english: string
  /** Translation still arriving under this chunk. */
  readonly englishPartial: string
  /** No translation of its own: it shares the one of the chunk before it. */
  readonly joined: boolean
}

interface Break {
  readonly at: number
  /** 'over': a punctuation break already far longer than the group's source (the translator joined two chunks). */
  readonly kind: 'mark' | 'word' | 'over'
}

/** Timing for the time gate of calm-transcript 10.4. All on one clock (the caller's). */
export interface AlignTiming {
  /** Arrival time of the translation character at an offset of the translation text. */
  readonly translationAt: (offset: number) => number | undefined
  /** Arrival time of the last word of source chunk `index` (into the ranges passed). */
  readonly sourceEndAt: (index: number) => number | undefined
  /** How far the translation text runs behind the source text it translates (L), in ms. */
  readonly lagMs: number
}

export interface AlignOptions {
  /** The turn has chunks after the last of these ranges (said in the other language), so the last range's group can settle. */
  readonly moreAfter?: boolean
  /** Token ends of a Chinese translation, where a plain word break may fall (Chinese has no spaces). */
  readonly wordEnds?: (offset: number) => boolean
  readonly timing?: AlignTiming
}

/**
 * Places a translation stream under the chunks it translates, in order.
 * Translation placed under a closed chunk never moves. `target` is the
 * translation's language: 'en' (EN's English for Chinese chunks, the default)
 * or 'zh' (ZH's Chinese for English chunks).
 */
export class TranslationAligner {
  readonly target: Language
  private readonly placed: string[] = []
  /** Offsets into the translation text of each chunk's settled piece. */
  private readonly spans: { start: number; end: number }[] = []
  private readonly joined: boolean[] = []
  /** First chunk of the group the translation is arriving for, and the last chunk in that group. */
  private head = 0
  private tail = 0
  /** Translation characters already settled. */
  private consumed = 0
  private partial = ''
  private partialStart = 0
  private waiting = ''

  constructor(target: Language = 'en') {
    this.target = target
  }

  /**
   * `source` is the said text (for chunk lengths and the first word of the
   * next chunk); `ranges` are the chunks this stream translates, in order.
   * `translation` is the whole translation so far.
   */
  update(source: string, ranges: readonly ChunkRange[], translation: string, translationFinal: boolean, sourceFinal: boolean, options: AlignOptions = {}): void {
    if (translation.length === 0 && this.consumed === 0) {
      // Nothing to place yet (the usual state while the speech streams ahead of its translation).
      this.partial = ''
      this.waiting = ''
      this.partialStart = 0
      return
    }
    const moreAfter = options.moreAfter === true
    let rest = translation.length > this.consumed ? translation.slice(this.consumed) : ''
    for (;;) {
      if (this.tail >= ranges.length) break
      const last = ranges[this.tail]!
      const next = ranges[this.tail + 1]
      // The group's own chunks must be closed; something must follow it, so its translation can settle.
      if (last.endsWith === 'open' || (next === undefined && !moreAfter)) break
      const cut = this.findBreak(source, ranges, rest, options)
      if (cut !== undefined && cut.kind !== 'over') {
        rest = this.advance(rest, cut.at, translation)
        if (next === undefined) {
          // The rest belongs to a chunk said in the other language later on; it waits until a chunk of this language follows.
          this.head = this.tail + 1
          this.tail = this.head
          break
        }
        continue
      }
      // The translation ran past this group's length without a break (or its first break came far too late):
      // the translator joined it with the next chunk, which shares this translation.
      if (next !== undefined && (cut?.kind === 'over' || this.measure(rest.trim()) > CHUNK_RULES.englishJoin * this.expected(source, ranges)) && next.endsWith !== 'open') {
        this.joined[this.tail + 1] = true
        this.tail++
        continue
      }
      // The time gate's force (10.4): the translation is well past this chunk's last word with no break; move on at a word.
      const forced = options.timing === undefined ? undefined : this.forcedBreak(rest, ranges, options)
      if (forced !== undefined) {
        rest = this.advance(rest, forced, translation)
        if (next === undefined) {
          this.head = this.tail + 1
          this.tail = this.head
          break
        }
        continue
      }
      break
    }
    const allClosed = ranges.length > 0 && ranges[ranges.length - 1]!.endsWith !== 'open'
    if (translationFinal && sourceFinal && allClosed) {
      if (this.head < ranges.length) {
        this.settle(rest, this.consumed)
        this.consumed = translation.length
        for (let k = this.tail + 1; k < ranges.length; k++) this.joined[k] = true
        this.tail = ranges.length - 1
        this.head = ranges.length
      }
      this.partial = ''
      this.waiting = ''
      return
    }
    // A closed group shows only up to its own break; the translation after it waits until the next chunk exists.
    const headRange = ranges[this.tail]
    this.partialStart = this.consumed
    if (headRange !== undefined && headRange.endsWith !== 'open') {
      const cut = this.findBreak(source, ranges, rest, options)
      const at = cut === undefined ? rest.length : cut.at
      this.partial = rest.slice(0, at)
      this.waiting = rest.slice(at).trimStart()
    } else if (headRange === undefined && ranges.length > 0) {
      // Past the last chunk of this language: the rest waits for the next one.
      this.partial = ''
      this.waiting = rest.trimStart()
    } else {
      this.partial = rest
      this.waiting = ''
    }
  }

  /** Translation per chunk, aligned with `ranges` from the last `update`. */
  chunks(count: number): AlignedChunk[] {
    const out: AlignedChunk[] = []
    for (let k = 0; k < count; k++) out.push({ english: this.englishOf(k), englishPartial: this.partialOf(k), joined: this.joinedOf(k) })
    return out
  }

  /** Translation settled under chunk `k`. */
  englishOf(k: number): string {
    return this.placed[k] ?? ''
  }

  /** Translation still arriving under chunk `k`. */
  partialOf(k: number): string {
    return k === this.head ? this.partial : ''
  }

  /** Offsets into the translation text of chunk `k`'s settled and arriving text (empty when it has none). */
  spanOf(k: number): { readonly start: number; readonly end: number } {
    const settled = this.spans[k]
    if (k === this.head && this.partial.length > 0) {
      const from = settled?.start ?? this.partialStart + (this.partial.length - this.partial.trimStart().length)
      return { start: from, end: this.partialStart + this.partial.trimEnd().length }
    }
    return settled ?? { start: 0, end: 0 }
  }

  /** Chunk `k` shares the translation of the chunk before it. */
  joinedOf(k: number): boolean {
    return this.joined[k] === true
  }

  /** True once chunk `k`'s translation is complete (the aligner moved past it, or everything is final). */
  doneOf(k: number): boolean {
    return k < this.head
  }

  /** Translation that arrived ahead of the chunk it belongs to. */
  get englishWaiting(): string {
    return this.waiting
  }

  private advance(rest: string, at: number, translation: string): string {
    this.settle(rest.slice(0, at), this.consumed)
    const skip = at + (rest.slice(at).length - rest.slice(at).trimStart().length)
    this.consumed += skip
    void translation
    this.head = this.tail + 1
    this.tail = this.head
    return rest.slice(skip)
  }

  private settle(text: string, from: number): void {
    const piece = text.trim()
    if (piece.length === 0) return
    const start = from + (text.length - text.trimStart().length)
    const before = this.placed[this.head] ?? ''
    const joiner = this.target === 'zh' ? '' : ' '
    this.placed[this.head] = before.length === 0 ? piece : `${before}${joiner}${piece}`
    const span = this.spans[this.head]
    this.spans[this.head] = { start: span?.start ?? start, end: start + piece.length }
  }

  /** Length in the translation's own measure: characters for English, counted characters for Chinese. */
  private measure(text: string): number {
    return this.target === 'zh' ? countChars(text, 0, text.length) : text.length
  }

  private expected(source: string, ranges: readonly ChunkRange[]): number {
    let chars = 0
    for (let k = this.head; k <= this.tail; k++) {
      const range = ranges[k]!
      // English source: its length with spaces and marks (as the 4.0 was measured); Chinese source: counted characters.
      chars += this.target === 'zh' ? source.slice(range.start, range.end).trim().length : countChars(source, range.start, range.end)
    }
    // Chinese → English: about 4 English characters per Chinese character. English → Chinese: the inverse.
    return Math.max(1, this.target === 'zh' ? chars / CHUNK_RULES.englishPerChar : chars * CHUNK_RULES.englishPerChar)
  }

  /** Arrival-time gate: a break may be taken only once its source time reaches the target chunk's last word (10.4). */
  private gateOpen(at: number, ranges: readonly ChunkRange[], options: AlignOptions): boolean {
    const timing = options.timing
    if (timing === undefined) return true
    const arrived = timing.translationAt(this.consumed + Math.max(0, at - 1))
    const sourceEnd = timing.sourceEndAt(this.tail)
    if (arrived === undefined || sourceEnd === undefined) return true
    void ranges
    return arrived - timing.lagMs >= sourceEnd - CHUNK_RULES.gateMs
  }

  /** The 10.4 force: the first word boundary whose source time is more than `forceMs` past the chunk's last word. */
  private forcedBreak(rest: string, ranges: readonly ChunkRange[], options: AlignOptions): number | undefined {
    const timing = options.timing!
    const sourceEnd = timing.sourceEndAt(this.tail)
    if (sourceEnd === undefined || ranges[this.tail]!.endsWith === 'open') return undefined
    for (let i = 1; i < rest.length; i++) {
      const boundary = this.target === 'zh' ? options.wordEnds?.(this.consumed + i) === true : rest.charAt(i) === ' '
      if (!boundary) continue
      const arrived = timing.translationAt(this.consumed + i)
      if (arrived !== undefined && arrived - timing.lagMs > sourceEnd + CHUNK_RULES.forceMs && rest.slice(0, i).trim().length > 0 && rest.length > i + 1) return i
    }
    return undefined
  }

  /** The first acceptable break in `rest` for the current group, or undefined when none has arrived yet. */
  private findBreak(source: string, ranges: readonly ChunkRange[], rest: string, options: AlignOptions): Break | undefined {
    const last = ranges[this.tail]!
    const next = ranges[this.tail + 1]
    const expected = this.expected(source, ranges)
    const nextText = next === undefined ? '' : source.slice(next.start, next.end)
    const zh = this.target === 'zh'
    const cue = (zh ? CUES_TO_ZH : CUES).find(([from]) => from.test(nextText))?.[1]
    const sentenceOnly = last.endsWith === 'sentence'
    const words = last.endsWith === 'length' || last.endsWith === 'pause' || last.endsWith === 'switch'
    let bestWord: Break | undefined
    let bestWordDistance = Infinity
    for (let i = 0; i < rest.length; i++) {
      const ch = rest.charAt(i)
      let at = -1
      let kind: Break['kind'] = 'mark'
      if (zh) {
        if ('。？！…?!'.includes(ch)) {
          at = i + 1
          while (at < rest.length && /[。？！…?!”"’）)」』]/.test(rest.charAt(at))) at++
        } else if (!sentenceOnly && '，、；：;:,—'.includes(ch)) {
          at = i + 1
        } else if (i > 0 && isHanCode(rest.charCodeAt(i)) && options.wordEnds?.(this.consumed + i) === true) {
          if (!sentenceOnly && cue !== undefined && cue.test(rest.slice(i))) at = i
          else if (words && rest.length > i + 1) {
            at = i
            kind = 'word'
          }
        }
      } else if (/[.?!]/.test(ch)) {
        at = i + 1
        while (at < rest.length && /[.?!"')\]’”]/.test(rest.charAt(at))) at++
        if (at < rest.length && !/\s/.test(rest.charAt(at))) at = -1
      } else if (!sentenceOnly && /[,;:—–]/.test(ch) && (i + 1 >= rest.length || /\s/.test(rest.charAt(i + 1)))) {
        at = i + 1
      } else if (ch === ' ' && i > 0) {
        if (!sentenceOnly && cue !== undefined && cue.test(rest.slice(i + 1))) at = i
        else if (words && rest.length > i + 1) {
          at = i
          kind = 'word'
        }
      }
      if (at < 0) continue
      const ratio = this.measure(rest.slice(0, at).trim()) / expected
      if (kind === 'word') {
        // A bare word break is the last resort: remember the one nearest the expected length.
        if (ratio >= CHUNK_RULES.wordMin && ratio <= CHUNK_RULES.wordMax && Math.abs(ratio - 1) < bestWordDistance && this.gateOpen(at, ranges, options)) {
          bestWord = { at, kind }
          bestWordDistance = Math.abs(ratio - 1)
        }
        continue
      }
      if (ratio > CHUNK_RULES.englishMax) return { at, kind: 'over' }
      if (ratio >= CHUNK_RULES.englishMin && this.gateOpen(at, ranges, options)) return { at, kind }
    }
    // Only once the translation has run past every word break's window without a mark, take the best word break.
    if (bestWord !== undefined && this.measure(rest.trim()) / expected > CHUNK_RULES.wordMax) return bestWord
    return undefined
  }
}

/** Places a turn's English stream under its Chinese chunks (the original class; a `TranslationAligner` with target 'en'). */
export class EnglishAligner extends TranslationAligner {
  constructor() {
    super('en')
  }

  /**
   * `chinese` is the turn's Chinese (for chunk lengths and the first word of
   * the next chunk). `english` is the whole translation so far.
   */
  override update(chinese: string, ranges: readonly ChunkRange[], english: string, englishFinal: boolean, chineseFinal: boolean, options: AlignOptions = {}): void {
    super.update(chinese, ranges, english, englishFinal, chineseFinal, options)
  }
}

/** Aligns a finished turn's English with its chunks in one call. */
export function alignFinal(chinese: string, ranges: readonly ChunkRange[], english: string): AlignedChunk[] {
  const aligner = new EnglishAligner()
  aligner.update(chinese, ranges, english, true, true)
  return aligner.chunks(ranges.length)
}

/** Aligns a finished translation (either direction) with the chunks it translates, in one call. */
export function alignTranslation(source: string, ranges: readonly ChunkRange[], translation: string, target: Language, wordEnds?: (offset: number) => boolean): AlignedChunk[] {
  const aligner = new TranslationAligner(target)
  aligner.update(source, ranges, translation, true, true, wordEnds === undefined ? {} : { wordEnds })
  return aligner.chunks(ranges.length)
}
