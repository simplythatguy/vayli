// App-wide services, created once at startup. Screens import from here:
//   core      the learning core on MMKV storage
//   engine    the live engine (real when an API key is set, the demo conversation otherwise)
//   settings  the settings store, with `useSettings()` / `useSetting(key)`
//   speech    plays a word or phrase aloud (stub until the native player lands)
import { MMKV } from 'nitro-mmkv'
import { Linking } from 'nitro-ui-core'
import { createLearningCore, createMmkvStorage, loadDictionary, type LearningCore } from '../core'
import { createLiveEngine, DEFAULT_LIVE_CONFIG, NativeLiveEngine } from '../live'
import type { LiveConfig } from '../live/types'
import { createMmkvSecureStore } from './secureStore'
import { createSettingsStore, useSettingOf, useSettingsOf, type Settings, type SettingsStore } from './settings'
import { createCalmStandIn, type CalmCore } from './calm'
import { createLiveSession, type LiveSession } from './liveSession'
import { defaultSpeakerName } from './speakerNames'
import { createStubSpeech, type Speech } from './speech'
import { SwitchingLiveEngine } from './switchingEngine'

export type { OutputModeSetting, Settings, SettingsStore } from './settings'
export { OUTPUT_MODES } from './settings'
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

/** The engine config for the current settings. */
export function liveConfig(current: Settings = settingsStore.get()): LiveConfig {
  return {
    ...DEFAULT_LIVE_CONFIG,
    apiKey: current.apiKey,
    ownerEar: current.ownerEar,
    outputMode: current.outputMode,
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
  if (!engine.isRunning) return
  const restart = next.ownerEar !== previous.ownerEar || next.saveClips !== previous.saveClips
  // A new output mode applies in place (no dropped speech) when the engine can; otherwise it restarts.
  if (!restart && next.outputMode !== previous.outputMode && engine.setOutputMode(next.outputMode)) return
  if (restart || next.outputMode !== previous.outputMode) {
    void engine.stop().then(() => engine.start(liveConfig(next)))
  }
})

export const speech: Speech = createStubSpeech()

/**
 * Writes the learning core's pending changes now. NitroUI 0.4.0 gives JavaScript no app-lifecycle event,
 * so the app calls this wherever it can tell it may be leaving the foreground or going quiet: before it
 * opens another app (iOS Settings, Bluetooth, the key page), when Live loses focus, when listening pauses
 * or stops, and when first run ends. A native "will resign active" event should call it too (the platform
 * module, run/backlog.md). Writes are otherwise batched to the next timer tick.
 */
export function flushLearning(): void {
  core.flush()
}

/** Opens a URL in another app, writing pending learning data first. */
export function openExternal(url: string, fallback?: () => void): void {
  flushLearning()
  Linking.openURL(url).catch(() => fallback?.())
}

/** Display name of a speaker id; roommates are "Speaker 1", "Speaker 2"… until renamed. */
export function speakerName(speakerId: string): string {
  return settingsStore.get().speakerNames[speakerId] ?? defaultSpeakerName(speakerId)
}

/** The live session behind the Live screen: feed, engine state, ears, level, suggestion. */
/** The calm transcript's spotlight, meanings and stage. A stand-in until the core supplies them (src/app/calm.ts). */
export const calm: CalmCore = createCalmStandIn(core, () => settingsStore.get().hskSeedLevel)

export const live: LiveSession = createLiveSession({
  calm,
  engine,
  core,
  config: () => liveConfig(),
  speakerName,
  ready: () => settingsStore.get().firstRunDone,
  saveClips: () => settingsStore.get().saveClips,
  requestMicrophonePermission,
})
engine.onSwap(() => live.engineChanged())
// Remember once two AirPods have played (Settings then offers the ear choice).
live.snapshot.subscribe(() => {
  const route = live.snapshot.get().route
  if (route === undefined || settingsStore.get().twoAirPodsSeen === true) return
  if (route.budsInEar === 'two' || (route.activeMode === 'splitEars' && route.warning === 'none' && route.output === 'airpods')) {
    settingsStore.set({ twoAirPodsSeen: true })
  }
})
let names = settingsStore.get().speakerNames
settingsStore.subscribe(() => {
  const next = settingsStore.get().speakerNames
  if (next === names) return
  names = next
  live.feed.refreshSpeakers()
})
