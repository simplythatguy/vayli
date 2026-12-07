import type { Analyzer } from './analyzer'
import { annotate, type AnnotatedToken } from './annotate'
import { Chunker, EnglishAligner, type ChunkEnd, type ChunkRange } from './chunks'
import type { Knowledge, WordState } from './knowledge'
import type { Token } from './segment'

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

/** A short piece of a turn (a sentence, or a clause of a long one) with its English under it. */
export interface Chunk {
  /** Stable within the turn: "c0", "c1", …; never reused or renumbered. */
  readonly id: string
  readonly index: number
  /** UTF-16 offsets into the line's text. A closed chunk's range never changes. */
  readonly start: number
  readonly end: number
  readonly closed: boolean
  /** Why it closed: 'sentence', 'clause', 'length', 'pause', 'final', or 'open' while still arriving. */
  readonly endsWith: ChunkEnd
  /** English settled under this chunk. Never moves once shown. */
  readonly english: string
  /** English still arriving under this chunk (draw it as partial). */
  readonly englishPartial: string
  /** No English of its own: it shares the English of the chunk before it (the translator joined them). */
  readonly joined: boolean
}

export interface LineSnapshot {
  readonly text: string
  readonly words: readonly WordView[]
  /** The text in chunks, in order; every word's `chunk` indexes this. */
  readonly chunks: readonly Chunk[]
  /** Translation that arrived before the Chinese chunk it belongs to (the owner's own English, which is ahead of its Chinese). */
  readonly englishWaiting: string
  /** Increases on every change (new text or a word state change). */
  readonly version: number
}

/** What a live line asks the core about its conversation. */
export interface LineMarks {
  /** True when `word` has not appeared earlier in the conversation than the line `lineId`. */
  isFirstAppearance(word: string, lineId: string | undefined): boolean
}

/**
 * Tokens that end at least this many characters before the first changed
 * character are never re-split, so revisions of the last few words of a
 * caption leave the rest of the line untouched.
 */
export const STABLE_LOOKBACK = 4

const EMPTY: LineSnapshot = { text: '', words: [], chunks: [], englishWaiting: '', version: 0 }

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

/**
 * A caption line that is still being revised. Feed it every partial and the
 * final text; it re-splits only the changed tail and reuses `WordView`
 * objects that did not change, so memoised rows skip re-rendering.
 */
export class LiveLine {
  private readonly analyzer: Analyzer
  private readonly knowledge: Knowledge
  private readonly onDispose: (line: LiveLine) => void
  private readonly marks: LineMarks | undefined
  private lineId: string | undefined
  private tokens: Token[] = []
  private snapshot: LineSnapshot = EMPTY
  private final = false
  private readonly chunker = new Chunker()
  private readonly aligner = new EnglishAligner()
  private english = ''
  private englishFinal = false
  private spot: { readonly start: number; readonly word: string } | null = null
  private readonly listeners = new Set<() => void>()
  private readonly settledListeners = new Set<() => void>()

  constructor(analyzer: Analyzer, knowledge: Knowledge, onDispose: (line: LiveLine) => void, options: { id?: string; marks?: LineMarks } = {}) {
    this.analyzer = analyzer
    this.knowledge = knowledge
    this.onDispose = onDispose
    this.lineId = options.id
    this.marks = options.marks
  }

  /** The turn id this line shows, once known (`createLiveLine(id)` or when it is logged). */
  get id(): string | undefined {
    return this.lineId
  }

  /** Current text split into words with state, pinyin and gloss, and into chunks with their English. */
  getSnapshot = (): LineSnapshot => this.snapshot

  /** For `useSyncExternalStore(line.subscribe, line.getSnapshot)`. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /**
   * Replaces the line's Chinese with the latest partial or final caption.
   * `final` closes the last chunk.
   */
  update(text: string, options?: { final?: boolean }): LineSnapshot {
    const final = options?.final ?? this.final
    const previous = this.snapshot.text
    if (text === previous && final === this.final) return this.snapshot
    this.final = final
    if (text !== previous) {
      let common = 0
      const limit = Math.min(text.length, previous.length)
      while (common < limit && text.charCodeAt(common) === previous.charCodeAt(common)) common++
      const stableEnd = common - STABLE_LOOKBACK
      let keep = 0
      while (keep < this.tokens.length && this.tokens[keep]!.end <= stableEnd) keep++
      const tokens = this.tokens.slice(0, keep)
      this.analyzer.segmenter.segmentFrom(text, keep === 0 ? 0 : tokens[keep - 1]!.end, tokens)
      this.tokens = tokens
    }
    this.chunker.update(text, this.tokens, final, text.length - STABLE_LOOKBACK)
    this.rebuild(text)
    return this.snapshot
  }

