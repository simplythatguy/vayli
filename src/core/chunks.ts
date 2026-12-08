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
  /** English characters per Chinese character in household speech (median 4.0 over 163 hand-checked lines). */
  englishPerChar: 4.0,
  /**
   * Where a translation breaks between the chunks it translates (`TranslationAligner`; docs/learning-core.md,
   * "Translations over the chunks"). Costs are in nats (minus the log of how likely). Measured on hand-checked pairs
   * (`tools/reveal-check/align.ts` has the sets): over 213 pairs (the punctuated paragraphs, Lin's paragraph, and the
   * household conversations split where both sides have the same sentences) the log of English length / (4 × Chinese
   * characters) has mean −0.03 and spread 0.34 under 8 characters, 0.20 under 14 and 0.15 above, which
   * `spread / characters + spreadFloor` follows as its variance. Over the 57 clause-level pairs, 53 have the same
   * clause and sentence marks inside on both sides, 3 differ by one clause mark and 2 by one sentence end (one pair by
   * both). End kinds agree in 210 of 213 pairs; the other 3 are a comma clause before a cue word (twice) and a full
   * stop rendered as a comma. The costs below are those rates (smoothed for kinds never seen), rounded.
   */
  align: {
    spread: 0.4,
    spreadFloor: 0.01,
    /**
     * The source's end (rows) against the translation's (columns): q question, x exclamation, s full stop or
     * semicolon, c comma or colon, n none (a chunk closed on length or a pause; a break before a cue word). A full
     * stop and an exclamation are close; a question is not anything else.
     */
    kind: {
      q: { q: 0, x: 2.5, s: 2.5, c: 4.4, n: 4.4 },
      x: { q: 2.5, x: 0, s: 0.3, c: 1.5, n: 3 },
      s: { q: 2.5, x: 0.3, s: 0, c: 1.5, n: 3 },
      c: { q: 3.7, x: 1.5, s: 1.5, c: 0, n: 0.7 },
      n: { q: 0.3, x: 0.3, s: 0.3, c: 0.3, n: 0.3 },
    },
    /**
     * Each mark more or fewer inside the translation's piece than inside the source (a clause mark or a sentence end
     * alike), and each one that is a sentence end on one side and a clause mark on the other (Chinese often joins with
     * a comma what English ends with a full stop).
     */
    marks: 3,
    swap: 1,
    /** One chunk, two or three chunks under one piece of translation (the later ones joined). */
    prior: [0, 3, 6],
    /** A place whose cost cannot go under this is never taken: the words before the first other place are settled. */
    viable: 6,
    /**
     * A chunk with nothing shown yet may still be joined to the piece before it when that costs less than this more
     * than the piece alone; until that is decided its words wait.
     */
    joinBack: 3,
    /**
     * The longest words wait for a decision about where they go (a break that text still to come could beat, or a
     * join still open), from the first one's arrival: the stager already waits up to this long for a word's voice
     * (`cadence.voiceWaitMs`). Then it is made on what has arrived.
     */
    waitMs: 900,
    /**
     * When the wait runs out, the best break that has arrived is taken only if no break still to come could cost this
     * much less (a likelihood ratio of about 20). Otherwise the held words stay with the head and the break comes
     * later: with "我做了红烧肉，做" arrived for "I made braised pork, I made too much,", breaking at 红烧肉， (cost 4.8)
     * against a clause still to come (cost 0) put every later clause under the chunk before its own (owner direction,
     * 3 of 21 timings).
     */
    laterBy: 3,
  },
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
   * A sentence end closes the chunk as soon as it arrives (once the chunk has
   * `minChars`), timed or not: one sentence per chunk, the same in Live and
   * in History.
   */
  update(text: string, tokens: readonly Token[], final: boolean, stableEnd: number): void {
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
    const close = (end: number, endsWith: ChunkEnd, language: Language) => {
      this.closed.push({ start, end, endsWith, language })
      start = end
      measure = new Measure()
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
        // The cap is read from this word's width, so the word itself must be final, not only its start (下周 | 五 is 下 | 周五).
        if (token.end > limit) break
        const at = language === 'zh' && CHUNK_RULES.preferClauseBreak ? preferredBreak(text, tokens, start, token.start, limit, committed) : token.start
        if (at > start) {
          close(at, 'length', language)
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
        close(end, 'sentence', lang)
      } else if (mark === 'clause' && (lang === 'zh' ? measure.ems >= CHUNK_RULES.commaAfter : measure.words >= CHUNK_RULES.enClauseWords)) {
        close(end, 'clause', lang)
      }
    }
    if (this.pausedAt >= 0 && this.pausedAt <= start) this.pausedAt = -1
    this.openStart = start
    this.openLanguage = measure.runs.length > 0 ? measure.language(this.fallback) : this.lastLanguage()
    this.commitOpen()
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
   * chunk could still close (a clause break the cap may prefer, or a run of the other
   * script that may become a switch), and before the last few characters that may still be revised. The chunk's
   * language must be known (it has a clause's worth of one script). Never decreases; the open chunk never closes before it.
   */
  settledEnd(): number {
    return Math.max(this.committedTo, this.openStart)
  }

  /** Where `commitOpen` stopped: it resumes there while the open chunk and the tokens before that point are the same. */
  private openScan: { openStart: number; final: boolean; k: number; token: Token | undefined; measure: Measure; end: number; candidate: number; language: Language | undefined; done: boolean } | undefined

  private commitOpen(): void {
    const { text, tokens, openStart } = this
    if (openStart >= text.length) return
    const limit = this.final ? text.length : this.stableEnd
    let state = this.openScan
    const resumable = state !== undefined && state.openStart === openStart && state.final === this.final && (state.k === 0 ? true : tokens[state.k - 1] === state.token)
    if (!resumable) {
      state = { openStart, final: this.final, k: firstTokenAt(tokens, openStart), token: undefined, measure: new Measure(), end: openStart, candidate: Number.POSITIVE_INFINITY, language: undefined, done: false }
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

/** Chinese words that open a clause, and the English words that open the same clause in its translation. */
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
  // A pronoun cue is a subject form only: "me", "him", "your" can sit inside a phrase ("open the door for me").
  [/^(我们|咱们)/, /^((and|so|but) )?(we|we're|we'll|we've|let's)\b/i],
  [/^(你们)/, /^((and|so|but) )?(you|you guys)\b/i],
  [/^(他们|她们)/, /^((and|so|but) )?(they|they're|they'll|they've)\b/i],
  [/^我/, /^((and|so|but) )?(i|i'm|i'll|i've|i'd)\b/i],
  [/^你/, /^((and|so|but) (you|you're|you'll|you've)|you're|you'll|you've)\b/i],
  [/^他/, /^((and|so|but) )?(he|he's|he'll|he'd)\b/i],
  [/^她/, /^((and|so|but) )?(she|she's|she'll|she'd)\b/i],
]

/** The same cues the other way: the next English chunk opens with "because", so its Chinese opens with 因为. */
const CUES_TO_ZH: readonly (readonly [RegExp, RegExp])[] = CUES.map(([zh, en]) => [en, zh] as const)

/** Characters a cue is tested on: longer than any cue ("and then", "after that", "but they'll"). */
const CUE_SPAN = 40
/** What may follow an English sentence mark before its space: more marks and closing quotes or brackets. */
const SENTENCE_TRAIL = '.?!"\')]’”'
/** Closers that ride on a Chinese mark. */
const ZH_TRAIL = '。？！…?!”"’）)」』'
/** A full stop after these is part of the word, not a sentence end ("Mr. Wang"). */
const ABBREVIATION = /(?:^|[\s(“"'])(?:mr|mrs|ms|dr|st|jr|sr|vs|[A-Z])$/i
/**
 * English number words longer than one Chinese character's worth of English (`englishPerChar`): "three hundred twenty"
 * is 三百二, 20 letters for 3 characters, which made "Electricity is three hundred twenty," look like the English of
 * 电费三百二，水费八十， (bills, owner direction, 19 of 21 timings). Each counts as `englishPerChar` characters.
 */
const NUMBER_WORD = /\b(?:seven|eight|three|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|eleven|twelve)\b/gi

/** Characters of an English text, each number word counted as one Chinese character's worth (`NUMBER_WORD`). */
function englishLength(text: string): number {
  let length = text.length
  for (const match of text.matchAll(NUMBER_WORD)) length -= match[0].length - CHUNK_RULES.englishPerChar
  return length
}

/** A piece of English never ends on these: "and | he never picked up" breaks before "and" or not at all. */
const DANGLING = /(?:^|[^\p{L}'’])(?:and|or|but|so|then|to|the|a|an|of|for|with|in|on|at|that)$/iu
/** Exactly the characters of the regular expression `\s`. */
const isSpaceCode = (code: number) =>
  code === 0x20 || (code >= 0x09 && code <= 0x0d) || code === 0xa0 || code === 0x1680 || (code >= 0x2000 && code <= 0x200a) || code === 0x2028 || code === 0x2029 || code === 0x202f || code === 0x205f || code === 0x3000 || code === 0xfeff

/**
 * The kind of a clause's end, on either side: a question, an exclamation, a full stop (or semicolon), a clause mark
 * (comma, colon, dash), or none (a chunk closed on length, a pause or a switch; a translation broken before a cue word).
 */
type EndKind = 'q' | 'x' | 's' | 'c' | 'n'

function kindOfMark(ch: string): EndKind | null {
  if (ch === '？' || ch === '?') return 'q'
  if (ch === '！' || ch === '!') return 'x'
  if (ch === '。' || ch === '.' || ch === '…' || ch === '；' || ch === ';') return 's'
  if (ch === '，' || ch === ',' || ch === '、' || ch === '：' || ch === ':' || ch === '—' || ch === '–') return 'c'
  return null
}

/** Clause and sentence marks inside a piece (not counting the marks it ends on). */
interface Inside {
  readonly clause: number
  readonly sentence: number
}

/** What the aligner knows of a group of source chunks: its size, the kind of its end and the marks inside it. */
interface SourceGroup {
  /** Counted characters of a Chinese source; characters (with spaces) of an English one. */
  readonly size: number
  readonly kind: EndKind
  readonly inside: Inside
  /** No mark anywhere in it (unpunctuated speech): mark counts say nothing. */
  readonly bare: boolean
  /** Some chunk of it is still open: its size is a lower bound, its end and marks unknown. */
  readonly open: boolean
}

/** A place the translation can break: after a mark, or before a cue word that opens the next chunk's clause. */
interface Candidate {
  /** Offset into the arriving text (`rest`): the piece is `rest.slice(0, at)`. */
  readonly at: number
  readonly kind: EndKind
  /** Marks inside the piece before its own end. */
  readonly inside: Inside
  /** A cue break: the text after `at` (from `cueFrom`) must open with the next chunk's cue. */
  readonly cueFrom: number
  /** False at a Chinese word end the segmenter may still revise: it can become a break, but is not taken yet. */
  readonly sure: boolean
}

/** A break chosen for the next piece: its place, the group it ends, and what it cost. */
interface Choice {
  readonly at: number
  /** First chunk of the group (the head, or one on when the head joins the piece before it). */
  readonly from: number
  readonly size: number
  readonly cost: number
  /** What joining the head to the piece before adds (0 when the group starts at the head). */
  readonly extra: number
  readonly length: number
  readonly kind: EndKind
  readonly inside: Inside
}

export interface AlignedChunk {
  /** Translation settled under this chunk. */
  readonly english: string
  /** Translation still arriving under this chunk. */
  readonly englishPartial: string
  /** No translation of its own: it shares the one of the chunk before it. */
  readonly joined: boolean
}

/**
 * Arrival times of the two streams, on one clock. The break is chosen on the text alone; these bound how long words
 * wait for that choice (`align.waitMs`): when the first held word arrived, and the latest arrival of either stream.
 */
export interface AlignTiming {
  /** Arrival time of the translation character at an offset of the translation text. */
  readonly translationAt: (offset: number) => number | undefined
  /** Arrival time of the last word of source chunk `index` (into the ranges passed). */
  readonly sourceEndAt: (index: number) => number | undefined
}

export interface AlignOptions {
  /** The turn has chunks after the last of these ranges (said in the other language), so the last range's group can settle. */
  readonly moreAfter?: boolean
  /** Token ends of a Chinese translation, where a cue break may fall (Chinese has no spaces). */
  readonly wordEnds?: (offset: number) => boolean
  /**
   * Offsets of the translation at or before this are no longer re-split (a Chinese translation's settled words: its
   * length minus `STABLE_LOOKBACK` while it arrives). Default: all of it.
   */
  readonly stableEnd?: number
  /**
   * Said-text offset the open chunk will not close before (`Chunker.settledEnd()`). While a chunk is open its range
   * runs to the end of the text, which may still go to the next chunk; this is the least it will keep.
   */
  readonly openKeeps?: number
  readonly timing?: AlignTiming
}

const A = CHUNK_RULES.align

/**
 * Places a translation stream under the chunks it translates, in order. `target` is the translation's language: 'en'
 * (EN's English for Chinese chunks, the default) or 'zh' (ZH's Chinese for English chunks).
 *
 * The translation breaks only where its own clauses end: after a sentence end or a clause mark, or before a
 * conjunction or subject pronoun that opens the next chunk's clause (因为 → "because", 我 → "I"). Never at a plain
 * word, so a chunk's translation never starts mid-phrase or ends on "and". Of the places that have arrived, the one
 * that best matches the source group is taken (`cost`): its length against the expected length, the kind of its end
 * against the kind of the source's end (a question ends a question), and the marks inside each. A group is one chunk,
 * or two or three when the translator joined them (the later ones are `joined`). The break is taken only once no text
 * still to come could match better (`bound`); until then the words after the first place a break could fall are not
 * settled, so nothing shown ever moves to another chunk. The choice uses the text alone, so it does not depend on when
 * the pieces arrive.
 */
export class TranslationAligner {
  readonly target: Language
  private readonly placed: string[] = []
  /** Offsets into the translation text of each chunk's settled piece. */
  private readonly spans: { start: number; end: number }[] = []
  private readonly joined: boolean[] = []
  /** First chunk the translation is arriving for. */
  private head = 0
  /** Translation characters already placed. */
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
  private stableEnd: number | undefined
  private wordEnds: ((offset: number) => boolean) | undefined
  /** The last piece placed: its group and cost, so the chunk after it can still be joined to it (`starts`). */
  private previous: { start: number; length: number; kind: EndKind; inside: Inside; cost: number } | undefined
  /** The head whose joining to the piece before was settled (`joinWaitMs` ran out): it starts its own piece. */
  private ownHead = -1
  /** Offset of the translation at or before which no break is taken (the wait ran out and a later break fits better). */
  private passed = -1
  /**
   * Chunks that follow a length cut whose opening words (up to their first mark) were translated in the piece before:
   * the translation of a sentence cut mid-way cannot be cut there, so when that piece ended on the same kind of mark,
   * those words are not this chunk's to match ("…stay for a few days / next week. She'll sleep…" under
   * 还有一件事，下个星期我妹妹要来住几天。 / 她睡我房间，我睡沙发。). Chunk index → kind of the piece's end.
   */
  private readonly cutTails = new Map<number, EndKind>()

  constructor(target: Language = 'en') {
    this.target = target
  }

  /**
   * `source` is the said text (for chunk lengths, ends and the first word of the next chunk); `ranges` are the chunks
   * this stream translates, in order. `translation` is the whole translation so far.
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
    this.final = translationFinal
    if (this.consumed === 0) this.seenFull = translation
    this.stableEnd = translationFinal ? translation.length : options.stableEnd ?? translation.length
    this.wordEnds = options.wordEnds
    this.rebase(translation, options)
    this.groups.clear()
    let rest = translation.length > this.consumed ? translation.slice(this.consumed) : ''
    const allClosed = ranges.length > 0 && ranges[ranges.length - 1]!.endsWith !== 'open'
    const ending = translationFinal && sourceFinal && allClosed
    while (this.head < ranges.length && ranges[this.head]!.endsWith !== 'open') {
      const candidates = this.candidates(rest)
      const choice = this.decide(source, ranges, rest, candidates, moreAfter, sourceFinal, ending, options, translation)
      if (choice === undefined) {
        // A join still open holds the head's words; past `waitMs` it is settled on what has arrived.
        if (this.joinWaitOver(translation, ranges, rest, options)) {
          this.settleJoin(source, ranges, rest, candidates, moreAfter, sourceFinal, options)
          continue
        }
        break
      }
      // The head's translation was in the piece before it.
      for (let k = this.head; k < choice.from; k++) this.joined[k] = true
      this.head = choice.from
      // Only the break is taken. Whether the chunks after the head share its piece is left to the text after it
      // (`starts`): the same break serves both, and nothing of those chunks shows until it is decided.
      const start = this.head
      const own = this.group(source, ranges, start, 1, options.openKeeps)
      const cost = this.lengthCost(choice.length, own) + A.kind[own.kind][choice.kind] + this.markCost(choice.inside, own)
      rest = this.advance(rest, choice.at, 1)
      this.previous = { start, length: choice.length, kind: choice.kind, inside: choice.inside, cost }
      if (choice.kind !== 'n' && ranges[start]!.endsWith === 'length') {
        this.cutTails.set(this.head, choice.kind)
        this.groups.clear()
      }
    }
    if (ending) {
      if (this.head < ranges.length) {
        this.settle(rest, this.consumed)
        this.consumed = translation.length
        for (let k = this.head + 1; k < ranges.length; k++) this.joined[k] = true
        this.head = ranges.length
      }
      this.partial = ''
      this.waiting = ''
      return
    }
    this.partialStart = this.consumed
    if (this.head >= ranges.length) {
      // Past the last chunk of this language: the rest waits for the next one.
      this.partial = ''
      this.waiting = rest.trimStart()
      return
    }
    // The head's arriving text runs to the first place a break could still fall (what follows may be the next chunk's,
    // so it waits); its settled part is the whole words before it.
    const { limit, settled } = this.settledIn(source, ranges, rest, this.candidates(rest), options)
    this.partial = rest.slice(0, limit)
    this.waiting = rest.slice(limit).trimStart()
    this.committedTo = Math.max(this.committedTo, this.consumed + settled)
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

  /** Places `rest.slice(0, at)` under the head group of `size` chunks and moves on to the chunk after it. */
  private advance(rest: string, at: number, size: number): string {
    this.settle(rest.slice(0, at), this.consumed)
    const skip = at + (rest.slice(at).length - rest.slice(at).trimStart().length)
    this.consumed += skip
    this.head += size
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
  private measure(text: string, from = 0, to = text.length): number {
    if (this.target === 'zh') return countChars(text, from, to)
    while (from < to && isSpaceCode(text.charCodeAt(from))) from++
    while (to > from && isSpaceCode(text.charCodeAt(to - 1))) to--
    if (to <= from) return 0
    const excess = this.numberExcess(text)
    return to - from - (excess[to]! - excess[from]!)
  }

  private excessMemo: { text: string; excess: Int32Array } | undefined

  /** Running total over `text` of each number word's letters past `englishPerChar` (`NUMBER_WORD`), counted at the word's end (memoised for the last text). */
  private numberExcess(text: string): Int32Array {
    if (this.excessMemo?.text === text) return this.excessMemo.excess
    const excess = new Int32Array(text.length + 1)
    for (const match of text.matchAll(NUMBER_WORD)) excess[match.index + match[0].length] = match[0].length - CHUNK_RULES.englishPerChar
    for (let i = 1; i <= text.length; i++) excess[i]! += excess[i - 1]!
    this.excessMemo = { text, excess }
    return excess
  }

  /** Source groups of one update, by first chunk and size. */
  private readonly groups = new Map<number, SourceGroup>()

  /**
   * Chunks `from` … `from + size - 1` as one group. An open chunk counts the least it will keep (`openKeeps`).
   */
  private group(source: string, ranges: readonly ChunkRange[], from: number, size: number, openKeeps: number | undefined): SourceGroup {
    const key = from * 8 + size
    const known = this.groups.get(key)
    if (known !== undefined) return known
    let count = 0
    let clause = 0
    let sentence = 0
    let kind: EndKind = 'n'
    let open = false
    let marks = 0
    for (let k = from; k < from + size; k++) {
      let range = ranges[k]!
      if (range.endsWith === 'open') {
        open = true
        if (openKeeps !== undefined) range = { ...range, end: Math.max(range.start, Math.min(range.end, openKeeps)) }
      }
      if (k === from) range = { ...range, start: this.ownStart(source, range, this.cutTails.get(k)) }
      // English source: its length with spaces and marks (as the 4.0 was measured); Chinese source: counted characters.
      count += this.target === 'zh' ? englishLength(source.slice(range.start, range.end).trim()) : countChars(source, range.start, range.end)
      // The chunk's end: its trailing marks. Marks before them are inside the group. The ends of its earlier chunks are
      // not: a group of several chunks is one piece of translation because the translation has no mark there.
      let end = range.end
      while (end > range.start && isSpaceCode(source.charCodeAt(end - 1))) end--
      let tail = end
      while (tail > range.start && kindOfMark(source.charAt(tail - 1)) !== null) tail--
      for (let i = range.start; i < end; i++) {
        const mark = kindOfMark(source.charAt(i))
        if (mark === null) continue
        // An English mark counts only before a space or the end ("3.5", "7:30" are words).
        if (this.target === 'zh' && i + 1 < end && !isSpaceCode(source.charCodeAt(i + 1)) && kindOfMark(source.charAt(i + 1)) === null) continue
        marks++
        if (i >= tail) continue
        if (mark === 'c') clause++
        else sentence++
        // A run of marks is one end.
        while (i + 1 < end && kindOfMark(source.charAt(i + 1)) !== null) i++
      }
      if (k === from + size - 1) {
        kind = 'n'
        for (let i = end - 1; i >= tail; i--) {
          const mark = kindOfMark(source.charAt(i))
          if (mark !== null && (kind === 'n' || kind === 'c')) kind = mark
        }
      }
    }
    const value: SourceGroup = { size: Math.max(1, count), kind, inside: { clause, sentence }, bare: marks === 0, open }
    this.groups.set(key, value)
    return value
  }

  /**
   * Where chunk `range`'s own words start: after its opening words when they end the sentence a length cut split and the
   * piece before ended on the same kind of mark (`cutTails`), else at its start. A mark not arrived yet leaves the start.
   */
  private ownStart(source: string, range: ChunkRange, tail: EndKind | undefined): number {
    if (tail === undefined) return range.start
    let words = false
    for (let i = range.start; i < range.end; i++) {
      const mark = kindOfMark(source.charAt(i))
      if (mark === null) {
        if (!isSpaceCode(source.charCodeAt(i)) && !isMarkChar(source.charAt(i))) words = true
        continue
      }
      // An English mark counts only before a space or the end ("3.5", "7:30" are words).
      if (this.target === 'zh' && i + 1 < range.end && !isSpaceCode(source.charCodeAt(i + 1)) && kindOfMark(source.charAt(i + 1)) === null) continue
      if (!words || (mark === 'c') !== (tail === 'c')) return range.start
      let end = i + 1
      while (end < range.end && (kindOfMark(source.charAt(end)) !== null || CLOSERS.includes(source.charAt(end)) || isSpaceCode(source.charCodeAt(end)))) end++
      return end < range.end ? end : range.start
    }
    return range.start
  }

  /** Expected translation length of a source group: about 4 English characters per Chinese character, or the inverse. */
  private expected(group: SourceGroup): number {
    return Math.max(1, this.target === 'zh' ? group.size / CHUNK_RULES.englishPerChar : group.size * CHUNK_RULES.englishPerChar)
  }

  /** How unlikely a translation of `length` is for a group (−log likelihood of its log ratio; its spread narrows with length). */
  private lengthCost(length: number, group: SourceGroup): number {
    const expected = this.expected(group)
    const han = this.target === 'en' ? group.size : expected
    const variance = A.spread / Math.max(1, han) + A.spreadFloor
    const d = Math.log(Math.max(1, length) / expected)
    return (d * d) / (2 * variance)
  }

  /**
   * The least `lengthCost` can be for a piece of `length`: exact for a closed group; for an open one (its source still
   * growing, so the expected length only rises) zero once the piece is as long as the least expected.
   */
  private lengthFloor(length: number, group: SourceGroup): number {
    return group.open && length >= this.expected(group) ? 0 : this.lengthCost(length, group)
  }

  private markCost(inside: Inside, group: SourceGroup): number {
    if (group.bare) return 0
    const total = Math.abs(inside.clause + inside.sentence - group.inside.clause - group.inside.sentence)
    return A.marks * total + A.swap * Math.max(0, Math.abs(inside.sentence - group.inside.sentence) - total)
  }

  /** The least `markCost` of a piece that holds at least the marks `inside` (more may come before its end). */
  private markFloor(inside: Inside, group: SourceGroup): number {
    if (group.bare) return 0
    return A.marks * Math.max(0, inside.clause + inside.sentence - group.inside.clause - group.inside.sentence)
  }

  /** The cost of breaking at `candidate` for a closed group (lower is better). */
  private cost(rest: string, candidate: Candidate, group: SourceGroup, size: number): number {
    return this.lengthCost(this.measure(rest, 0, candidate.at), group) + A.kind[group.kind][candidate.kind] + this.markCost(candidate.inside, group) + A.prior[size - 1]!
  }

  /**
   * The places in `rest` where the translation could break, in order: after each mark (a run of marks and closers is
   * one end) that is followed by a space (English) or anything (Chinese), and before each word that could be a cue.
   */
  private candidates(rest: string): Candidate[] {
    const memo = this.candidateMemo
    if (memo !== undefined && memo.rest === rest && memo.final === this.final && memo.consumed === this.consumed) return memo.list
    const out: Candidate[] = []
    const zh = this.target === 'zh'
    let clause = 0
    let sentence = 0
    const length = rest.length
    for (let i = 0; i < length; i++) {
      const ch = rest.charAt(i)
      const mark = kindOfMark(ch)
      if (mark !== null) {
        let at = i + 1
        let kind: EndKind = mark
        if (zh) {
          while (at < length && (ZH_TRAIL.includes(rest.charAt(at)) || kindOfMark(rest.charAt(at)) !== null)) {
            const more = kindOfMark(rest.charAt(at))
            if (more !== null && more !== 'c' && (kind === 'c' || kind === 's')) kind = more
            at++
          }
          // Never inside a number ("7:30", "3.5") or at the very end of text that may go on inside its word.
          if (!this.final && (at >= length ? mayContinueWord(rest, at) : '.,:'.includes(ch) && isDigitCode(rest.charCodeAt(i - 1)) && isDigitCode(rest.charCodeAt(at)))) {
            i = at - 1
            continue
          }
        } else {
          while (at < length && (SENTENCE_TRAIL.includes(rest.charAt(at)) || kindOfMark(rest.charAt(at)) !== null)) {
            const more = kindOfMark(rest.charAt(at))
            if (more !== null && more !== 'c' && (kind === 'c' || kind === 's')) kind = more
            at++
          }
          // The mark must be followed by a space: "3.50" is one word, and a delivery that stops at "3." may go on.
          const spaced = at < length ? isSpaceCode(rest.charCodeAt(at)) : this.final
          const abbreviation = ch === '.' && ABBREVIATION.test(rest.slice(Math.max(0, i - 4), i))
          if (!spaced || abbreviation) {
            i = at - 1
            continue
          }
        }
        if (i > 0) out.push({ at, kind, inside: { clause, sentence }, cueFrom: -1, sure: true })
        if (kind === 'c') clause++
        else sentence++
        i = at - 1
        continue
      }
      // A cue word may open the next chunk's clause here (checked against that chunk when a break is chosen).
      if (zh) {
        // A word end the segmenter may still revise (or still make) is a break that may come, not one to take yet.
        const stable = this.stable(this.consumed + i)
        if (i > 0 && isHanCode(rest.charCodeAt(i)) && (!stable || this.wordEnds?.(this.consumed + i) === true) && kindOfMark(rest.charAt(i - 1)) === null) {
          out.push({ at: i, kind: 'n', inside: { clause, sentence }, cueFrom: i, sure: stable })
        }
      } else if (i > 0 && isSpaceCode(rest.charCodeAt(i)) && !isSpaceCode(rest.charCodeAt(i - 1)) && kindOfMark(rest.charAt(i - 1)) === null && i + 1 < length && !DANGLING.test(rest.slice(Math.max(0, i - 6), i))) {
        out.push({ at: i, kind: 'n', inside: { clause, sentence }, cueFrom: i + 1, sure: true })
      }
    }
    this.candidateMemo = { rest, final: this.final, consumed: this.consumed, list: out, inside: { clause, sentence } }
    return out
  }

  private candidateMemo: { rest: string; final: boolean; consumed: number; list: Candidate[]; inside: Inside } | undefined

  /** The marks in all of `rest` (the last `candidates` scan). */
  private marksIn(): Inside {
    return this.candidateMemo?.inside ?? { clause: 0, sentence: 0 }
  }

  /** The wait ran out past this place and a later break was preferred (`passed`): it is not taken. */
  private isPassed(candidate: Candidate): boolean {
    return this.consumed + candidate.at <= this.passed
  }

  /** A Chinese word end at this offset of the translation will not be re-split. */
  private stable(offset: number): boolean {
    return this.final || this.stableEnd === undefined || offset <= this.stableEnd
  }

  /**
   * The cue at `candidate` opens the clause of chunk `next`: its word is whole and is the cue for that chunk's first
   * word. With `next` not known yet, any cue counts. `sure`: only a whole cue word; otherwise a word still arriving at
   * the end of the text may become one, so it counts as a possible break (what is shown never has to shrink).
   */
  private cueOpens(rest: string, candidate: Candidate, source: string, next: ChunkRange | undefined, known: boolean, sure = true): boolean {
    const after = rest.slice(candidate.cueFrom, candidate.cueFrom + CUE_SPAN)
    // A word still arriving, or a connective whose subject has not ("…room and " may become "…room and I'll").
    if (!sure && !this.final && (this.target === 'zh' ? rest.length - candidate.cueFrom < 2 : /^(?:(?:and|so|but)\s+)?\S*$/i.test(rest.slice(candidate.cueFrom)))) return true
    const table = this.target === 'zh' ? CUES_TO_ZH : CUES
    if (!known || next === undefined) return table.some(([, to]) => this.wholeCue(after, to, candidate.cueFrom, rest.length))
    const nextText = source.slice(next.start, next.end).trimStart()
    const cue = table.find(([from]) => from.test(nextText))?.[1]
    return cue !== undefined && this.wholeCue(after, cue, candidate.cueFrom, rest.length)
  }

  /** The cue matches `after` as a whole word ("so" of "some" is not "so" until the next character shows it). */
  private wholeCue(after: string, cue: RegExp, from: number, length: number): boolean {
    const match = cue.exec(after)
    if (match === null) return false
    if (this.target === 'zh') return this.final || from + match[0].length < length || after.length >= 2
    return this.final || from + match[0].length < length
  }

  /** The next chunk is known well enough to read its first word: closed, or open with a few words in. */
  private nextKnown(source: string, next: ChunkRange | undefined): boolean {
    if (next === undefined) return false
    if (next.endsWith !== 'open') return true
    const text = source.slice(next.start, next.end)
    return this.target === 'zh' ? text.trim().split(/\s+/).length > 2 : countChars(text, 0, text.length) >= 2
  }

  /** A join of the head to the piece before is still open and the head's first words have waited `align.waitMs`. */
  private joinWaitOver(translation: string, ranges: readonly ChunkRange[], rest: string, options: AlignOptions): boolean {
    if (this.ownHead === this.head || this.previous === undefined || this.previous.start + 1 !== this.head || this.committedTo > this.consumed) return false
    return this.waitOver(translation, ranges, this.consumed, options)
  }

  /**
   * Settles whether the head starts its own piece or joins the one before, on what has arrived: the start whose best
   * break, or the least any break still to come could cost, is lower.
   */
  private settleJoin(source: string, ranges: readonly ChunkRange[], rest: string, candidates: readonly Candidate[], moreAfter: boolean, sourceFinal: boolean, options: AlignOptions): void {
    let pick = this.head
    let value = Number.POSITIVE_INFINITY
    for (const { from } of this.starts(source, ranges, options)) {
      const best = this.best(source, ranges, rest, candidates, moreAfter, false, options, from)
      const here = Math.min(best === undefined ? Number.POSITIVE_INFINITY : best.cost + best.extra, this.bound(source, ranges, rest, candidates, moreAfter, sourceFinal, options, from))
      if (here < value) {
        value = here
        pick = from
      }
    }
    for (let k = this.head; k < pick; k++) this.joined[k] = true
    if (pick > this.head) this.previous = undefined
    this.head = pick
    this.ownHead = pick
  }

  /**
   * Where the next piece of translation can start: at the head, or, while nothing of the head is settled, one or two
   * chunks on, with the chunks skipped joined to the piece before (`extra`: what that adds to the piece's cost; it is
   * negative when the piece fits the larger group better). Whether a piece covers one chunk or several is decided
   * here, by the text after it: Lin's "…let him in to take a look?" covers 如果你在的话，能不能帮我开一下门， and
   * 让他进去看看？ (the next text, "Once it's fixed, …", fits neither as 让他进去看看？'s own), while "…after work." covers
   * only 我下班以后去超市买菜， when "I should be home around seven." follows for 大概七点到家。
   */
  private starts(source: string, ranges: readonly ChunkRange[], options: AlignOptions): { from: number; extra: number }[] {
    const out = [{ from: this.head, extra: 0 }]
    const prev = this.previous
    if (prev === undefined || prev.start + 1 !== this.head || this.committedTo > this.consumed || this.ownHead === this.head) return out
    for (let size = 2; size <= A.prior.length; size++) {
      const last = ranges[prev.start + size - 1]
      if (last === undefined || last.endsWith === 'open') break
      const group = this.group(source, ranges, prev.start, size, options.openKeeps)
      const extra = this.lengthCost(prev.length, group) + A.kind[group.kind][prev.kind] + this.markCost(prev.inside, group) + A.prior[size - 1]! - prev.cost
      if (extra < A.joinBack) out.push({ from: prev.start + size, extra })
    }
    return out
  }

  /** The best break among the candidates (closed groups only), or undefined. */
  private best(source: string, ranges: readonly ChunkRange[], rest: string, candidates: readonly Candidate[], moreAfter: boolean, ending: boolean, options: AlignOptions, only?: number): Choice | undefined {
    let best: Choice | undefined
    const committed = this.committedTo - this.consumed
    for (const { from, extra } of this.starts(source, ranges, options)) {
      if (only !== undefined && from !== only) continue
      for (let size = 1; size <= A.prior.length && from + size - 1 < ranges.length; size++) {
        if (ranges[from + size - 1]!.endsWith === 'open') break
        const group = this.group(source, ranges, from, size, options.openKeeps)
        const next = ranges[from + size]
        if (next !== undefined || moreAfter) {
          const known = this.nextKnown(source, next)
          for (const candidate of candidates) {
            if (candidate.at < committed || candidate.at <= 0 || !candidate.sure || this.isPassed(candidate)) continue
            if (candidate.cueFrom >= 0 && (!known || !this.cueOpens(rest, candidate, source, next, true))) continue
            const own = this.cost(rest, candidate, group, size)
            // A place ruled out for the head never comes back: text before it may already show under the head.
            if (from === this.head && own > A.viable) continue
            if (best === undefined || own + extra < best.cost + best.extra) best = { at: candidate.at, from, size, cost: own, extra, length: this.measure(rest, 0, candidate.at), kind: candidate.kind, inside: candidate.inside }
          }
        } else if (ending && this.measure(rest) > 0) {
          // The last group takes the rest of the translation.
          const end = rest.trimEnd()
          const kind = kindOfMark(end.charAt(end.length - 1)) ?? 'n'
          const all = this.marksIn()
          const inside = kind === 'n' ? all : { clause: all.clause - (kind === 'c' ? 1 : 0), sentence: all.sentence - (kind === 'c' ? 0 : 1) }
          const length = this.measure(rest)
          const own = this.lengthCost(length, group) + A.kind[group.kind][kind] + this.markCost(inside, group) + A.prior[size - 1]!
          if (best === undefined || own + extra < best.cost + best.extra) best = { at: rest.length, from, size, cost: own, extra, length, kind, inside }
        }
      }
    }
    return best
  }

  /**
   * The least cost any break could have that is not on the table yet: at text still to come, or for a group with a
   * chunk still open (its size, end and marks not final).
   */
  private bound(source: string, ranges: readonly ChunkRange[], rest: string, candidates: readonly Candidate[], moreAfter: boolean, sourceFinal: boolean, options: AlignOptions, only?: number): number {
    let bound = Number.POSITIVE_INFINITY
    const length = this.measure(rest)
    const marks = this.marksIn()
    const committed = this.committedTo - this.consumed
    for (const { from, extra } of this.starts(source, ranges, options)) {
      if (only !== undefined && from !== only) continue
      for (let size = 1; size <= A.prior.length; size++) {
        // A group may take a chunk not said yet only while the speech goes on.
        if (from + size - 1 >= ranges.length && sourceFinal) break
        const group = from + size - 1 < ranges.length ? this.group(source, ranges, from, size, options.openKeeps) : undefined
        const prior = extra + A.prior[size - 1]!
        if (group === undefined || group.open) {
          // Not said or not closed yet: its size can only grow, its end and marks are unknown.
          let floor = group === undefined || !this.final ? 0 : Number.POSITIVE_INFINITY
          if (group !== undefined) {
            for (const candidate of candidates) {
              if (candidate.at < committed || candidate.at <= 0 || this.isPassed(candidate)) continue
              if (candidate.cueFrom >= 0 && !this.cueOpens(rest, candidate, source, undefined, false, false)) continue
              floor = Math.min(floor, this.lengthFloor(this.measure(rest, 0, candidate.at), group))
            }
          }
          bound = Math.min(bound, prior + floor)
          continue
        }
        // The last chunk said so far: its breaks that have arrived are taken once the next chunk starts (`best` waits
        // for it), so they are still to come too ("…around seven." for 大概七点到家。 before 你想吃什么… is said).
        if (ranges[from + size] === undefined && !moreAfter && !sourceFinal) {
          for (const candidate of candidates) {
            if (candidate.at < committed || candidate.at <= 0 || !candidate.sure || candidate.cueFrom >= 0 || this.isPassed(candidate)) continue
            bound = Math.min(bound, extra + this.cost(rest, candidate, group, size))
          }
        }
        if (this.final) continue
        // Text still to come: every mark in `rest` is inside such a piece, and it is at least this long.
        const lengthFloor = length >= this.expected(group) ? this.lengthCost(length, group) : 0
        bound = Math.min(bound, prior + lengthFloor + this.markFloor(marks, group))
      }
    }
    return bound
  }

  /** The break to take now: the best one, once nothing still to come could beat it. */
  private decide(source: string, ranges: readonly ChunkRange[], rest: string, candidates: readonly Candidate[], moreAfter: boolean, sourceFinal: boolean, ending: boolean, options: AlignOptions, translation: string): Choice | undefined {
    const best = this.best(source, ranges, rest, candidates, moreAfter, ending, options)
    if (best === undefined) return undefined
    if (best.at >= rest.length && !ending && !this.final) return undefined
    if (ending) return best
    const bound = this.bound(source, ranges, rest, candidates, moreAfter, sourceFinal, options)
    if (best.cost + best.extra <= bound) return best
    if (!this.waitOver(translation, ranges, this.consumed + best.at, options)) return undefined
    // The wait ran out. A break still to come that could fit much better wins over the best that has arrived: the held
    // words stay with the head (no break at or before this place is taken any more).
    if (best.from === this.head && best.cost + best.extra - bound >= A.laterBy) {
      this.passed = this.consumed + best.at
      return undefined
    }
    return best
  }

  /**
   * The words from `offset` on have waited `align.waitMs` since the first of them arrived: what can be decided is
   * decided on what has arrived (`timing` gives the arrival times; without it nothing is timed and the text decides).
   */
  private waitOver(translation: string, ranges: readonly ChunkRange[], offset: number, options: AlignOptions): boolean {
    const timing = options.timing
    if (timing === undefined) return false
    let first = offset
    while (first < translation.length && isSpaceCode(translation.charCodeAt(first))) first++
    if (first >= translation.length) return false
    const arrived = timing.translationAt(first)
    const now = Math.max(timing.translationAt(translation.length - 1) ?? Number.NEGATIVE_INFINITY, timing.sourceEndAt(ranges.length - 1) ?? Number.NEGATIVE_INFINITY)
    return arrived !== undefined && now - arrived >= A.waitMs
  }

  /**
   * The head's settled length in `rest`: whole words before the first place a break could ever be taken (a candidate
   * whose cost could still be under `align.viable` for some group), and none while the head may still be joined to
   * the piece before it. The result is committed (`committedTo`): no break is taken inside it later.
   */
  private settledIn(source: string, ranges: readonly ChunkRange[], rest: string, candidates: readonly Candidate[], options: AlignOptions): { limit: number; settled: number } {
    const from = Math.max(0, this.committedTo - this.consumed)
    if (from >= rest.length) return { limit: rest.length, settled: rest.length }
    if (this.starts(source, ranges, options).length > 1) return { limit: from, settled: from }
    let limit = rest.length
    for (const candidate of candidates) {
      // A break right at what is settled is still a break: nothing after it settles.
      if (candidate.at < from || candidate.at <= 0 || this.isPassed(candidate)) continue
      if (this.possible(source, ranges, rest, candidate, options)) {
        limit = candidate.at
        break
      }
    }
    // Back to the last whole word that ends for certain at or before it.
    for (let e = limit; e > from; e--) if (this.wordEndsAt(rest, e)) return { limit, settled: e }
    return { limit, settled: from }
  }

  /**
   * A break at `candidate` could still be taken: for some group from the head its cost can be at most `align.viable`
   * (for a group with a chunk still open, at its least). Once ruled out, a place stays ruled out: an open chunk only
   * grows, and the next chunk's first words only narrow the cue words.
   */
  private possible(source: string, ranges: readonly ChunkRange[], rest: string, candidate: Candidate, options: AlignOptions): boolean {
    const head = this.head
    if (head >= ranges.length) return true
    const length = this.measure(rest, 0, candidate.at)
    for (let size = 1; size <= A.prior.length && head + size - 1 < ranges.length; size++) {
      const group = this.group(source, ranges, head, size, options.openKeeps)
      const next = ranges[head + size]
      if (candidate.cueFrom >= 0 && !this.cueOpens(rest, candidate, source, next, !group.open && this.nextKnown(source, next), false)) continue
      const floor = A.prior[size - 1]! + (group.open ? this.lengthFloor(length, group) : this.lengthCost(length, group) + A.kind[group.kind][candidate.kind] + this.markCost(candidate.inside, group))
      if (floor <= A.viable) return true
    }
    return false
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
