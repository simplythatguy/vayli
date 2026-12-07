/**
 * Chunks: a turn's Chinese shown as short pieces (a sentence, or a clause when
 * a sentence runs long), each with its English directly under it.
 *
 * `Chunker` splits the Chinese as it arrives. A closed chunk never changes its
 * range or re-breaks. `EnglishAligner` places the turn's translation stream
 * under the chunks in order. English already placed under a closed chunk never
 * moves. Every threshold is in `CHUNK_RULES`. See docs/learning-core.md,
 * "Chunks".
 */
import type { Token } from './segment'

export const CHUNK_RULES = {
  /** A chunk closes at a sentence-final mark only once it has this many characters (so 嗯。好的… stays together). */
  minChars: 4,
  /** Once a chunk has this many characters, the next comma-class mark closes it (the design's CLAUSE_MIN). */
  commaAfter: 8,
  /** Past this many characters with no mark, the chunk closes at the last settled word boundary. */
  maxChars: 18,
  /** Marks that end a chunk like a sentence (semicolons too, as in the design's mockup builder). */
  sentenceEnd: '。？！；?!;…',
  /** Clause marks. */
  clauseEnd: '，、：,:',
  /** English characters per Chinese character in household speech (median 4.0 over 163 hand-checked lines). */
  englishPerChar: 4.0,
  /** A punctuation or conjunction break in the English is accepted between these multiples of the expected length. */
  englishMin: 0.5,
  englishMax: 1.8,
  /** A plain word break (no punctuation) is accepted between these multiples, after a chunk that closed on length or a pause. */
  wordMin: 0.9,
  wordMax: 1.4,
  /** English this many times longer than expected, with no break, means the translator joined two chunks: the next chunk shares it. */
  englishJoin: 2.2,
} as const

/** Why a chunk closed. `open` is the chunk still arriving. */
export type ChunkEnd = 'sentence' | 'clause' | 'length' | 'pause' | 'final' | 'open'

export interface ChunkRange {
  /** UTF-16 offsets into the turn's Chinese. */
  readonly start: number
  readonly end: number
  readonly endsWith: ChunkEnd
}

