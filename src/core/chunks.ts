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
  private final = false
  private stableEnd = 0
  /**
   * A pause came while the text ended inside what may still be a word ("grocerie", "超", "3."): the chunk closes at
   * the end of that word once the text shows where it ends (or at `final`), never inside it. -1 when none.
   */
  private pausedAt = -1
  /**
   * Offset of the said text up to which the open chunk's text was reported settled (`settledEnd`). The open chunk is
   * never closed before it, so what was reported cannot move to the next chunk.
   */
  private committedTo = 0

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
    this.final = final
    this.stableEnd = stableEnd
    // The engine deleted text that was already in a closed chunk (rare): reopen from there.
    while (this.closed.length > 0 && this.closed[this.closed.length - 1]!.end > text.length) this.openStart = this.closed.pop()!.start
    this.committedTo = Math.min(this.committedTo, text.length)
    const committed = this.committedTo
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
    // A pause that waited for its word to end: where that word (with the marks that ride on it) ends, once known.
    let pauseAt = -1
    if (this.pausedAt > this.openStart) {
      pauseAt = wordEnd(text, tokens, Math.min(this.pausedAt, text.length), final, stableEnd)
      if (pauseAt < 0) pauseAt = -1
    } else this.pausedAt = -1
    for (; k < tokens.length; k++) {
      const token = tokens[k]!
      if (token.start < start) continue
      if (pauseAt > start && token.start >= pauseAt) {
        close(pauseAt, 'pause', measure.language(this.fallback))
        pauseAt = -1
        this.pausedAt = -1
        k = firstTokenAt(tokens, start) - 1
        continue
      }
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
        if (!wasLong && otherBefore && size >= (script === 'en' ? CHUNK_RULES.switchLatinWords : CHUNK_RULES.switchHanChars) && runStart <= limit && runStart >= committed) {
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
        const useDeferred = deferred > start && deferred >= committed
        const at = useDeferred ? deferred : language === 'zh' && CHUNK_RULES.preferClauseBreak ? preferredBreak(text, tokens, start, token.start, limit, committed) : token.start
        if (at > start) {
          close(at, useDeferred ? 'sentence' : 'length', language)
          k = firstTokenAt(tokens, start) - 1
          continue
        }
      }
      measure.add(token)
      if (token.kind !== 'punct') continue
      const mark = markOf(text, token)
      if (mark === null) continue
      // "3." or "1," or "7:" at the very end of text still arriving may be inside a number: not a mark yet.
      if (!final && token.end === text.length && mayContinueWord(text, token.end)) continue
      let end = token.end
      // Closing quotes and further marks right after belong to this chunk.
      while (k + 1 < tokens.length && tokens[k + 1]!.kind === 'punct' && tokens[k + 1]!.start === end && [...tokens[k + 1]!.text].every((ch) => CLOSERS.includes(ch) || isSentenceChar(ch))) {
        k++
        end = tokens[k]!.end
      }
      const lang = measure.language(this.fallback)
      // A mark inside a short run of the other script that goes on to be long ("我刚下班， so tired, man."): the switch closes before the run instead.
      const tailRun = measure.runs[measure.runs.length - 1]
      if (tailRun !== undefined && tailRun.script !== lang && !isLong(tailRun) && tailRun.start <= limit && tailRun.start >= committed && runGrowsLong(tokens, k + 1, tailRun)) {
        const head = measureRange(tokens, start, tailRun.start)
        const headLanguage = head.language(this.fallback)
        if (headLanguage !== tailRun.script && head.standsAlone(headLanguage)) {
          close(tailRun.start, 'switch', headLanguage)
          k = firstTokenAt(tokens, start) - 1
          continue
        }
      }
      if (end < committed) continue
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
    if (this.pausedAt >= 0 && this.pausedAt <= start) this.pausedAt = -1
    this.openStart = start
    this.openLanguage = measure.runs.length > 0 ? measure.language(this.fallback) : this.lastLanguage()
    this.commitOpen(timeAt !== undefined)
    if (final && start < text.length) {
      if (countChars(text, start, text.length) > 0) this.closed.push({ start, end: text.length, endsWith: this.pausedAt >= 0 ? 'pause' : 'final', language: measure.language(this.fallback) })
      else if (this.closed.length > 0 && text.slice(start).trim().length > 0) {
        // Only marks are left (they arrived after their word's chunk closed): they ride on that chunk, so nothing stays open.
        const last = this.closed[this.closed.length - 1]!
        if (last.end === start) this.closed[this.closed.length - 1] = { ...last, end: text.length }
      }
      this.openStart = text.length
      this.pausedAt = -1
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
    // The text may end inside a word (a delivery can stop anywhere): close where that word ends, once that is known.
    const end = wordEnd(text, this.tokens, text.length, this.final, this.stableEnd)
    if (end !== text.length) {
      this.pausedAt = text.length
      return false
    }
    this.closed.push({ start: openStart, end: text.length, endsWith: 'pause', language })
    this.openStart = text.length
    this.pausedAt = -1
    return true
  }

  /**
   * Offset of the said text up to which the open chunk's text is final for it: whole words before any place the
   * chunk could still close (a clause break the cap may prefer, a sentence end held open by 12.5, or a run of the other
   * script that may become a switch), and before the last few characters that may still be revised. The chunk's
   * language must be known (it has a clause's worth of one script). Never decreases; the open chunk never closes before it.
   */
  settledEnd(): number {
    return Math.max(this.committedTo, this.openStart)
  }

  /** Where `commitOpen` stopped: it resumes there while the open chunk and the tokens before that point are the same. */
  private openScan: { openStart: number; final: boolean; timed: boolean; k: number; token: Token | undefined; measure: Measure; end: number; candidate: number; language: Language | undefined; done: boolean } | undefined

  private commitOpen(timed: boolean): void {
    const { text, tokens, openStart } = this
    if (openStart >= text.length) return
    const limit = this.final ? text.length : this.stableEnd
    let state = this.openScan
    const resumable = state !== undefined && state.openStart === openStart && state.final === this.final && state.timed === timed && (state.k === 0 ? true : tokens[state.k - 1] === state.token)
    if (!resumable) {
      state = { openStart, final: this.final, timed, k: firstTokenAt(tokens, openStart), token: undefined, measure: new Measure(), end: openStart, candidate: Number.POSITIVE_INFINITY, language: undefined, done: false }
      this.openScan = state
    }
    const scan = state!
    if (scan.done) return
    const measure = scan.measure
    let k = scan.k
    for (; k < tokens.length; k++) {
      const token = tokens[k]!
      if (token.end > limit) break
      if (token.end > scan.candidate) {
        scan.done = true
        break
      }
      const script = scriptOf(token)
      const language = scan.language
      if (script !== null && language !== undefined && script !== language) {
        // A run of the other script may still become a switch: the chunk may close before it.
        const runs = measure.runs
        const tail = runs[runs.length - 1]
        if (tail === undefined || tail.script !== script) scan.candidate = Math.min(scan.candidate, token.start)
        if (token.start >= scan.candidate) {
          scan.done = true
          break
        }
      }
      measure.add(token)
      if (scan.language === undefined) {
        if (!measure.runs.some(isLong)) continue
        scan.language = measure.language(this.fallback)
        // Text before the language was known: a short run of the other script at the start may be a switch's head.
        if (measure.runs[0]!.script !== scan.language) {
          scan.done = true
          scan.language = undefined
          break
        }
      }
      if (token.kind === 'punct' && scan.language === 'zh' && timed && markOf(text, token) === 'sentence') scan.candidate = Math.min(scan.candidate, token.end)
      if (scan.language === 'zh' && CHUNK_RULES.preferClauseBreak && measure.ems >= PREFERRED_MIN_CHARS) {
        const next = tokens[k + 1]
        if ((next !== undefined && CLAUSE_OPENERS.test(next.text)) || CLAUSE_CLOSERS.test(token.text)) scan.candidate = Math.min(scan.candidate, token.end)
      }
      // A whole word (with its marks) ends here.
      const following = tokens[k + 1]
      if (following === undefined ? this.final : following.kind !== 'punct') scan.end = token.end
      if (token.end >= scan.candidate) {
        k++
        scan.done = true
        break
      }
    }
    scan.k = k
    scan.token = k > 0 ? tokens[k - 1] : undefined
    if (scan.language === undefined) return
    this.committedTo = Math.max(this.committedTo, Math.min(scan.end, scan.candidate))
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

const isWordCode = (code: number) =>
  (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a) || (code >= 0xc0 && code <= 0x24f) || (code >= 0xff10 && code <= 0xff5a) || isHanCode(code)
const isMarkChar = (ch: string) => ch.length > 0 && /[\p{P}]/u.test(ch) && ch !== "'" && ch !== '-'
const isDigitCode = (code: number) => (code >= 0x30 && code <= 0x39) || (code >= 0xff10 && code <= 0xff19)

/**
 * True when text still arriving that stops at `end` may go on inside the same word: it stops on a letter, digit or Han
 * character, on an apostrophe or hyphen after a letter ("isn'", "well-"), or on a decimal point, thousands comma or
 * time colon after a digit ("3.", "1,", "7:").
 */
export function mayContinueWord(text: string, end: number): boolean {
  if (end <= 0) return false
  const code = text.charCodeAt(end - 1)
  if (isWordCode(code)) return true
  const ch = text.charAt(end - 1)
  const before = end >= 2 ? text.charCodeAt(end - 2) : -1
  if ((ch === "'" || ch === '’' || ch === '-') && before >= 0 && isWordCode(before) && !isHanCode(before)) return true
  if ((ch === '.' || ch === ',' || ch === ':') && before >= 0 && isDigitCode(before)) return true
  return false
}

/**
 * Where the word covering offset `at` - 1 ends, with the marks and closing quotes right after it; `at` itself when a
 * word ends there for certain. -1 when that is not known yet: the text (not final) may still go on inside the word.
 * When `at` falls inside a Chinese word that more Han follows, that word's end is certain only at or before
 * `stableEnd` (the segmenter no longer revises it there).
 */
export function wordEnd(text: string, tokens: readonly Token[], at: number, final: boolean, stableEnd: number): number {
  if (at <= 0) return at
  let end = at
  const k = firstTokenAt(tokens, at) - 1
  const token = k >= 0 ? tokens[k] : undefined
  const inside = token !== undefined && token.end > at && token.kind !== 'space' && token.kind !== 'punct'
  if (inside) end = token.end
  // Marks and closers that ride on the word.
  let j = firstTokenAt(tokens, end)
  while (j < tokens.length && tokens[j]!.start === end && tokens[j]!.kind === 'punct') {
    if (mayContinueWord(text, tokens[j]!.end) && tokens[j]!.end === text.length && !final) return -1
    end = tokens[j]!.end
    j++
  }
  if (final) return end
  if (end >= text.length) return mayContinueWord(text, end) ? -1 : end
  // `at` fell inside a Han word followed by more Han: that word's end is certain only where the segmenter no longer
  // revises. (Text that goes on from a word boundary at `at` itself confirms it.)
  if (inside && isHanCode(text.charCodeAt(end - 1)) && isHanCode(text.charCodeAt(end)) && end > stableEnd) return -1
  return end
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
function preferredBreak(text: string, tokens: readonly Token[], start: number, before: number, limit: number, atLeast = 0): number {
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
    if (ems < PREFERRED_MIN_CHARS || token.end < atLeast) continue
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

/** Characters a cue is tested on: longer than any cue ("and then", "after that", "but they'll"), so the answer is the same as on the whole rest. */
const CUE_SPAN = 40
/** What may follow an English sentence mark before its space: more marks and closing quotes or brackets. */
const SENTENCE_TRAIL = '.?!"\')]’”'
/** Exactly the characters of the regular expression `\s`. */
const isSpaceCode = (code: number) =>
  code === 0x20 || (code >= 0x09 && code <= 0x0d) || code === 0xa0 || code === 0x1680 || (code >= 0x2000 && code <= 0x200a) || code === 0x2028 || code === 0x2029 || code === 0x202f || code === 0x205f || code === 0x3000 || code === 0xfeff

/** A break's kind at a position depends on at most this many characters after it (a cue word's lookahead). */
const SCAN_LOOKAHEAD = 26

/** Any cue a translation in each language can open a chunk with (before the next chunk's first words are known), as one pattern. */
const anyOf = (patterns: readonly RegExp[]) => new RegExp(`^(?:${patterns.map((pattern) => pattern.source.replace(/^\^/, '')).join('|')})`, 'i')
const CUE_TARGETS: Readonly<Record<Language, readonly RegExp[]>> = { en: [anyOf(CUES.map(([, en]) => en))], zh: [anyOf(CUES.map(([zh]) => zh))] }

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
  /**
   * Offsets of the translation at or before this are no longer re-split (a Chinese translation's settled words: its
   * length minus `STABLE_LOOKBACK` while it arrives). A Chinese word break is taken only there. Default: all of it.
   */
  readonly stableEnd?: number
  /**
   * Said-text offset the open chunk will not close before (`Chunker.settledEnd()`). While a chunk is open its range
   * runs to the end of the text, which may still go to the next chunk; this is the least it will keep.
   */
  readonly openKeeps?: number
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
  /** The translation as of the last update (`seenFull`) and its placed part (`seen`), and whether it was final. */
  private seen = ''
  private seenFull = ''
  private final = false
  /**
   * Offset of the translation up to which the head chunk's text was reported settled (`settledOf`). No break is ever
   * taken before it, so what was reported settled cannot move to the next chunk.
   */
  private committedTo = 0
  /** The rules and progress of the last prediction's scan (`predictSettled` resumes it). */
  private scan = { consumed: -1, tail: -1, expected: -1, cue: null as RegExp | null | undefined, sentenceOnly: false, words: false, final: false, lagMs: -1, sourceEnd: -1, found: -1, clean: 0 }
  /** The inputs of the last prediction: an update that changes none of them predicts the same. */
  private predicted = { consumed: -1, length: -1, tail: -1, end: -1, endsWith: 'open' as ChunkEnd, count: -1, openKeeps: -1, final: false }
  private stableEnd: number | undefined
  private wordEnds: ((offset: number) => boolean) | undefined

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
    this.breakMemo = undefined
    this.final = translationFinal
    if (this.consumed === 0) this.seenFull = translation
    this.stableEnd = translationFinal ? translation.length : options.stableEnd ?? translation.length
    this.wordEnds = options.wordEnds
    this.rebase(translation, options)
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
        // The rest belongs to a chunk said in the other language later on; it waits until a chunk of this language
        // follows (`advance` already moved on to it: moving again would skip that chunk).
        if (next === undefined) break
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
        if (next === undefined) break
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
    if (this.partial.length > 0 && this.tail < ranges.length) {
      const settled = this.predictSettled(source, ranges, this.partial, options)
      this.committedTo = Math.max(this.committedTo, this.consumed + settled)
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

  /**
   * How much of chunk `k`'s translation line (`englishOf(k) + partialOf(k)`) is final for it: whole words that will
   * never change or move to another chunk. All of it once the chunk's translation is done.
   */
  settledOf(k: number): number {
    if (k < this.head) return this.englishOf(k).length
    if (k !== this.head || this.partial.length === 0) return 0
    return Math.max(0, Math.min(this.partial.length, this.committedTo - this.partialStart))
  }

  /** Offset into the translation text where chunk `k`'s line (`englishOf(k) + partialOf(k)`) starts; 0 when it has none. */
  lineStart(k: number): number {
    if (k < this.head) return this.spans[k]?.start ?? 0
    return k === this.head && this.partial.length > 0 ? this.partialStart : 0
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

  /**
   * The translation was revised before what is already placed (the engine appends, so this is rare): placed text never
   * changes, and the rest resumes at the next word boundary of the new text, never inside a word.
   */
  private rebase(translation: string, options: AlignOptions): void {
    if (this.consumed === 0) return
    // The placed text as it was given (kept once per advance, so the check is one native comparison).
    if (this.seen.length !== this.consumed) this.seen = this.seenFull.slice(0, this.consumed)
    this.seenFull = translation
    if (translation.startsWith(this.seen)) return
    let at = Math.min(this.consumed, translation.length)
    if (this.target === 'zh') {
      while (at < translation.length && !(options.wordEnds?.(at) ?? true)) at++
    } else {
      while (at < translation.length && !/\s/.test(translation.charAt(at)) && at > 0 && !/\s/.test(translation.charAt(at - 1))) at++
    }
    this.consumed = at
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

  private expected(source: string, ranges: readonly ChunkRange[], openKeeps?: number): number {
    const tailEnd = ranges[this.tail]?.end ?? -1
    const memo = this.expectedMemo
    if (memo.head === this.head && memo.tail === this.tail && memo.tailEnd === tailEnd && memo.openKeeps === (openKeeps ?? -1) && memo.source === source.length) return memo.value
    let chars = 0
    for (let k = this.head; k <= this.tail; k++) {
      let range = ranges[k]!
      // The least an open chunk will keep (its range runs to the end of the text, which may still go to the next one).
      if (openKeeps !== undefined && range.endsWith === 'open') range = { ...range, end: Math.max(range.start, Math.min(range.end, openKeeps)) }
      // English source: its length with spaces and marks (as the 4.0 was measured); Chinese source: counted characters.
      chars += this.target === 'zh' ? source.slice(range.start, range.end).trim().length : countChars(source, range.start, range.end)
    }
    // Chinese → English: about 4 English characters per Chinese character. English → Chinese: the inverse.
    const value = Math.max(1, this.target === 'zh' ? chars / CHUNK_RULES.englishPerChar : chars * CHUNK_RULES.englishPerChar)
    this.expectedMemo = { head: this.head, tail: this.tail, tailEnd, openKeeps: openKeeps ?? -1, source: source.length, value }
    return value
  }

  /** The last `expected` (it is asked several times per update with the same chunks). */
  private expectedMemo = { head: -1, tail: -1, tailEnd: -1, openKeeps: -1, source: -1, value: 1 }

  /** A Chinese word end at this offset of the translation will not be re-split. */
  private stable(offset: number, options: AlignOptions): boolean {
    return this.final || options.stableEnd === undefined || offset <= options.stableEnd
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
    // The text stops on a mark that is a break once the next character shows it is not inside a number: wait for it.
    if (!this.final && isMarkChar(rest.charAt(rest.length - 1))) return undefined
    for (let i = 1; i < rest.length; i++) {
      const boundary = this.target === 'zh' ? options.wordEnds?.(this.consumed + i) === true && this.stable(this.consumed + i, options) && isHanCode(rest.charCodeAt(i)) : rest.charAt(i) === ' '
      if (!boundary || this.consumed + i < this.committedTo) continue
      const arrived = timing.translationAt(this.consumed + i)
      if (arrived !== undefined && arrived - timing.lagMs > sourceEnd + CHUNK_RULES.forceMs && rest.slice(0, i).trim().length > 0 && rest.length > i + 1) return i
    }
    return undefined
  }

  /**
   * The head chunk's settled length in `partial` (its arriving text): whole words before the first place a break could
   * ever be taken, whatever arrives next. A break is possible at a mark or a cue word from half the expected length, at
   * a plain word from 0.9 of it (when the chunk closed on length, a pause or a switch, or is still open), and at any word
   * the time gate would force. Before the next chunk's first words are known, any cue word counts. The result is
   * committed (`committedTo`): no break is taken inside it later, so it holds even when a join changes the group.
   */
  private predictSettled(source: string, ranges: readonly ChunkRange[], partial: string, options: AlignOptions): number {
    const last = ranges[this.tail]!
    const open = last.endsWith === 'open'
    const zh = this.target === 'zh'
    // Text before what is already committed cannot be cut: look only past it.
    const from = Math.max(0, this.committedTo - this.consumed)
    if (from >= partial.length) return partial.length
    const seen = this.predicted
    const openKeeps = options.openKeeps ?? -1
    if (seen.consumed === this.consumed && seen.length === partial.length && seen.tail === this.tail && seen.end === last.end && seen.endsWith === last.endsWith && seen.count === ranges.length && seen.openKeeps === openKeeps && seen.final === this.final) return from
    this.predicted = { consumed: this.consumed, length: partial.length, tail: this.tail, end: last.end, endsWith: last.endsWith, count: ranges.length, openKeeps, final: this.final }
    const next = ranges[this.tail + 1]
    const expected = this.expected(source, ranges, open ? (options.openKeeps ?? last.start) : undefined)
    const nextText = next === undefined ? '' : source.slice(next.start, next.end)
    const nextKnown = !open && next !== undefined && (next.endsWith !== 'open' || (zh ? nextText.trim().split(/\s+/).length > 2 : countChars(nextText, 0, nextText.length) >= 2))
    const table = zh ? CUES_TO_ZH : CUES
    const cues: readonly RegExp[] = nextKnown ? table.filter(([from]) => from.test(nextText)).slice(0, 1).map(([, to]) => to) : CUE_TARGETS[this.target]
    const sentenceOnly = !open && last.endsWith === 'sentence'
    const words = open || last.endsWith === 'length' || last.endsWith === 'pause' || last.endsWith === 'switch'
    const timing = open ? undefined : options.timing
    const sourceEnd = timing?.sourceEndAt(this.tail)
    // The last scan with the same rules saw no break before `clean` (or found one at `found`), and the text before it
    // has not changed (the translation only grows): resume there.
    const cueKey = cues === CUE_TARGETS[this.target] ? null : cues[0] ?? undefined
    const scan = this.scan
    let start = from
    let limit = partial.length
    const sameRules = scan.consumed === this.consumed && scan.tail === this.tail && scan.expected === expected && scan.cue === cueKey && scan.sentenceOnly === sentenceOnly && scan.words === words && scan.final === this.final && scan.lagMs === (timing?.lagMs ?? -1) && scan.sourceEnd === (sourceEnd ?? -1)
    if (sameRules && scan.found >= 0 && scan.found <= scan.clean) limit = scan.found
    else if (sameRules) start = Math.max(from, scan.clean)
    scan.consumed = this.consumed
    scan.tail = this.tail
    scan.expected = expected
    scan.cue = cueKey
    scan.sentenceOnly = sentenceOnly
    scan.words = words
    scan.final = this.final
    scan.lagMs = timing?.lagMs ?? -1
    scan.sourceEnd = sourceEnd ?? -1
    scan.found = -1
    scan.clean = Math.max(from, partial.length - SCAN_LOOKAHEAD)
    // Length in the translation's measure, kept as the scan goes (no slicing per character): counted characters for
    // Chinese, characters after the leading spaces for English.
    let lead = 0
    while (lead < partial.length && isSpaceCode(partial.charCodeAt(lead))) lead++
    let counted = zh ? countChars(partial, 0, start) : 0
    const half = CHUNK_RULES.englishMin * expected
    for (let i = start; i < limit; i++) {
      const ch = partial.charAt(i)
      const code = partial.charCodeAt(i)
      let at = -1
      if (zh ? '。？！…?!'.includes(ch) : code === 0x2e || code === 0x3f || code === 0x21) {
        at = i + 1
        if (!zh && at < partial.length && !isSpaceCode(partial.charCodeAt(at)) && !SENTENCE_TRAIL.includes(partial.charAt(at))) at = -1
        if (at >= 0 && (zh ? counted : at - lead) < half) at = -1
      } else if (!sentenceOnly && (zh ? '，、；：;:,—'.includes(ch) : code === 0x2c || code === 0x3b || code === 0x3a || code === 0x2014 || code === 0x2013)) {
        at = i + 1
        if (!zh && at < partial.length && !isSpaceCode(partial.charCodeAt(at))) at = -1
        if (at >= 0 && (zh ? counted : at - lead) < half) at = -1
      } else if (zh ? i > 0 && isHanCode(code) && options.wordEnds?.(this.consumed + i) === true : code === 0x20 && i > 0) {
        const size = zh ? counted : i - lead
        if (size >= half && !sentenceOnly && cues.length > 0) {
          const after = zh ? partial.slice(i, i + 2) : partial.slice(i + 1, i + 24)
          // A cue word, or the start of a word still arriving that may turn out to be one.
          const whole = this.final || (zh ? after.length >= 2 : /\s/.test(after))
          if (!whole || cues.some((cue) => cue.test(after))) at = i
        }
        if (at < 0 && words && size >= CHUNK_RULES.wordMin * expected) at = i
        if (at < 0 && timing !== undefined && sourceEnd !== undefined) {
          const arrived = timing.translationAt(this.consumed + i)
          if (arrived !== undefined && arrived - timing.lagMs > sourceEnd + CHUNK_RULES.forceMs) at = i
        }
      }
      if (zh && counts(partial, i)) counted++
      if (at >= 0) {
        limit = at
        break
      }
    }
    if (limit < partial.length) scan.found = limit
    // Back to the last whole word that ends for certain at or before it.
    for (let e = limit; e > from; e--) if (this.wordEndsAt(partial, e)) return e
    return from
  }

  /** A word of the arriving text ends for certain at `e` (its marks included), so it shows whole. */
  private wordEndsAt(partial: string, e: number): boolean {
    const before = partial.charAt(e - 1)
    if (/\s/.test(before)) return false
    if (e === partial.length) return this.final || !mayContinueWord(partial, e)
    const after = partial.charAt(e)
    if (/\s/.test(after)) return true
    if (this.target === 'en') return false
    // Chinese: marks ride on the word before; a word end inside Han text is certain only where it will not be re-split.
    if (isMarkChar(after)) return false
    const hanBefore = isHanCode(partial.charCodeAt(e - 1))
    const hanAfter = isHanCode(partial.charCodeAt(e))
    if (isMarkChar(before)) return !(/[.,:]/.test(before) && isDigitCode(partial.charCodeAt(e - 2)) && isDigitCode(partial.charCodeAt(e)))
    if (hanBefore !== hanAfter) return true
    if (!hanBefore) return false
    return this.stableEnd !== undefined && this.consumed + e <= this.stableEnd && this.wordEnds?.(this.consumed + e) === true
  }

  /** The first acceptable break in `rest` for the current group, or undefined when none has arrived yet. */
  private findBreak(source: string, ranges: readonly ChunkRange[], rest: string, options: AlignOptions): Break | undefined {
    // Asked twice per update with the same text (the loop, then the arriving text's own break): answer once.
    const memo = this.breakMemo
    if (memo !== undefined && memo.rest === rest && memo.tail === this.tail && memo.head === this.head && memo.consumed === this.consumed) return memo.result
    const result = this.scanBreak(source, ranges, rest, options)
    this.breakMemo = { rest, tail: this.tail, head: this.head, consumed: this.consumed, result }
    return result
  }

  private breakMemo: { rest: string; tail: number; head: number; consumed: number; result: Break | undefined } | undefined

  private scanBreak(source: string, ranges: readonly ChunkRange[], rest: string, options: AlignOptions): Break | undefined {
    const last = ranges[this.tail]!
    const next = ranges[this.tail + 1]
    const expected = this.expected(source, ranges)
    const nextText = next === undefined ? '' : source.slice(next.start, next.end)
    const zh = this.target === 'zh'
    const cue = (zh ? CUES_TO_ZH : CUES).find(([from]) => from.test(nextText))?.[1]
    const sentenceOnly = last.endsWith === 'sentence'
    const words = last.endsWith === 'length' || last.endsWith === 'pause' || last.endsWith === 'switch'
    const length = rest.length
    // The translation's length up to a break, as `measure(rest.slice(0, at).trim())` would give it, without slicing.
    let lead = 0
    while (lead < length && isSpaceCode(rest.charCodeAt(lead))) lead++
    const sizeTo = (at: number): number => {
      if (zh) return countChars(rest, 0, at)
      let end = at
      while (end > lead && isSpaceCode(rest.charCodeAt(end - 1))) end--
      return Math.max(0, end - lead)
    }
    let bestWord: Break | undefined
    let bestWordDistance = Infinity
    for (let i = 0; i < length; i++) {
      const code = rest.charCodeAt(i)
      let at = -1
      let kind: Break['kind'] = 'mark'
      if (zh) {
        const ch = rest.charAt(i)
        if ('。？！…?!'.includes(ch)) {
          at = i + 1
          while (at < length && '。？！…?!”"’）)」』'.includes(rest.charAt(at))) at++
        } else if (!sentenceOnly && '，、；：;:,—'.includes(ch)) {
          at = i + 1
        } else if (i > 0 && isHanCode(code) && options.wordEnds?.(this.consumed + i) === true && this.stable(this.consumed + i, options)) {
          if (!sentenceOnly && cue !== undefined && cue.test(rest.slice(i, i + CUE_SPAN))) at = i
          else if (words && length > i + 1) {
            at = i
            kind = 'word'
          }
        }
        // Never inside a number ("7:30", "3.5") or at the very end of text that may go on inside its word.
        if (at > 0 && !this.final && (at >= length ? mayContinueWord(rest, at) : '.,:'.includes(rest.charAt(at - 1)) && isDigitCode(rest.charCodeAt(at - 2)) && isDigitCode(rest.charCodeAt(at)))) at = -1
      } else if (code === 0x2e || code === 0x3f || code === 0x21) {
        // . ? !
        at = i + 1
        while (at < length && SENTENCE_TRAIL.includes(rest.charAt(at))) at++
        // The mark must be followed by a space: "3.50" is one word, and a delivery that stops at "3." may go on.
        if (at < length ? !isSpaceCode(rest.charCodeAt(at)) : !this.final) at = -1
      } else if (!sentenceOnly && (code === 0x2c || code === 0x3b || code === 0x3a || code === 0x2014 || code === 0x2013) && (i + 1 >= length ? this.final : isSpaceCode(rest.charCodeAt(i + 1)))) {
        // , ; : — –
        at = i + 1
      } else if (code === 0x20 && i > 0) {
        const cued = !sentenceOnly && cue !== undefined ? cue.exec(rest.slice(i + 1, i + 1 + CUE_SPAN)) : null
        // The cue word must be whole: "so" of "some" is not "so" until the next character shows it.
        if (cued !== null && (this.final || i + 1 + cued[0].length < length)) at = i
        else if (words && length > i + 1) {
          at = i
          kind = 'word'
        }
      }
      if (at < 0 || this.consumed + at < this.committedTo) continue
      const ratio = sizeTo(at) / expected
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
    if (bestWord !== undefined && sizeTo(length) / expected > CHUNK_RULES.wordMax) return bestWord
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
