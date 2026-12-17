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

/**
 * Participation (calm transcript 11.9): roommate speech counts toward "heard" only when the owner has a line, or an
 * English reaction, within this long before or after it. A real exchange has the owner speak or react at least every
 * minute or so, and a roommate's long story runs a minute or two between the owner's reactions; a drama, a TV or a call
 * in the next room runs for many minutes with no owner line at all. Two minutes either side keeps the first of those
 * whole, and the start of a talk the owner joins late, while dropping the second.
 */
export const PARTICIPATION_WINDOW_MS = 2 * 60 * 1000

/**
 * Why a word is `known`: the owner marked it (long-press), HSK seeding marked
 * it, or the review scheduler expects it to be remembered. null when not known
 * by any of these.
 */
export type KnownSource = 'owner' | 'hsk' | 'review' | null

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
  readonly knownSource: KnownSource
  /** When the owner last said the word in their own speech (epoch ms); null when never. */
  readonly saidAt: number | null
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
  /** `k` came from HSK seeding (1) or the owner (0). Absent in records from builds before 2026-12-07. */
  kh?: 0 | 1
  /** When the owner last said the word. Absent when never. */
  s?: number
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

const isEmpty = (stored: StoredRecord) => stored.h === 0 && stored.p === 0 && stored.k === 0 && stored.sh === 0 && stored.r === 0 && stored.s === undefined