const CLOSERS = '」』”"’）)'
const isSentenceMark = (text: string, i: number) => {
  const ch = text.charAt(i)
  if (CHUNK_RULES.sentenceEnd.includes(ch)) return true
  // An ASCII full stop, but not a decimal point.
  return ch === '.' && !(/\d/.test(text.charAt(i - 1)) && /\d/.test(text.charAt(i + 1)))
}
const isClauseMark = (ch: string) => CHUNK_RULES.clauseEnd.includes(ch)
const NOT_COUNTED = /[\s\p{P}]/u
/** Characters that count towards a chunk's length: not punctuation, not space. Han characters take the fast path. */
function counts(text: string, i: number): boolean {
  const code = text.charCodeAt(i)
  if (code >= 0x4e00 && code <= 0x9fff) return true
  if ((code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) return true
  return !NOT_COUNTED.test(text.charAt(i))
}

function countChars(text: string, from: number, to: number): number {
  let n = 0
  for (let i = from; i < to; i++) if (counts(text, i)) n++
  return n
}

/**
 * Splits a turn's Chinese into chunks as it arrives. Feed it the whole text
 * so far each time (with the line's tokens, for word boundaries). Closed
 * chunks are never re-broken; only the open chunk at the end changes.
 */
export class Chunker {
  private closed: ChunkRange[] = []
  private openStart = 0
  private text = ''

  /**
   * `stableEnd`: offsets at or before this end tokens that will not be
   * re-split (the live line's settled words). A length break waits for one.
   */
  update(text: string, tokens: readonly Token[], final: boolean, stableEnd: number): void {
    this.text = text
    // The engine deleted text that was already in a closed chunk (rare): reopen from there.
    while (this.closed.length > 0 && this.closed[this.closed.length - 1]!.end > text.length) this.openStart = this.closed.pop()!.start
    let start = this.openStart
    let count = 0
    let i = start
    while (i < text.length) {
      const ch = text.charAt(i)
      if (isSentenceMark(text, i)) {
        let end = i + 1
        while (end < text.length && (isSentenceMark(text, end) || CLOSERS.includes(text.charAt(end)))) end++
        if (count >= CHUNK_RULES.minChars) {
          this.closed.push({ start, end, endsWith: 'sentence' })
          start = end
          count = 0
        }
        i = end
        continue
      }
      if (isClauseMark(ch)) {
        i++
        if (count >= CHUNK_RULES.commaAfter) {
          this.closed.push({ start, end: i, endsWith: 'clause' })
          start = i
          count = 0
        }
        continue
      }
      if (counts(text, i)) count++
      i++
      if (count > CHUNK_RULES.maxChars) {
        const limit = final ? text.length : stableEnd
        const at = lengthBreak(text, tokens, start, Math.min(i, limit))
        if (at > start) {
          this.closed.push({ start, end: at, endsWith: 'length' })
          start = at
          count = countChars(text, at, i)
        }
      }
    }
    this.openStart = start
    if (final && start < text.length && countChars(text, start, text.length) > 0) {
      this.closed.push({ start, end: text.length, endsWith: 'final' })
      this.openStart = text.length
    }
  }

  /** A pause in speech closes the open chunk when it is long enough to stand alone. Returns true when it closed one. */
  pause(): boolean {
    const { text, openStart } = this
    if (countChars(text, openStart, text.length) < CHUNK_RULES.minChars) return false
    this.closed.push({ start: openStart, end: text.length, endsWith: 'pause' })
    this.openStart = text.length
    return true
  }

  /** Closed chunks, then the open one if it has any text. */
  ranges(): ChunkRange[] {
    const out = this.closed.slice()
    if (this.openStart < this.text.length && this.text.slice(this.openStart).trim().length > 0) out.push({ start: this.openStart, end: this.text.length, endsWith: 'open' })
    return out
  }
}

/** Words that open a clause: a chunk without punctuation breaks before one when it can. */
const CLAUSE_OPENERS = /^(因为|由于|所以|因此|但是|可是|不过|但|然后|接着|如果|要是|虽然|而且|并且|或者|还是|等到|我|你|他|她|我们|你们|他们|她们|咱们)$/
/** Particles that end a clause: a chunk breaks after one when it can. */
const CLAUSE_CLOSERS = /^(了|吧|吗|呢|啊|呀|啦|嘛)$/
/** A preferred break leaves at least this many characters in the chunk. */
const PREFERRED_MIN_CHARS = 8

/**
 * Where a chunk with no punctuation closes: a token end in (start, to] that
 * leaves at least `minChars` characters, preferring one before a clause
 * opener (因为, 所以, a pronoun…), then one after a final particle (了 吧 …),
 * then the latest. `start` when there is none.
 */
function lengthBreak(text: string, tokens: readonly Token[], start: number, to: number): number {
  let latest = start
  let best = start
  let bestScore = -1
  for (let k = 0; k < tokens.length; k++) {
    const end = tokens[k]!.end
    if (end <= start) continue
    if (end > to) break
    const chars = countChars(text, start, end)
    if (chars < CHUNK_RULES.minChars) continue
    latest = end
    if (chars < PREFERRED_MIN_CHARS) continue
    const next = tokens[k + 1]
    const score = next !== undefined && CLAUSE_OPENERS.test(next.text) ? 2 : CLAUSE_CLOSERS.test(tokens[k]!.text) ? 1 : 0
    if (score > 0 && score >= bestScore) {
      best = end
      bestScore = score
    }
  }
  return bestScore > 0 ? best : latest
}

/** Chunks of a finished text in one call (logged lines, History). */
export function chunkFinal(text: string, tokens: readonly Token[]): ChunkRange[] {
  const chunker = new Chunker()
  chunker.update(text, tokens, true, text.length)
  return chunker.ranges()
}

/** Index of the chunk containing offset `at` (the last chunk when past the end). */
export function chunkIndexAt(ranges: readonly ChunkRange[], at: number): number {
  for (let k = 0; k < ranges.length; k++) if (at < ranges[k]!.end) return k
  return Math.max(0, ranges.length - 1)
}

// ---------------------------------------------------------------------------
// English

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

export interface AlignedChunk {
  /** English settled under this chunk. */
  readonly english: string
  /** English still arriving under this chunk. */
  readonly englishPartial: string
  /** No English of its own: it shares the English of the chunk before it. */
  readonly joined: boolean
}

interface Break {
  readonly at: number
  /** 'over': a punctuation break already far longer than the group's Chinese (the translator joined two chunks). */
  readonly kind: 'mark' | 'word' | 'over'
}

/** Places a turn's translation stream under its chunks, in order. English placed under a closed chunk never moves. */
export class EnglishAligner {
  private readonly english: string[] = []
  private readonly joined: boolean[] = []
  /** First chunk of the group the English is arriving for, and the last chunk in that group. */
  private head = 0
  private tail = 0
  /** English characters already settled. */
  private consumed = 0
  private partial = ''
  private waiting = ''

  /**
   * `chinese` is the turn's Chinese (for chunk lengths and the first word of
   * the next chunk). `english` is the whole translation so far.
   */
  update(chinese: string, ranges: readonly ChunkRange[], english: string, englishFinal: boolean, chineseFinal: boolean): void {
    if (english.length === 0 && this.consumed === 0) {
      // Nothing to place yet (the usual state while the Chinese streams ahead of its translation).
      this.partial = ''
      this.waiting = ''
      return
    }
    let rest = english.length > this.consumed ? english.slice(this.consumed) : ''
    for (;;) {
      if (this.tail >= ranges.length) break
      const last = ranges[this.tail]!
      const next = ranges[this.tail + 1]
      // The group's own chunks must be closed; the next chunk only has to exist, so its English can stream under it at once.
      if (last.endsWith === 'open' || next === undefined) break
      const cut = this.findBreak(chinese, ranges, rest)
      if (cut !== undefined && cut.kind !== 'over') {
        this.settle(rest.slice(0, cut.at))
        const skip = cut.at + (rest.slice(cut.at).length - rest.slice(cut.at).trimStart().length)
        this.consumed += skip
        rest = rest.slice(skip)
        this.head = this.tail + 1
        this.tail = this.head
        continue
      }
      // The English ran past this group's length without a break (or its first break came far too late):
      // the translator joined it with the next chunk, which shares this English.
      if ((cut?.kind === 'over' || rest.trim().length > CHUNK_RULES.englishJoin * this.expected(chinese, ranges)) && next.endsWith !== 'open') {
        this.joined[this.tail + 1] = true
        this.tail++
        continue
      }
      break
    }
    const allClosed = ranges.length > 0 && ranges[ranges.length - 1]!.endsWith !== 'open'
    if (englishFinal && chineseFinal && allClosed) {
      if (this.head < ranges.length) {
        this.settle(rest)
        this.consumed = english.length
        for (let k = this.tail + 1; k < ranges.length; k++) this.joined[k] = true
        this.tail = ranges.length - 1
      }
      this.partial = ''
      this.waiting = ''
      return
    }
    // A closed group shows only up to its own break; English after it waits until the next chunk closes.
    const headRange = ranges[this.tail]
    if (headRange !== undefined && headRange.endsWith !== 'open') {
      const cut = this.findBreak(chinese, ranges, rest)
      const at = cut === undefined ? rest.length : cut.at
      this.partial = rest.slice(0, at)
      this.waiting = rest.slice(at).trimStart()
    } else {
      this.partial = rest
      this.waiting = ''
    }
  }

  /** English per chunk, aligned with `ranges` from the last `update`. */
  chunks(count: number): AlignedChunk[] {
    const out: AlignedChunk[] = []
    for (let k = 0; k < count; k++) out.push({ english: this.englishOf(k), englishPartial: this.partialOf(k), joined: this.joinedOf(k) })
    return out
  }

  /** English settled under chunk `k`. */
  englishOf(k: number): string {
    return this.english[k] ?? ''
  }

  /** English still arriving under chunk `k`. */
  partialOf(k: number): string {
    return k === this.head ? this.partial : ''
  }

  /** Chunk `k` shares the English of the chunk before it. */
  joinedOf(k: number): boolean {
    return this.joined[k] === true
  }

  /** Translation that arrived ahead of the Chinese chunk it belongs to (the owner's own English, usually). */
  get englishWaiting(): string {
    return this.waiting
  }

  private settle(text: string): void {
    const piece = text.trim()
    if (piece.length === 0) return
    const before = this.english[this.head] ?? ''
    this.english[this.head] = before.length === 0 ? piece : `${before} ${piece}`
  }

  private expected(chinese: string, ranges: readonly ChunkRange[]): number {
    let chars = 0
    for (let k = this.head; k <= this.tail; k++) chars += countChars(chinese, ranges[k]!.start, ranges[k]!.end)
    return Math.max(1, chars * CHUNK_RULES.englishPerChar)
  }

  /** The first acceptable break in `rest` for the current group, or undefined when none has arrived yet. */
  private findBreak(chinese: string, ranges: readonly ChunkRange[], rest: string): Break | undefined {
    const last = ranges[this.tail]!
    const next = ranges[this.tail + 1]
    const expected = this.expected(chinese, ranges)
    const nextText = next === undefined ? '' : chinese.slice(next.start, next.end)
    const cue = CUES.find(([zh]) => zh.test(nextText))?.[1]
    const sentenceOnly = last.endsWith === 'sentence'
    const words = last.endsWith === 'length' || last.endsWith === 'pause'
    let bestWord: Break | undefined
    let bestWordDistance = Infinity
    for (let i = 0; i < rest.length; i++) {
      const ch = rest.charAt(i)
      let at = -1
      let kind: Break['kind'] = 'mark'
      if (/[.?!]/.test(ch)) {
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
      const ratio = rest.slice(0, at).trim().length / expected
      if (kind === 'word') {
        // A bare word break is the last resort: remember the one nearest the expected length.
        if (ratio >= CHUNK_RULES.wordMin && ratio <= CHUNK_RULES.wordMax && Math.abs(ratio - 1) < bestWordDistance) {
          bestWord = { at, kind }
          bestWordDistance = Math.abs(ratio - 1)
        }
        continue
      }
      if (ratio > CHUNK_RULES.englishMax) return { at, kind: 'over' }
      if (ratio >= CHUNK_RULES.englishMin) return { at, kind }
    }
    // Only once the English has run past every word break's window without a mark, take the best word break.
    if (bestWord !== undefined && rest.trim().length / expected > CHUNK_RULES.wordMax) return bestWord
    return undefined
  }
}

/** Aligns a finished turn's English with its chunks in one call. */
export function alignFinal(chinese: string, ranges: readonly ChunkRange[], english: string): AlignedChunk[] {
  const aligner = new EnglishAligner()
  aligner.update(chinese, ranges, english, true, true)
  return aligner.chunks(ranges.length)
}
