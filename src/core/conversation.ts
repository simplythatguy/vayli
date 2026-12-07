/**
 * The calm transcript's memory: the current conversation (which words have
 * appeared, how many roommate turns since the last spotlight), each word's
 * spotlight history, and the reading stage. Everything here is derived from
 * the conversation log or deleted with it.
 */
import { nextReadingStage, sameConversation, type ReadingStage } from './calm'
import type { ConversationLog, Utterance } from './log'
import type { KeyValueStorage } from './storage'
import { dayKey } from './time'

const SPOTLIT = 'c/s/'
const STAGE = 'c/stage'

/** Per word: the utterances it was the spotlight of, with their times. Deleted lines take their entries with them. */
export class SpotlightHistory {
  private readonly storage: KeyValueStorage
  private readonly cache = new Map<string, { id: string; time: number }[]>()

  constructor(storage: KeyValueStorage) {
    this.storage = storage
  }

  get(word: string): { readonly times: number; readonly lastAt: number | null } {
    const entries = this.entries(word)
    return { times: entries.length, lastAt: entries.length === 0 ? null : entries[entries.length - 1]!.time }
  }

  add(word: string, id: string, time: number): void {
    const entries = this.entries(word)
    if (entries.some((entry) => entry.id === id)) return
    const next = [...entries, { id, time }].sort((a, b) => a.time - b.time)
    this.write(word, next)
  }

  /** Removes the entries of deleted utterances. */
  forget(removed: readonly Utterance[]): void {
    const gone = new Set(removed.map((utterance) => utterance.id))
    const words = new Set<string>()
    for (const utterance of removed) if (utterance.spotlight) words.add(utterance.spotlight.word)
    for (const word of words) this.write(word, this.entries(word).filter((entry) => !gone.has(entry.id)))
  }

  private entries(word: string): { id: string; time: number }[] {
    const cached = this.cache.get(word)
    if (cached !== undefined) return cached
    const raw = this.storage.getString(SPOTLIT + word)
    const entries =
      raw === undefined || raw.length === 0
        ? []
        : raw.split('\n').map((line) => {
            const space = line.lastIndexOf(' ')
            return { id: line.slice(0, space), time: Number(line.slice(space + 1)) }
          })
    if (this.cache.size > 2048) this.cache.clear()
    this.cache.set(word, entries)
    return entries
  }

  private write(word: string, entries: { id: string; time: number }[]): void {
    this.cache.set(word, entries)
    if (entries.length === 0) this.storage.remove(SPOTLIT + word)
    else this.storage.set(SPOTLIT + word, entries.map((entry) => `${entry.id} ${entry.time}`).join('\n'))
  }
}

/**
 * The conversation happening now, rebuilt from today's log on first use. A
 * conversation ends after `CONVERSATION_GAP_MS` of silence or at midnight
 * (`sameConversation`), the same rule History groups by.
 */
export class CurrentConversation {
  private readonly log: ConversationLog
  /** Chinese words a logged line showed (its learnable words; the owner's lines show their translation). */
  private readonly wordsOf: (utterance: Utterance) => readonly string[]
  private loaded = false
  private startedAt: number | null = null
  private lastAt = -Infinity
  /** Word → id of the first line in this conversation that showed it. */
  private readonly firstLine = new Map<string, string>()
  private sinceSpotlight: number | null = null

  constructor(log: ConversationLog, wordsOf: (utterance: Utterance) => readonly string[]) {
    this.log = log
    this.wordsOf = wordsOf
  }

  /** True when `word` has not appeared in this conversation before line `lineId` (or `lineId` is the line it first appeared in). */
  isFirstAppearance(word: string, lineId: string | undefined, time: number): boolean {
    this.load(time)
    if (!this.current(time)) return true
    const first = this.firstLine.get(word)
    return first === undefined || first === lineId
  }

  /** Roommate turns finished since this conversation's last spotlight; null when it has had none (or a new one is starting). */
  turnsSinceSpotlight(time: number): number | null {
    this.load(time)
    return this.current(time) ? this.sinceSpotlight : null
  }

  /** Start time of the conversation going on at `time`, or null when none is. */
  startOf(time: number): number | null {
    this.load(time)
    return this.current(time) ? this.startedAt : null
  }

  /** Records a logged line: the words it showed, and for a roommate turn whether it had a spotlight. */
  addLine(id: string, time: number, words: readonly string[], roommateTurn: { readonly spotlit: boolean } | null): void {
    this.load(time)
    if (!this.current(time)) this.reset(time)
    this.lastAt = Math.max(this.lastAt, time)
    for (const word of words) if (!this.firstLine.has(word)) this.firstLine.set(word, id)
    if (roommateTurn !== null) {
      if (roommateTurn.spotlit) this.sinceSpotlight = 0
      else if (this.sinceSpotlight !== null) this.sinceSpotlight++
    }
  }

  /** Forget everything (after lines are deleted); rebuilt from the log on next use. */
  invalidate(): void {
    this.loaded = false
  }

  private current(time: number): boolean {
    return this.startedAt !== null && sameConversation(this.lastAt, time)
  }

  private reset(time: number): void {
    this.startedAt = time
    this.lastAt = time
    this.firstLine.clear()
    this.sinceSpotlight = null
  }

  private load(time: number): void {
    if (this.loaded) return
    this.loaded = true
    this.startedAt = null
    this.lastAt = -Infinity
    this.firstLine.clear()
    this.sinceSpotlight = null
    const today = this.log.byDay(dayKey(time))
    let from = today.length
    let last = time
    while (from > 0 && sameConversation(today[from - 1]!.time, last)) {
      from--
      last = today[from]!.time
    }
    for (const utterance of today.slice(from)) {
      const roommate = utterance.language === 'zh' && utterance.spotlight !== undefined
      this.addLine(utterance.id, utterance.time, this.wordsOf(utterance), roommate ? { spotlit: utterance.spotlight !== null } : null)
    }
  }
}

/** The reading stage, stored so it survives restarts, and frozen for the length of a conversation. */
export class StageStore {
  private readonly storage: KeyValueStorage
  constructor(storage: KeyValueStorage) {
    this.storage = storage
  }

  /** The stage for the conversation starting at `conversation` (null: none going on), given the current share. */
  decide(share: number, words: number, conversation: number | null): ReadingStage {
    const raw = this.storage.getString(STAGE)
    const stored = raw === undefined ? { stage: 'beginner' as ReadingStage, conversation: null as number | null } : (JSON.parse(raw) as { stage: ReadingStage; conversation: number | null })
    if (conversation !== null && stored.conversation === conversation) return stored.stage
    const stage = nextReadingStage(stored.stage, share, words)
    if (stage !== stored.stage || stored.conversation !== conversation) this.storage.set(STAGE, JSON.stringify({ stage, conversation }))
    return stage
  }
}
