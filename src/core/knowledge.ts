import type { Dictionary } from './dict/dictionary'
import type { KeyValueStorage } from './storage'

/**
 * - `new`: heard in fewer than `HEARD_AFTER_UTTERANCES` separate utterances.
 * - `heard`: heard often enough to be familiar, not in the review deck.
 * - `practising`: saved to the review deck.
 * - `known`: the scheduler expects it to be remembered for 3 weeks or more,
 *   or the owner marked it known.
 */
export type WordState = 'new' | 'heard' | 'practising' | 'known'

/** A word becomes `heard` after this many separate utterances. */
export const HEARD_AFTER_UTTERANCES = 3

export interface WordRecord {
  readonly word: string
  /** Separate final utterances the word was heard in. */
  readonly heardCount: number
  readonly firstHeardAt: number | null
  readonly lastHeardAt: number | null
  /** In the review deck. */
  readonly practising: boolean
  /** The owner marked it known (long-press), or it was seeded as known. */
  readonly markedKnown: boolean
  /** Seeded from HSK as familiar: counts as `heard` at least. */
  readonly seededHeard: boolean
  /** The review scheduler's stability for the listening card is 21 days or more. */
  readonly scheduledKnown: boolean
}

export interface WordStateChange {
  readonly word: string
  readonly from: WordState
  readonly to: WordState
}

export type WordStateListener = (changes: readonly WordStateChange[]) => void

interface StoredRecord {
  h: number
  f: number | null
  l: number | null
  p: 0 | 1
  k: 0 | 1
  sh: 0 | 1
  r: 0 | 1
}

const PREFIX = 'k/w/'
const EMPTY: StoredRecord = { h: 0, f: null, l: null, p: 0, k: 0, sh: 0, r: 0 }

export function stateOf(record: Pick<WordRecord, 'heardCount' | 'practising' | 'markedKnown' | 'seededHeard' | 'scheduledKnown'> | undefined): WordState {
  if (record === undefined) return 'new'
  if (record.markedKnown) return 'known'
  if (record.practising) return record.scheduledKnown ? 'known' : 'practising'
  if (record.seededHeard || record.heardCount >= HEARD_AFTER_UTTERANCES) return 'heard'
  return 'new'
}

function toRecord(word: string, stored: StoredRecord): WordRecord {
  return {
    word,
    heardCount: stored.h,
    firstHeardAt: stored.f,
    lastHeardAt: stored.l,
    practising: stored.p === 1,
    markedKnown: stored.k === 1,
    seededHeard: stored.sh === 1,
    scheduledKnown: stored.r === 1,
  }
}

/**
 * Per-word knowledge. Records load lazily from storage on first lookup and
 * stay cached, so `getState` on the caption hot path is a Map lookup.
 */
export class Knowledge {
  private readonly storage: KeyValueStorage
  private readonly cache = new Map<string, StoredRecord | null>()
  private readonly states = new Map<string, WordState>()
  private readonly listeners = new Set<WordStateListener>()

  constructor(storage: KeyValueStorage) {
    this.storage = storage
  }

  getState(word: string): WordState {
    const cached = this.states.get(word)
    if (cached !== undefined) return cached
    const stored = this.load(word)
    const state = stored === null ? 'new' : stateOf(toRecord(word, stored))
    this.states.set(word, state)
    return state
  }

  getRecord(word: string): WordRecord | undefined {
    const stored = this.load(word)
    return stored === null ? undefined : toRecord(word, stored)
  }

  /**
   * Counts one final utterance. `words` should be the learnable words of that
   * utterance; repeats inside one utterance count once.
   */
  recordHeard(words: Iterable<string>, time: number): void {
    const unique = new Set(words)
    this.mutate(unique, (stored) => ({
      ...stored,
      h: stored.h + 1,
      f: stored.f ?? time,
      l: time,
    }))
  }

  markKnown(word: string): void {
    this.mutate([word], (stored) => ({ ...stored, k: 1 }))
  }

  /** Undoes `markKnown` (and a seeded "known"). The word returns to the state its history gives. */
  unmarkKnown(word: string): void {
    this.mutate([word], (stored) => ({ ...stored, k: 0 }))
  }

  setPractising(word: string, practising: boolean): void {
    this.mutate([word], (stored) => ({ ...stored, p: practising ? 1 : 0, r: practising ? stored.r : 0 }))
  }

  setScheduledKnown(word: string, known: boolean): void {
    this.mutate([word], (stored) => ({ ...stored, r: known ? 1 : 0 }))
  }

  /**
   * Seeds words of the given HSK levels so day one is not all new. Words with
   * any history are left alone, so calling this again is harmless.
   */
  seedFromHsk(dictionary: Dictionary, options: { levels?: readonly number[]; as?: 'known' | 'heard' } = {}): number {
    const levels = options.levels ?? [1, 2]
    const as = options.as ?? 'known'
    const words: string[] = []
    for (const id of dictionary.idsWithHsk(levels)) {
      if (dictionary.isParticle(id)) continue
      const word = dictionary.wordOf(id)
      if (this.load(word) === null) words.push(word)
    }
    this.mutate(words, (stored) => (as === 'known' ? { ...stored, k: 1 } : { ...stored, sh: 1 }))
    return words.length
  }

  /** Every stored record. Scans storage; for summaries, not for the caption path. */
  allRecords(): WordRecord[] {
    return this.storage.keys(PREFIX).map((key) => {
      const word = key.slice(PREFIX.length)
      return toRecord(word, this.load(word) ?? EMPTY)
    })
  }

  subscribe(listener: WordStateListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private load(word: string): StoredRecord | null {
    const cached = this.cache.get(word)
    if (cached !== undefined) return cached
    const raw = this.storage.getString(PREFIX + word)
    const stored = raw === undefined ? null : (JSON.parse(raw) as StoredRecord)
    this.cache.set(word, stored)
    return stored
  }

  private mutate(words: Iterable<string>, change: (stored: StoredRecord) => StoredRecord): void {
    const changes: WordStateChange[] = []
    for (const word of words) {
      const before = this.load(word)
      const from = this.getState(word)
      const next = change(before ?? EMPTY)
      this.cache.set(word, next)
      this.storage.set(PREFIX + word, JSON.stringify(next))
      const to = stateOf(toRecord(word, next))
      this.states.set(word, to)
      if (from !== to) changes.push({ word, from, to })
    }
    if (changes.length === 0) return
    for (const listener of this.listeners) listener(changes)
  }
}
