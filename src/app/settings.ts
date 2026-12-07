// Ting's settings: one small store with synchronous reads, persisted on every change.
// The API key goes to the SecureStore; everything else is one JSON value in plain storage.
import { useSyncExternalStore } from 'react'
import type { Ear } from '../live/types'
import { defaultReadingAid, type ReadingAid } from '../theme/tokens'
import type { SecureStore } from './secureStore'

/** Where the two translations play. Maps to the engine's `OutputMode` (`split` is `splitEars`). */
export type OutputModeSetting = 'split' | 'bothEars' | 'earsAndSpeaker'

export interface Settings {
  /** Gemini API key; '' when none is set (the demo conversation runs). */
  readonly apiKey: string
  /** The ear that hears English. */
  readonly ownerEar: Ear
  readonly outputMode: OutputModeSetting
  readonly readingAid: ReadingAid
  /** Display names by the engine's stable speaker id ("S1" → "Lin"). */
  readonly speakerNames: Readonly<Record<string, string>>
  /** HSK levels 1…n seeded as known; 0 seeds nothing (the owner is a beginner). */
  readonly hskSeedLevel: number
  /** Keep each utterance's microphone audio so saved lines can be replayed. */
  readonly saveClips: boolean
  readonly firstRunDone: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  apiKey: '',
  ownerEar: 'left',
  // English in the owner's AirPod, Chinese from the phone speaker: the owner's main mode (2026-12-07; they have one AirPod).
  outputMode: 'earsAndSpeaker',
  readingAid: defaultReadingAid,
  speakerNames: {},
  hskSeedLevel: 0,
  saveClips: true,
  firstRunDone: false,
}

/** Plain synchronous string storage (nitro-mmkv or a Map in tests). */
export interface StringStorage {
  getString(key: string): string | undefined
  set(key: string, value: string): void
}

export interface SettingsStore {
  get(): Settings
  set(patch: Partial<Settings>): void
  /** Called after every change; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void
}

const SETTINGS_KEY = 'settings'
const API_KEY = 'geminiApiKey'

const READING_AIDS: readonly ReadingAid[] = ['soundItOut', 'pinyin', 'both', 'none']
const OUTPUT_MODES: readonly OutputModeSetting[] = ['split', 'bothEars', 'earsAndSpeaker']

/** Parses stored JSON field by field, so a missing or damaged field falls back to its default alone. */
function parse(raw: string | undefined): Omit<Settings, 'apiKey'> {
  let value: Record<string, unknown> = {}
  try {
    const parsed: unknown = raw === undefined ? {} : JSON.parse(raw)
    if (parsed !== null && typeof parsed === 'object') value = parsed as Record<string, unknown>
  } catch {
    value = {}
  }
  const d = DEFAULT_SETTINGS
  const names: Record<string, string> = {}
  if (value.speakerNames !== null && typeof value.speakerNames === 'object') {
    for (const [id, name] of Object.entries(value.speakerNames as Record<string, unknown>)) {
      if (typeof name === 'string' && name.trim() !== '') names[id] = name
    }
  }
  return {
    ownerEar: value.ownerEar === 'right' ? 'right' : value.ownerEar === 'left' ? 'left' : d.ownerEar,
    outputMode: OUTPUT_MODES.includes(value.outputMode as OutputModeSetting) ? (value.outputMode as OutputModeSetting) : d.outputMode,
    readingAid: READING_AIDS.includes(value.readingAid as ReadingAid) ? (value.readingAid as ReadingAid) : d.readingAid,
    speakerNames: names,
    hskSeedLevel: typeof value.hskSeedLevel === 'number' && value.hskSeedLevel >= 0 && value.hskSeedLevel <= 6 ? Math.floor(value.hskSeedLevel) : d.hskSeedLevel,
    saveClips: typeof value.saveClips === 'boolean' ? value.saveClips : d.saveClips,
    firstRunDone: typeof value.firstRunDone === 'boolean' ? value.firstRunDone : d.firstRunDone,
  }
}

export function createSettingsStore(storage: StringStorage, secure: SecureStore): SettingsStore {
  let current: Settings = Object.freeze({ ...parse(storage.getString(SETTINGS_KEY)), apiKey: secure.get(API_KEY) ?? '' })
  const listeners = new Set<() => void>()

  return {
    get: () => current,
    set: (patch) => {
      const next: Settings = Object.freeze({ ...current, ...patch })
      const changed = (Object.keys(patch) as (keyof Settings)[]).some((key) => next[key] !== current[key])
      if (!changed) return
      const keyChanged = next.apiKey !== current.apiKey
      current = next
      if (keyChanged) {
        const key = next.apiKey.trim()
        if (key === '') secure.remove(API_KEY)
        else secure.set(API_KEY, key)
      }
      const { apiKey: _secret, ...plain } = next
      storage.set(SETTINGS_KEY, JSON.stringify(plain))
      for (const listener of [...listeners]) listener()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** The whole settings object; re-renders on any change. Prefer `useSetting` in hot screens. */
export function useSettingsOf(store: SettingsStore): Settings {
  return useSyncExternalStore(store.subscribe, store.get)
}

/** One field; re-renders only when that field changes. */
export function useSettingOf<K extends keyof Settings>(store: SettingsStore, key: K): Settings[K] {
  return useSyncExternalStore(store.subscribe, () => store.get()[key])
}
