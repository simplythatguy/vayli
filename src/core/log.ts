import type { KeyValueStorage } from './storage'
import { dayKey } from './time'

export type Language = 'zh' | 'en'

export interface UtteranceWord {
  readonly word: string
  /** UTF-16 offsets into `text`. */
  readonly start: number
  readonly end: number
}

export interface Utterance {
  readonly id: string
  /** Epoch milliseconds when the utterance started. */
  readonly time: number
  /** Stable speaker id from the live module, e.g. "S1". Display names live elsewhere. */
  readonly speaker: string
  readonly language: Language
  readonly text: string
  /** Translation into the other language; "" until it arrives. */
  readonly translation: string
  /** Learnable Chinese words with offsets; [] for English. */
  readonly words: readonly UtteranceWord[]
  /** Path of the saved audio clip, if any. */
  readonly audioPath?: string
}

const U = 'l/u/'
const DAY = 'l/d/'
const SPEAKER = 'l/s/'
const WORD = 'l/w/'

/**
 * Durable log of final utterances with indexes by day, speaker and word.
 * Index values are newline-separated utterance ids in time order.
 */
export class ConversationLog {
  private readonly storage: KeyValueStorage
  private readonly cache = new Map<string, Utterance>()

  constructor(storage: KeyValueStorage) {
    this.storage = storage
  }

  has(id: string): boolean {
    return this.get(id) !== undefined
  }

  get(id: string): Utterance | undefined {
    const cached = this.cache.get(id)
    if (cached !== undefined) return cached
    const raw = this.storage.getString(U + id)
    if (raw === undefined) return undefined
    const utterance = JSON.parse(raw) as Utterance
    this.remember(utterance)
    return utterance
  }

  /** Adds an utterance. Returns false (and changes nothing) if the id is already logged. */
  add(utterance: Utterance): boolean {
    if (this.has(utterance.id)) return false
    this.write(utterance)
    this.append(DAY + dayKey(utterance.time), utterance.id)
    this.append(SPEAKER + utterance.speaker, utterance.id)
    for (const word of new Set(utterance.words.map((item) => item.word))) this.append(WORD + word, utterance.id)
    return true
  }

  /** Sets fields that arrive after the text: the translation and the audio clip. */
  update(id: string, patch: { translation?: string; audioPath?: string }): Utterance | undefined {
    const current = this.get(id)
    if (current === undefined) return undefined
    const next: Utterance = { ...current, ...patch }
    this.write(next)
    return next
  }

  /** Utterances on a local calendar day ("YYYY-MM-DD" or a timestamp), oldest first. */
  byDay(day: string | number): Utterance[] {
    return this.resolve(DAY + (typeof day === 'number' ? dayKey(day) : day))
  }

  bySpeaker(speaker: string): Utterance[] {
    return this.resolve(SPEAKER + speaker)
  }

  /** Every utterance in which the word was heard ("every sentence where I heard 饺子"). */
  byWord(word: string): Utterance[] {
    return this.resolve(WORD + word)
  }

  /** Days that have utterances, newest first. */
  days(): string[] {
    return this.storage
      .keys(DAY)
      .map((key) => key.slice(DAY.length))
      .sort()
      .reverse()
  }

  private ids(key: string): string[] {
    const raw = this.storage.getString(key)
    return raw === undefined || raw.length === 0 ? [] : raw.split('\n')
  }

  private resolve(key: string): Utterance[] {
    const out: Utterance[] = []
    for (const id of this.ids(key)) {
      const utterance = this.get(id)
      if (utterance !== undefined) out.push(utterance)
    }
    return out
  }

  private append(key: string, id: string): void {
    const raw = this.storage.getString(key)
    this.storage.set(key, raw === undefined || raw.length === 0 ? id : raw + '\n' + id)
  }

  private write(utterance: Utterance): void {
    this.storage.set(U + utterance.id, JSON.stringify(utterance))
    this.remember(utterance)
  }

  private remember(utterance: Utterance): void {
    if (this.cache.size >= 512) this.cache.clear()
    this.cache.set(utterance.id, utterance)
  }
}
