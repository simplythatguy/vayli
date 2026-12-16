// Ting's settings: one small store with synchronous reads, persisted on every change.
// The API key goes to the SecureStore; everything else is one JSON value in plain storage.
import { useSyncExternalStore } from 'react'
import type { Ear, OutputMode } from '../live/types'
import { defaultReadingAid, type ReadingAid } from '../theme/tokens'
import type { SecureStore } from './secureStore'

/**
 * Where the two translations play: the engine's own `OutputMode` names.
 * - `auto` (default): chosen by the AirPods in the owner's ears. None → `speakerTurns`, one → `earsAndSpeaker`,
 *   two → `splitEars`. iOS cannot say how many buds are in, so the engine guesses and Live offers a correction.
 * - `earsAndSpeaker`: English in the AirPod, Chinese from the phone speaker.
 * - `splitEars`: one AirPod each (English in the owner's ear, Chinese in the other).
 * - `bothEars`: both languages in both ears.
 * - `speakerTurns`: no AirPods: both translations from the phone, each after its speaker finishes.
 */
export type OutputModeSetting = OutputMode

/** Every output mode, `auto` first (Settings › Output lists them in this order). */
export const OUTPUT_MODES: readonly OutputModeSetting[] = ['auto', 'earsAndSpeaker', 'splitEars', 'bothEars', 'speakerTurns']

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
  /**
   * Two AirPods have been used with Ting (the engine reported both in, or one AirPod each played); set in services.ts.
   * Settings does not read it: "Your ear" and "Output" follow `budsSeen.ts` (`twoSeen`) or a hand-picked output.
   */
  readonly twoAirPodsSeen?: boolean
  /**
   * Quick view (calm transcript 14.4): which transcript layers show, on Live and in History's conversations.
   * Defaults: How it sounds off, Word marks on, What was said on. `readingAid` is the Spelling choice (14.4: it says
   * how spellings are written, never whether they show).
   */
  readonly view?: QuickView
}

/** The quick view's three toggles (14.1). */
export interface QuickView {
  readonly sound: boolean
  readonly marks: boolean
  readonly said: boolean
}

export const DEFAULT_QUICK_VIEW: QuickView = { sound: false, marks: true, said: true }

export const DEFAULT_SETTINGS: Settings = {
  apiKey: '',
  ownerEar: 'left',
  // Picked by the AirPods in the ears (owner, 2026-12-07): none → turn by turn from the phone, one → English in
  // the AirPod and Chinese from the phone speaker, two → one AirPod each.
  outputMode: 'auto',
  readingAid: defaultReadingAid,
  speakerNames: {},
  hskSeedLevel: 0,
  saveClips: true,
  firstRunDone: false,
  twoAirPodsSeen: false,
  view: DEFAULT_QUICK_VIEW,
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

// "None" is retired (the app decides when an aid shows; the setting chooses the spelling): a stored 'none' reads as Sound it out.
const READING_AIDS: readonly ReadingAid[] = ['soundItOut', 'pinyin', 'both']

/** A stored output mode; settings saved before the engine names were adopted said `split`. */
function parseOutputMode(value: unknown): OutputModeSetting | undefined {
  if (value === 'split') return 'splitEars'
  return OUTPUT_MODES.includes(value as OutputModeSetting) ? (value as OutputModeSetting) : undefined
}

function parseView(value: unknown): QuickView {
  const v = value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const d = DEFAULT_QUICK_VIEW
  return {
    sound: typeof v.sound === 'boolean' ? v.sound : d.sound,
    marks: typeof v.marks === 'boolean' ? v.marks : d.marks,
    said: typeof v.said === 'boolean' ? v.said : d.said,
  }
}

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
    outputMode: parseOutputMode(value.outputMode) ?? d.outputMode,
    readingAid: READING_AIDS.includes(value.readingAid as ReadingAid) ? (value.readingAid as ReadingAid) : d.readingAid,
    speakerNames: names,
    hskSeedLevel: typeof value.hskSeedLevel === 'number' && value.hskSeedLevel >= 0 && value.hskSeedLevel <= 6 ? Math.floor(value.hskSeedLevel) : d.hskSeedLevel,
    saveClips: typeof value.saveClips === 'boolean' ? value.saveClips : d.saveClips,
    firstRunDone: typeof value.firstRunDone === 'boolean' ? value.firstRunDone : d.firstRunDone,
    twoAirPodsSeen: typeof value.twoAirPodsSeen === 'boolean' ? value.twoAirPodsSeen : d.twoAirPodsSeen,
    view: parseView(value.view),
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
