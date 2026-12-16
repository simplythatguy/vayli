// The History store: conversations read from the learning core's log, plus the owner's titles for them,
// persisted in its own small key-value store.
//
// Deleting erases: `remove` and `removeAll` delete the lines from the core's log for good (`log.remove`,
// `log.clear`), which also drops everything that came only from them (docs/learning-core.md, "Delete
// conversation lines"). Both return the deleted lines' clip paths; the caller hands them to ClipFiles,
// which deletes the audio files.

import type { RemovedLines, Utterance } from '../../core/log'
import { dayKey } from '../../core/time'
import { conversationId, dayOfConversation, groupConversations, type Conversation } from './model'

/** The parts of the core's ConversationLog this store reads and writes. */
export interface LogLike {
  days(): string[]
  byDay(day: string): Utterance[]
  get(id: string): Utterance | undefined
  byWord(word: string): Utterance[]
  update(id: string, patch: { translation?: string; audioPath?: string }): Utterance | undefined
  remove(ids: Iterable<string>): RemovedLines
  clear(options?: { before?: number }): RemovedLines
}

/** Plain synchronous string storage (nitro-mmkv, or a Map in tests). */
export interface StringStorage {
  getString(key: string): string | undefined
  set(key: string, value: string): void
}

/** Sizes and deletes audio clip files. The app installs the native one at startup (`createPlatformClipFiles`, src/platform/install.ts); `noClipFiles` stands in until then and in tests. */
export interface ClipFiles {
  /** Bytes used by these files, or null when the platform cannot tell. */
  sizeOf(paths: readonly string[]): Promise<number | null>
  remove(paths: readonly string[]): Promise<void>
}

export const noClipFiles: ClipFiles = {
  sizeOf: () => Promise.resolve(null),
  remove: () => Promise.resolve(),
}

export interface HistoryStats {
  readonly conversations: number
  readonly utterances: number
  /** Utterances that still have an audio clip. */
  readonly clipPaths: readonly string[]
  readonly clipUtteranceIds: readonly string[]
  /** Size of the stored transcripts (UTF-16 JSON length, a close estimate of MMKV's bytes). */
  readonly transcriptBytes: number
}

export interface ConversationDetail {
  readonly conversation: Conversation
  readonly utterances: readonly Utterance[]
}

export interface HistoryStore {
  /** Days that have visible conversations are found lazily; this is every logged day, newest first. */
  days(): string[]
  /** A day's conversations, newest first. */
  conversationsOn(day: string): Conversation[]
  conversation(id: string): ConversationDetail | undefined
  /** The conversation an utterance belongs to (for search results). */
  conversationOf(utterance: Pick<Utterance, 'id' | 'time'>, day: string): Conversation | undefined
  /** True when at least one conversation exists. */
  hasAny(): boolean
  title(id: string): string | undefined
  titles(): Readonly<Record<string, string>>
  rename(id: string, title: string): void
  /** Erases a conversation's lines from the log. Returns their clip paths for ClipFiles to delete. */
  remove(id: string): readonly string[]
  /** Erases every logged line. Returns their clip paths for ClipFiles to delete. */
  removeAll(): readonly string[]
  /** Voices the owner forgot, with when (Settings › Speakers). */
  forgotten(): Readonly<Record<string, number>>
  /** Forgets these voices as of `at`: they leave the Speakers list until heard again. */
  forget(speakerIds: readonly string[], at: number): void
  /** Scans every day. For Settings › Data and privacy, not for scrolling. */
  stats(): HistoryStats
  deleteClips(utteranceIds: readonly string[]): void
  /** Bumps whenever anything visible changes. */
  readonly version: number
  subscribe(listener: () => void): () => void
  /** Call when new utterances may have been logged (the live screen finalised a line). */
  refresh(): void
}

interface Persisted {
  titles: Record<string, string>
  /** Speaker id → when the owner forgot that voice (Settings › Speakers). */
  forgotten: Record<string, number>
}

const KEY = 'history'