  /** Replaces the turn's English (the translation stream for a roommate, the owner's own words for the owner). */
  updateEnglish(text: string, options?: { final?: boolean }): LineSnapshot {
    const final = options?.final ?? false
    if (text === this.english && final === this.englishFinal) return this.snapshot
    this.english = text
    this.englishFinal = final
    // Words do not depend on the English: only the chunks' English changes.
    const ranges = this.chunker.ranges()
    this.aligner.update(this.snapshot.text, ranges, this.english, this.englishFinal, this.final)
    const chunks = this.buildChunks(ranges)
    const englishWaiting = this.aligner.englishWaiting
    const same = chunks.length === this.snapshot.chunks.length && chunks.every((chunk, i) => chunk === this.snapshot.chunks[i]) && englishWaiting === this.snapshot.englishWaiting
    if (!same) this.publish({ ...this.snapshot, chunks, englishWaiting, version: this.snapshot.version + 1 })
    else this.notifySettled()
    return this.snapshot
  }

  /** A pause in speech: closes the chunk still arriving when it is long enough to stand alone. */
  pause(): LineSnapshot {
    if (this.chunker.pause()) this.rebuild(this.snapshot.text)
    return this.snapshot
  }

  /** True when the Chinese and the English are both final: the chunks and their English will not change. */
  get settled(): boolean {
    return this.final && this.englishFinal
  }

  /** Re-reads word states after they changed. Called by the core. */
  refreshStates(changed: ReadonlySet<string>): void {
    if (!this.snapshot.words.some((word) => changed.has(word.text))) return
    this.rebuild(this.snapshot.text)
  }

  /** Sets the turn's spotlight. Called by the core when it is chosen; it never changes after. */
  setSpotlight(spotlight: { readonly start: number; readonly word: string } | null): void {
    if (this.spot !== null || spotlight === null) return
    this.spot = { start: spotlight.start, word: spotlight.word }
    this.rebuild(this.snapshot.text)
  }

  /** Names the line once it is logged. Called by the core. */
  bind(id: string): void {
    this.lineId ??= id
  }

  /** Called once when the line becomes settled. Used by the core to store the chunks' English with the logged line. */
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

  private rebuild(text: string): void {
    const annotated = annotate(this.analyzer.dictionary, this.tokens)
    const ranges = this.chunker.ranges()
    this.aligner.update(text, ranges, this.english, this.englishFinal, this.final)
    const chunks = this.buildChunks(ranges)
    const old = this.snapshot.words
    const words: WordView[] = new Array(annotated.length)
    let dotted: Set<string> | undefined
    let chunk = 0
    for (let i = 0; i < annotated.length; i++) {
      const token = annotated[i]!
      while (chunk + 1 < ranges.length && token.start >= ranges[chunk]!.end) chunk++
      const state = token.learnable ? this.knowledge.getState(token.text) : null
      let dots = false
      if (state === 'practising' && this.marks !== undefined) {
        dotted ??= new Set()
        if (!dotted.has(token.text)) {
          dotted.add(token.text)
          dots = this.marks.isFirstAppearance(token.text, this.lineId)
        }
      }
      const spotlight = this.spot !== null && token.start === this.spot.start && token.text === this.spot.word
      const previous = old[i]
      words[i] = previous !== undefined && sameView(previous, token, state, spotlight, dots, chunk) ? previous : { ...token, state, spotlight, dots, chunk }
    }
    this.publish({ text, words, chunks, englishWaiting: this.aligner.englishWaiting, version: this.snapshot.version + 1 })
  }

  private publish(snapshot: LineSnapshot): void {
    this.snapshot = snapshot
    for (const listener of this.listeners) listener()
    this.notifySettled()
  }

  private settledBefore = false

  private notifySettled(): void {
    if (this.settled && !this.settledBefore) {
      this.settledBefore = true
      for (const listener of [...this.settledListeners]) listener()
    }
  }

  private buildChunks(ranges: readonly ChunkRange[]): Chunk[] {
    const aligner = this.aligner
    const old = this.snapshot.chunks
    return ranges.map((range, index) => {
      const english = aligner.englishOf(index)
      const englishPartial = aligner.partialOf(index)
      const joined = aligner.joinedOf(index)
      const previous = old[index]
      if (
        previous !== undefined &&
        previous.start === range.start &&
        previous.end === range.end &&
        previous.endsWith === range.endsWith &&
        previous.english === english &&
        previous.englishPartial === englishPartial &&
        previous.joined === joined
      ) {
        return previous
      }
      return { id: `c${index}`, index, start: range.start, end: range.end, closed: range.endsWith !== 'open', endsWith: range.endsWith, english, englishPartial, joined }
    })
  }
}
