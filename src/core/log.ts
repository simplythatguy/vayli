import type { Spotlight } from './calm'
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
  /**
   * A roommate turn's spotlight word, chosen once and never changed; null when
   * the turn has none. Absent on the owner's lines and lines logged before
   * the calm transcript.
   */
  readonly spotlight?: LoggedSpotlight | null
  /** The turn's chunks with the English under each (see `chunks.ts`). Absent on lines logged before chunks. */
  readonly chunks?: readonly LoggedChunk[]
  /** Gemini's meaning of each word in this sentence, keyed by the word's start offset (as a string). */
  readonly meanings?: Readonly<Record<string, string>>
  /**
   * Short reactions from the other side while this line's speaker kept the turn, said as lines of their own ("对对对"
   * between two of her lines): each is recorded here, after the chunk it followed, and is not a line of the log.
   */
  readonly acks?: readonly LoggedAck[]
}

/** A reaction recorded on the line it followed (calm-transcript 11.11). */
export interface LoggedAck {
  /** The reaction's utterance id. */
  readonly id: string
  readonly text: string
  readonly language: Language
  /**
   * Who said it, as the live feed logs a line's speaker (`loggedSpeaker`: `OWNER_SPEAKER` for the owner's voice once
   * speaker recognition is sure of it, or for the owner's side). Absent on reactions recorded before 2026-12-16.
   */
  readonly speaker?: string
  /** The chunk of this line it followed. */
  readonly chunk: number
}

/** A spotlight as stored with its line, with the gloss meaning once it has been shown. */
export interface LoggedSpotlight extends Spotlight {
  /** The meaning the gloss showed; fixed the first time the gloss is read with a translation. */
  readonly meaning?: string
}

export interface LoggedChunk {
  /** UTF-16 offsets into the line's Chinese (`text`, or `translation` for the owner's lines). */
  readonly start: number
  readonly end: number
  readonly english: string
  /** Shares the English of the chunk before it. */
  readonly joined: boolean
  /** Set when the chunk was said in English inside a Chinese line (11.7): then `english` is what was said and `chinese` is ZH's translation. */
  readonly said?: 'en'
  readonly chinese?: string
}

/**
 * Fields that may change after a line is logged. `speaker`: who said it, when speaker recognition decides later or the
 * owner says "This is me" (the speaker index follows). `acks`: a reaction decided after the line was logged.
 */
export type UtterancePatch = Partial<Pick<Utterance, 'translation' | 'audioPath' | 'spotlight' | 'chunks' | 'meanings' | 'speaker' | 'acks'>>

/** What `remove` and `clear` deleted. */
export interface RemovedLines {
  /** Ids of the deleted utterances, oldest first. */
  readonly ids: readonly string[]
  /** Audio clips of the deleted utterances. The log no longer links them; the native side must delete the files. */
  readonly clipPaths: readonly string[]
}

/** Called with the deleted utterances after they are gone from the log, so derived data can follow. */
export type RemovedListener = (removed: readonly Utterance[]) => void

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
  private readonly onRemoved: RemovedListener | undefined

  constructor(storage: KeyValueStorage, onRemoved?: RemovedListener) {
    this.storage = storage
    this.onRemoved = onRemoved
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

  /**
   * Sets fields that arrive after the text: the translation, the audio clip, the chunks' English, Gemini's meanings,
   * and a corrected speaker (moved to that speaker's index, in time order).
   */
  update(id: string, patch: UtterancePatch): Utterance | undefined {
    const current = this.get(id)
    if (current === undefined) return undefined
    const next: Utterance = { ...current, ...patch }
    this.write(next)
    if (next.speaker !== current.speaker) {
      const left = this.ids(SPEAKER + current.speaker).filter((other) => other !== id)
      if (left.length === 0) this.storage.remove(SPEAKER + current.speaker)
      else this.storage.set(SPEAKER + current.speaker, left.join('\n'))
      this.insertInTime(SPEAKER + next.speaker, next)
    }
    return next
  }

  /**
   * Deletes utterances from storage with their day, speaker and word index
   * entries. Unknown ids are ignored. Inside a learning core this also takes
   * back the heard counts and phrase counts the lines gave, and compacts storage.
   */
  remove(ids: Iterable<string>): RemovedLines {
    const removed: Utterance[] = []
    for (const id of new Set(ids)) {
      const utterance = this.get(id)
      if (utterance !== undefined) removed.push(utterance)
    }
    removed.sort((a, b) => a.time - b.time)
    if (removed.length === 0) return { ids: [], clipPaths: [] }
    const gone = new Set(removed.map((utterance) => utterance.id))
    const indexKeys = new Set<string>()
    for (const utterance of removed) {
      indexKeys.add(DAY + dayKey(utterance.time))
      indexKeys.add(SPEAKER + utterance.speaker)
      for (const item of utterance.words) indexKeys.add(WORD + item.word)
      this.storage.remove(U + utterance.id)
      this.cache.delete(utterance.id)
    }
    for (const key of indexKeys) {
      const left = this.ids(key).filter((id) => !gone.has(id))
      if (left.length === 0) this.storage.remove(key)
      else this.storage.set(key, left.join('\n'))
    }
    this.onRemoved?.(removed)
    return {
      ids: removed.map((utterance) => utterance.id),
      clipPaths: removed.flatMap((utterance) => (utterance.audioPath === undefined || utterance.audioPath.length === 0 ? [] : [utterance.audioPath])),
    }
  }

  /** Deletes every utterance, or those that started before `before` (epoch ms). See `remove`. */
  clear(options: { before?: number } = {}): RemovedLines {
    const before = options.before
    const ids = this.storage
      .keys(U)
      .map((key) => key.slice(U.length))
      .filter((id) => before === undefined || (this.get(id)?.time ?? Infinity) < before)
    const result = this.remove(ids)
    if (before === undefined) {
      // Nothing is left to index: drop any index entry a crash left behind.
      for (const prefix of [DAY, SPEAKER, WORD]) for (const key of this.storage.keys(prefix)) this.storage.remove(key)
      this.cache.clear()
    }
    return result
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

  /** The latest utterance with the word, other than `exceptId`. Reads one index entry from its end; no parsing of the others. */
  lastByWord(word: string, exceptId?: string): Utterance | undefined {
    const raw = this.storage.getString(WORD + word)
    if (raw === undefined || raw.length === 0) return undefined
    let end = raw.length
    while (end > 0) {
      const start = raw.lastIndexOf('\n', end - 1) + 1
      const id = raw.slice(start, end)
      if (id !== exceptId) {
        const utterance = this.get(id)
        if (utterance !== undefined) return utterance
      }
      end = start - 1
    }
    return undefined
  }

  /** Every word that has at least one logged utterance. Scans storage keys. */
  words(): string[] {
    return this.storage.keys(WORD).map((key) => key.slice(WORD.length))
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

  /** Inserts an id into an index in time order (a corrected line is usually among the newest: searched from the end). */
  private insertInTime(key: string, utterance: Utterance): void {
    const ids = this.ids(key).filter((other) => other !== utterance.id)
    let at = ids.length
    while (at > 0 && (this.get(ids[at - 1]!)?.time ?? 0) > utterance.time) at -= 1
    ids.splice(at, 0, utterance.id)
    this.storage.set(key, ids.join('\n'))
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