function load(storage: StringStorage): Persisted {
  const empty: Persisted = { titles: {}, forgotten: {} }
  const raw = storage.getString(KEY)
  if (raw === undefined) return empty
  try {
    const value = JSON.parse(raw) as Partial<Persisted>
    return {
      titles: value.titles !== null && typeof value.titles === 'object' ? { ...value.titles } : {},
      forgotten: value.forgotten !== null && typeof value.forgotten === 'object' ? { ...value.forgotten } : {},
    }
  } catch {
    return empty
  }
}

export function createHistoryStore(options: { log: LogLike; storage: StringStorage; now?: () => number }): HistoryStore {
  const { log, storage } = options
  const now = options.now ?? (() => Date.now())
  const persisted = load(storage)
  const listeners = new Set<() => void>()
  /** Past days never change except by deletion, which clears this cache. Today is always re-read. */
  const dayCache = new Map<string, Conversation[]>()
  let version = 0

  const save = () => {
    storage.set(KEY, JSON.stringify({ titles: persisted.titles, forgotten: persisted.forgotten }))
  }
  /** Something visible changed that conversations do not depend on (a title). */
  const notify = () => {
    version++
    for (const listener of [...listeners]) listener()
  }
  /** Conversations themselves changed (lines deleted or logged): re-read them. */
  const changed = () => {
    dayCache.clear()
    notify()
  }

  const conversationsOn = (day: string): Conversation[] => {
    const cached = dayCache.get(day)
    if (cached !== undefined) return cached
    const result = groupConversations(day, log.byDay(day))
    if (day !== dayKey(now())) dayCache.set(day, result)
    return result
  }

  const find = (id: string): Conversation | undefined => conversationsOn(dayOfConversation(id)).find((c) => c.id === id)

  const store: HistoryStore = {
    days: () => log.days(),
    conversationsOn,
    conversation: (id) => {
      const conversation = find(id)
      if (conversation === undefined) return undefined
      const utterances: Utterance[] = []
      for (const uid of conversation.utteranceIds) {
        const u = log.get(uid)
        if (u !== undefined) utterances.push(u)
      }
      return { conversation, utterances }
    },
    conversationOf: (utterance, day) =>
      conversationsOn(day).find((c) => utterance.time >= c.start && utterance.time <= c.end && c.utteranceIds.includes(utterance.id)),
    hasAny: () => log.days().length > 0,
    title: (id) => persisted.titles[id],
    forgotten: () => persisted.forgotten,
    forget: (ids, at) => {
      persisted.forgotten = { ...persisted.forgotten }
      for (const id of ids) persisted.forgotten[id] = at
      save()
      notify()
    },
    titles: () => persisted.titles,
    rename: (id, title) => {
      const trimmed = title.trim()
      if ((persisted.titles[id] ?? '') === trimmed) return
      if (trimmed.length === 0) delete persisted.titles[id]
      else persisted.titles[id] = trimmed
      save()
      notify()
    },
    remove: (id) => {
      const conversation = find(id)
      if (conversation === undefined) return []
      const removed = log.remove(conversation.utteranceIds)
      delete persisted.titles[id]
      save()
      changed()
      return removed.clipPaths
    },
    removeAll: () => {
      const removed = log.clear()
      persisted.titles = {}
      save()
      changed()
      return removed.clipPaths
    },
    stats: () => {
      let conversations = 0
      let utterances = 0
      let transcriptBytes = 0
      const clipPaths: string[] = []
      const clipUtteranceIds: string[] = []
      for (const day of log.days()) {
        conversations += conversationsOn(day).length
        for (const u of log.byDay(day)) {
          utterances++
          transcriptBytes += 2 * (u.text.length + u.translation.length) + 64
          if (u.audioPath !== undefined && u.audioPath.length > 0) {
            clipPaths.push(u.audioPath)
            clipUtteranceIds.push(u.id)
          }
        }
      }
      return { conversations, utterances, clipPaths, clipUtteranceIds, transcriptBytes }
    },
    deleteClips: (ids) => {
      for (const id of ids) log.update(id, { audioPath: '' })
      changed()
    },
    get version() {
      return version
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    refresh: changed,
  }
  return store
}

export { conversationId }
