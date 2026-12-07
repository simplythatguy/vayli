// App-wide services, created once at startup. Screens import from here:
//   core      the learning core on MMKV storage
//   engine    the live engine (real when an API key is set, the demo conversation otherwise)
//   settings  the settings store, with `useSettings()` / `useSetting(key)`
//   speech    plays a word or phrase aloud (stub until the native player lands)
import { MMKV } from 'nitro-mmkv'
import { createLearningCore, createMmkvStorage, loadDictionary, type LearningCore } from '../core'
import { createLiveEngine, DEFAULT_LIVE_CONFIG, NativeLiveEngine } from '../live'
import type { LiveConfig, OutputMode } from '../live/types'
import { createMmkvSecureStore } from './secureStore'
import { createSettingsStore, useSettingOf, useSettingsOf, type OutputModeSetting, type Settings, type SettingsStore } from './settings'
import { createLiveSession, type LiveSession } from './liveSession'
import { createStubSpeech, type Speech } from './speech'
import { SwitchingLiveEngine } from './switchingEngine'

export type { OutputModeSetting, Settings, SettingsStore } from './settings'
export type { Speech, SpeechPlaying, SpeechTarget } from './speech'

const settingsStore: SettingsStore = createSettingsStore(
  new MMKV({ id: 'ting-settings' }),
  // Interim: a separate unencrypted MMKV store. A Keychain-backed store replaces it (docs/app-shell.md).
  createMmkvSecureStore(new MMKV({ id: 'ting-secure' })),
)

/** The whole settings object; re-renders on any change. */
export function useSettings(): Settings {
  return useSettingsOf(settingsStore)
}

/** One settings field; re-renders only when it changes. Prefer this on hot screens. */
export function useSetting<K extends keyof Settings>(key: K): Settings[K] {
  return useSettingOf(settingsStore, key)
}

/** `settings.get()`, `settings.set(patch)`, `settings.subscribe(fn)`, `settings.useSettings()`, `settings.useSetting(key)`. */
export const settings = Object.assign(settingsStore, { useSettings, useSetting })

export const core: LearningCore = createLearningCore({
  dictionary: loadDictionary(),
  storage: createMmkvStorage(new MMKV({ id: 'ting-learning' })),
  gemini: { apiKey: () => settingsStore.get().apiKey || undefined },
})

export const OUTPUT_MODE: Record<OutputModeSetting, OutputMode> = {
  split: 'splitEars',
  bothEars: 'bothEars',
  earsAndSpeaker: 'earsAndSpeaker',
}

/** The engine config for the current settings. */
export function liveConfig(current: Settings = settingsStore.get()): LiveConfig {
  return {
    ...DEFAULT_LIVE_CONFIG,
    apiKey: current.apiKey,
    ownerEar: current.ownerEar,
    outputMode: OUTPUT_MODE[current.outputMode],
    enableClipSaving: current.saveClips,
  }
}

export const engine = new SwitchingLiveEngine(settingsStore.get().apiKey, createLiveEngine)

let permissionEngine: NativeLiveEngine | undefined

/**
 * Asks for microphone access through the native engine even while the demo conversation runs
 * (first run asks before a key is checked).
 */
export function requestMicrophonePermission(): Promise<boolean> {
  if (engine.kind === 'native') return engine.requestMicrophonePermission()
  permissionEngine ??= new NativeLiveEngine()
  return permissionEngine.requestMicrophonePermission()
}

// Settings that change what the engine does take effect at once: a new key swaps the engine,
// and a new ear, output mode or clip choice restarts a running engine with the new config.
let applied = settingsStore.get()
settingsStore.subscribe(() => {
  const next = settingsStore.get()
  const previous = applied
  applied = next
  if (next.apiKey !== previous.apiKey) {
    void engine.useKey(next.apiKey)
    return
  }
  const restart = next.ownerEar !== previous.ownerEar || next.outputMode !== previous.outputMode || next.saveClips !== previous.saveClips
  if (restart && engine.isRunning) {
    void engine.stop().then(() => engine.start(liveConfig(next)))
  }
})

export const speech: Speech = createStubSpeech()

/** Display name of a speaker id; roommates are "Speaker 1", "Speaker 2"… until renamed. */
export function speakerName(speakerId: string): string {
  const named = settingsStore.get().speakerNames[speakerId]
  if (named !== undefined) return named
  const number = /^S(\d+)$/.exec(speakerId)?.[1]
  return number === undefined ? speakerId : `Speaker ${number}`
}

/** The live session behind the Live screen: feed, engine state, ears, level, suggestion. */
export const live: LiveSession = createLiveSession({
  engine,
  core,
  config: () => liveConfig(),
  speakerName,
  ready: () => settingsStore.get().firstRunDone,
  saveClips: () => settingsStore.get().saveClips,
  requestMicrophonePermission,
})
engine.onSwap(() => live.engineChanged())
let names = settingsStore.get().speakerNames
settingsStore.subscribe(() => {
  const next = settingsStore.get().speakerNames
  if (next === names) return
  names = next
  live.feed.refreshSpeakers()
})
