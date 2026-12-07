// The History store: conversations read from the learning core's log, plus what the owner changed
// about them (titles, deletions), persisted in its own small key-value store.
//
// Deleting: the core's ConversationLog has no remove API yet (docs/screens-data.md, "Core gaps"). A
// deleted conversation's utterance ids, and a "deleted everything before" watermark for "Delete all
// conversations", are recorded here and every History query filters them out. Clip references are
// cleared in the log itself (`log.update(id, { audioPath: '' })`), and the files go through ClipFiles.

import type { Utterance } from '../../core/log'
import { dayKey } from '../../core/time'
import { conversationId, dayOfConversation, groupConversations, type Conversation } from './model'

/** The parts of the core's ConversationLog this store reads and writes. */
export interface LogLike {
  days(): string[]
  byDay(day: string): Utterance[]
  get(id: string): Utterance | undefined
  byWord(word: string): Utterance[]
  update(id: string, patch: { translation?: string; audioPath?: string }): Utterance | undefined
}

/** Plain synchronous string storage (nitro-mmkv, or a Map in tests). */
export interface StringStorage {
  getString(key: string): string | undefined
  set(key: string, value: string): void
}

/** Deletes audio clip files. The native file API is not wired yet; see docs/screens-data.md. */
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
  /** A day's visible utterances, oldest first. */
  visibleOn(day: string): Utterance[]
  /** A day's visible conversations, newest first. */
  conversationsOn(day: string): Conversation[]
  conversation(id: string): ConversationDetail | undefined
  /** The conversation an utterance belongs to (for search results). */
  conversationOf(utterance: Pick<Utterance, 'id' | 'time'>, day: string): Conversation | undefined
  isVisible(u: Pick<Utterance, 'id' | 'time'>): boolean
  /** True when at least one visible conversation exists. Stops at the first one found. */
  hasAny(): boolean
  title(id: string): string | undefined
  titles(): Readonly<Record<string, string>>
  rename(id: string, title: string): void
  remove(id: string): void
  removeAll(): void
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
  hidden: string[]
  clearedBefore: number
}

const KEY = 'history'

function load(storage: StringStorage): Persisted {
  const empty: Persisted = { titles: {}, hidden: [], clearedBefore: 0 }
  const raw = storage.getString(KEY)
  if (raw === undefined) return empty
  try {
    const value = JSON.parse(raw) as Partial<Persisted>
    return {
      titles: value.titles !== null && typeof value.titles === 'object' ? { ...value.titles } : {},
      hidden: Array.isArray(value.hidden) ? value.hidden.filter((id): id is string => typeof id === 'string') : [],
      clearedBefore: typeof value.clearedBefore === 'number' ? value.clearedBefore : 0,
    }
  } catch {
    return empty
  }
}

export function createHistoryStore(options: { log: LogLike; storage: StringStorage; now?: () => number }): HistoryStore {
  const { log, storage } = options
  const now = options.now ?? (() => Date.now())
  const persisted = load(storage)
  const hidden = new Set(persisted.hidden)
  const listeners = new Set<() => void>()
  /** Past days never change except by deletion, which clears this cache. Today is always re-read. */
  const dayCache = new Map<string, Conversation[]>()
  let version = 0

  const save = () => {
    storage.set(KEY, JSON.stringify({ titles: persisted.titles, hidden: [...hidden], clearedBefore: persisted.clearedBefore }))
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

  const isVisible = (u: Pick<Utterance, 'id' | 'time'>) => u.time >= persisted.clearedBefore && !hidden.has(u.id)

  const conversationsOn = (day: string): Conversation[] => {
    const cached = dayCache.get(day)
    if (cached !== undefined) return cached
    const visible = log.byDay(day).filter(isVisible)
    const result = groupConversations(day, visible)
    if (day !== dayKey(now())) dayCache.set(day, result)
    return result
  }

  const find = (id: string): Conversation | undefined => conversationsOn(dayOfConversation(id)).find((c) => c.id === id)

  const store: HistoryStore = {
    days: () => log.days(),
    visibleOn: (day) => log.byDay(day).filter(isVisible),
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
    isVisible,
    hasAny: () => {
      for (const day of log.days()) if (conversationsOn(day).length > 0) return true
      return false
    },
    title: (id) => persisted.titles[id],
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
      if (conversation === undefined) return
      for (const uid of conversation.utteranceIds) hidden.add(uid)
      delete persisted.titles[id]
      save()
      changed()
    },
    removeAll: () => {
      persisted.clearedBefore = now() + 1
      persisted.titles = {}
      hidden.clear()
      save()
      changed()
    },
    stats: () => {
      let conversations = 0
      let utterances = 0
      let transcriptBytes = 0
      const clipPaths: string[] = []
      const clipUtteranceIds: string[] = []
      for (const day of log.days()) {
        const visible = log.byDay(day).filter(isVisible)
        if (visible.length === 0) continue
        conversations += conversationsOn(day).length
        for (const u of visible) {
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
