import type { Analyzer } from './analyzer'
import { annotate, type AnnotatedToken } from './annotate'
import type { Knowledge, WordState } from './knowledge'
import type { Token } from './segment'

/** One token of a caption line as a screen draws it. */
export interface WordView extends AnnotatedToken {
  /** Knowledge state for learnable words; null for particles, numbers, Latin, punctuation. */
  readonly state: WordState | null
}

export interface LineSnapshot {
  readonly text: string
  readonly words: readonly WordView[]
  /** Increases on every change (new text or a word state change). */
  readonly version: number
}

/**
 * Tokens that end at least this many characters before the first changed
 * character are never re-split, so revisions of the last few words of a
 * caption leave the rest of the line untouched.
 */
export const STABLE_LOOKBACK = 4

const EMPTY: LineSnapshot = { text: '', words: [], version: 0 }

function sameView(a: WordView, b: AnnotatedToken, state: WordState | null): boolean {
  return (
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
  private tokens: Token[] = []
  private snapshot: LineSnapshot = EMPTY
  private readonly listeners = new Set<() => void>()

  constructor(analyzer: Analyzer, knowledge: Knowledge, onDispose: (line: LiveLine) => void) {
    this.analyzer = analyzer
    this.knowledge = knowledge
    this.onDispose = onDispose
  }

  /** Current text split into words with state, pinyin and gloss. */
  getSnapshot = (): LineSnapshot => this.snapshot

  /** For `useSyncExternalStore(line.subscribe, line.getSnapshot)`. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Replaces the line's text with the latest partial or final caption. */
  update(text: string): LineSnapshot {
    const previous = this.snapshot.text
    if (text === previous) return this.snapshot
    let common = 0
    const limit = Math.min(text.length, previous.length)
    while (common < limit && text.charCodeAt(common) === previous.charCodeAt(common)) common++
    const stableEnd = common - STABLE_LOOKBACK
    let keep = 0
    while (keep < this.tokens.length && this.tokens[keep]!.end <= stableEnd) keep++
    const tokens = this.tokens.slice(0, keep)
    this.analyzer.segmenter.segmentFrom(text, keep === 0 ? 0 : tokens[keep - 1]!.end, tokens)
    this.tokens = tokens
    this.rebuild(text)
    return this.snapshot
  }

  /** Re-reads word states after they changed. Called by the core. */
  refreshStates(changed: ReadonlySet<string>): void {
    if (!this.snapshot.words.some((word) => changed.has(word.text))) return
    this.rebuild(this.snapshot.text)
  }

  dispose(): void {
    this.listeners.clear()
    this.onDispose(this)
  }

  private rebuild(text: string): void {
    const annotated = annotate(this.analyzer.dictionary, this.tokens)
    const old = this.snapshot.words
    const words: WordView[] = new Array(annotated.length)
    for (let i = 0; i < annotated.length; i++) {
      const token = annotated[i]!
      const state = token.learnable ? this.knowledge.getState(token.text) : null
      const previous = old[i]
      words[i] = previous !== undefined && sameView(previous, token, state) ? previous : { ...token, state }
    }
    this.snapshot = { text, words, version: this.snapshot.version + 1 }
    for (const listener of this.listeners) listener()
  }
}