function knownSourceOf(stored: StoredRecord): KnownSource {
  if (stored.k === 1) {
    // Older records did not say; a known word with no hearing and no review was seeded.
    if (stored.kh === undefined) return stored.h === 0 && stored.p === 0 ? 'hsk' : 'owner'
    return stored.kh === 1 ? 'hsk' : 'owner'
  }
  return stored.p === 1 && stored.r === 1 ? 'review' : null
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
    knownSource: knownSourceOf(stored),
    saidAt: stored.s ?? null,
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
   * utterance; repeats inside one utterance count once. A line held back by the
   * participation rule is counted later, so `time` may be older than the last.
   */
  recordHeard(words: Iterable<string>, time: number): void {
    const unique = new Set(words)
    this.mutate(unique, (stored) => ({
      ...stored,
      h: stored.h + 1,
      f: stored.f === null ? time : Math.min(stored.f, time),
      l: stored.l === null ? time : Math.max(stored.l, time),
    }))
  }

  /** The owner said these words at `time` ("You said it"). Keeps the latest time. */
  recordSaid(words: Iterable<string>, time: number): void {
    this.mutate(new Set(words), (stored) => ({ ...stored, s: stored.s === undefined ? time : Math.max(stored.s, time) }))
  }

  /**
   * Takes back "said" times that came from lines no longer the owner's (deleted, or given to another speaker).
   * `remaining` gives the times of the owner's lines still logged with the word.
   */
  forgetSaid(words: Iterable<string>, remaining: (word: string) => readonly number[]): void {
    this.mutate(
      new Set(words),
      (stored, word) => {
        const times = remaining(word)
        const next: StoredRecord = { ...stored }
        if (times.length === 0) delete next.s
        else next.s = Math.max(...times)
        return next
      },
      true,
    )
  }

  markKnown(word: string): void {
    this.mutate([word], (stored) => ({ ...stored, k: 1, kh: 0 }))
  }

  /** Undoes `markKnown` (and a seeded "known"). The word returns to the state its history gives. */
  unmarkKnown(word: string): void {
    this.mutate([word], (stored) => ({ ...stored, k: 0, kh: 0 }))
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
    this.mutate(words, (stored) => (as === 'known' ? { ...stored, k: 1, kh: 1 } : { ...stored, sh: 1 }))
    return words.length
  }

  /**
   * Undoes `seedFromHsk` for the given levels (the owner lowered their level):
   * words seeded as known or heard lose that, words the owner marked known
   * keep it, and hearing and review history stay. Returns how many words changed.
   */
  unseedFromHsk(dictionary: Dictionary, options: { levels: readonly number[] }): number {
    const words: string[] = []
    for (const id of dictionary.idsWithHsk(options.levels)) {
      const word = dictionary.wordOf(id)
      const stored = this.load(word)
      if (stored === null) continue
      if (stored.sh === 1 || knownSourceOf(stored) === 'hsk') words.push(word)
    }
    this.mutate(
      words,
      (stored) => (knownSourceOf(stored) === 'hsk' ? { ...stored, k: 0, kh: 0, sh: 0 } : { ...stored, sh: 0 }),
      true,
    )
    return words.length
  }

  /**
   * Takes back hearings that came from deleted utterances. `counts` holds how
   * many deleted utterances each word was in; `remaining` gives the times of
   * the utterances still logged with the word. A record left with no history
   * at all (never marked, saved or seeded) is deleted from storage.
   */
  forgetHeard(counts: ReadonlyMap<string, number>, remaining: (word: string) => readonly number[]): void {
    this.mutate(
      counts.keys(),
      (stored, word) => {
        const times = remaining(word)
        return {
          ...stored,
          h: Math.max(0, stored.h - (counts.get(word) ?? 0)),
          f: times.length === 0 ? null : Math.min(...times),
          l: times.length === 0 ? null : Math.max(...times),
        }
      },
      true,
    )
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

  /** Applies `change` to each word's record. With `dropEmpty`, a record left with no history is deleted. */
  private mutate(words: Iterable<string>, change: (stored: StoredRecord, word: string) => StoredRecord, dropEmpty = false): void {
    const changes: WordStateChange[] = []
    for (const word of words) {
      const before = this.load(word)
      const from = this.getState(word)
      const next = change(before ?? EMPTY, word)
      if (dropEmpty && isEmpty(next)) {
        this.cache.set(word, null)
        this.storage.remove(PREFIX + word)
      } else {
        this.cache.set(word, next)
        this.storage.set(PREFIX + word, JSON.stringify(next))
      }
      const to = stateOf(toRecord(word, next))
      this.states.set(word, to)
      if (from !== to) changes.push({ word, from, to })
    }
    if (changes.length === 0) return
    for (const listener of this.listeners) listener(changes)
  }
}

const HELD = 'k/x/'
const HELD_BACK = '1'
const COUNTED = 'c'

/**
 * The participation rule's mark on a roommate's Chinese line (`k/x/<id>`). Held (`"1"`): no owner line or reaction was
 * near it when it was logged, so it gave nothing to "heard"; it is counted, and becomes counted, when one arrives within
 * the window. Counted (`"c"`): it was counted because of an owner line or reaction near it, so it is reconsidered when
 * that evidence is taken back (corrected to someone else, deleted). Lines counted for any other reason (the owner's
 * own lines, lines logged before speaker recognition knew the owner, lines from builds before this mark) have none and
 * are never reconsidered. Stored, so a line still held when the app closes stays uncounted, and deleting it takes back
 * nothing it never gave.
 */
export class HeldLines {
  private readonly storage: KeyValueStorage

  constructor(storage: KeyValueStorage) {
    this.storage = storage
  }

  /** Held back: it gave nothing to "heard". */
  has(id: string): boolean {
    const mark = this.storage.getString(HELD + id)
    return mark !== undefined && mark !== COUNTED
  }

  /** Counted because of owner evidence near it. */
  counted(id: string): boolean {
    return this.storage.getString(HELD + id) === COUNTED
  }

  add(id: string): void {
    this.storage.set(HELD + id, HELD_BACK)
  }

  markCounted(id: string): void {
    this.storage.set(HELD + id, COUNTED)
  }

  delete(id: string): void {
    this.storage.remove(HELD + id)
  }
}

const CREDIT = 'k/c/'

/**
 * One word's "You said it" credit from one owner line. `null`: the word had no review cards when the line was credited,
 * so the credit moved nothing and never will. Otherwise the word's cards just before (`b`) and just after (`a`) the
 * credit (`ReviewScheduler.snapshot`), and whether the credit is in the cards now (`in`).
 */
export type SaidCredit = { in: boolean; b: string; a: string } | null

/**
 * "You said it" credits per owner line (`k/c/<utterance id>`: word → `SaidCredit`). A line has a record from the moment
 * it is first credited until it is deleted, so a line is credited once however often its speaker changes.
 */
export class SaidCredits {
  private readonly storage: KeyValueStorage

  constructor(storage: KeyValueStorage) {
    this.storage = storage
  }

  get(id: string): Record<string, SaidCredit> | undefined {
    const raw = this.storage.getString(CREDIT + id)
    return raw === undefined ? undefined : (JSON.parse(raw) as Record<string, SaidCredit>)
  }

  set(id: string, credits: Readonly<Record<string, SaidCredit>>): void {
    this.storage.set(CREDIT + id, JSON.stringify(credits))
  }

  delete(id: string): void {
    this.storage.remove(CREDIT + id)
  }
}
