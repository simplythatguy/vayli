// App-wide services, created once at startup. Screens import from here:
//   core      the learning core on MMKV storage
//   engine    the live engine (real when an API key is set, the demo conversation otherwise)
//   settings  the settings store, with `useSettings()` / `useSetting(key)`
//   speech    plays a word or phrase aloud on the platform sound player
import { MMKV } from 'nitro-mmkv'
import { Linking } from 'nitro-ui-core'
import { createLearningCore, createMmkvStorage, loadDictionary, type LearningCore } from '../core'
import { createLiveEngine, DEFAULT_LIVE_CONFIG, NativeLiveEngine } from '../live'
import type { LiveConfig } from '../live/types'
import { audioChoiceOf, createSettingsStore, useSettingOf, useSettingsOf, type Settings, type SettingsStore } from './settings'
import { engineAudio, modeOfPlaces } from './audioRoute'
import { createLiveSession, type LiveSession } from './liveSession'
import { defaultSpeakerName } from './speakerNames'
import type { Speech } from './speech'
import { createSpeech } from '../core/speech'
import {
  createPlatformAppEvents,
  createPlatformAudioCache,
  createPlatformSecureStore,
  createPlatformSpeech,
  createPlatformSpeechPlayer,
} from '../platform'
import { SwitchingLiveEngine } from './switchingEngine'
import { createBudsMemory } from './buds'
import { SpeakerId } from '../speakers'
import { createVoices, type VoiceBook, type Voices } from './voices'
import { RECORD_REPLAY } from './devLaunch'

export type { OutputModeSetting, Settings, SettingsStore } from './settings'
export { OUTPUT_MODES } from './settings'
export type { Speech, SpeechPlaying, SpeechTarget } from './speech'

const settingsStore: SettingsStore = createSettingsStore(
  new MMKV({ id: 'ting-settings' }),
  // The Keychain (Android: Keystore). The first launch moves a key from the old MMKV store and wipes it; an
  // unsigned simulator build has no Keychain, so there it keeps using that store (docs/platform.md).
  createPlatformSecureStore({ legacy: new MMKV({ id: 'ting-secure' }) }),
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
  // The spotlight's frequency rule reaches the owner's HSK level + 2.
  hskLevel: () => settingsStore.get().hskSeedLevel,
  // The participation rule needs the owner's Chinese logged as theirs: only once speaker recognition knows the owner.
  ownerKnown: () => voices.active && !voices.ownerUnknown(),
})

/** The engine config for the current settings. */
export function liveConfig(current: Settings = settingsStore.get()): LiveConfig {
  // Where each language plays and the microphone (engine contract 2026-12-16), with `outputMode` derived for an engine
  // that does not read places yet (spread from a value, so it type-checks before and after the spec has them).
  const { exact: _exact, ...audio } = engineAudio(audioChoiceOf(current), current.ownerEar)
  return {
    ...DEFAULT_LIVE_CONFIG,
    apiKey: current.apiKey,
    ownerEar: current.ownerEar,
    enableClipSaving: current.saveClips,
    ...audio,
  }
}

export const engine = new SwitchingLiveEngine(settingsStore.get().apiKey, createLiveEngine)

// Release recordings (`RECORD_REPLAY`): a real-key run through the replay input. First run is skipped on this install.
if (RECORD_REPLAY !== undefined) {
  const server = RECORD_REPLAY
  void (async () => {
    const config = (await (await fetch(`${server}/config`)).json()) as { apiKey: string; clip: string }
    if (!settingsStore.get().firstRunDone) settingsStore.set({ firstRunDone: true })
    await engine.useReplay({ path: config.clip, apiKey: config.apiKey })
  })()
}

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
  const audioChanged =
    next.englishPlace !== previous.englishPlace || next.chinesePlace !== previous.chinesePlace || next.inputSource !== previous.inputSource
  if (!restart && !audioChanged) return
  // A new Audio choice applies in place, with no dropped speech: through `setPlaces` when the engine has it, else (an
  // older engine) through `setOutputMode` when both choices are output modes. Otherwise the engine restarts with it.
  if (!restart && engine.setPlaces(next.englishPlace, next.chinesePlace, next.inputSource)) return
  const before = modeOfPlaces(audioChoiceOf(previous), previous.ownerEar)
  const after = modeOfPlaces(audioChoiceOf(next), next.ownerEar)
  if (!restart && before !== undefined && after !== undefined && engine.setOutputMode(after)) return
  void engine.stop().then(() => engine.start(liveConfig(next)))
})

// One sound at a time, natively. While live translation runs, the player shares the live engine's audio
// session instead of taking it (docs/platform.md).
const soundPlayer = createPlatformSpeechPlayer({ liveActive: () => engine.kind === 'native' && engine.isRunning })
export const speech: Speech = createPlatformSpeech({
  player: soundPlayer,
  speech: createSpeech({
    player: soundPlayer,
    cache: createPlatformAudioCache(),
    learning: core,
    gemini: { apiKey: () => settingsStore.get().apiKey || undefined },
  }),
})

/**
 * Writes the learning core's pending changes now: when the app leaves the foreground (below), before it
 * opens another app, when Live loses focus, when listening pauses or stops, and when first run ends.
 * Writes are otherwise batched to the next timer tick.
 */
export function flushLearning(): void {
  core.flush()
}

/** App lifecycle and the system text size (`useTextScale(appEvents)`). */
export const appEvents = createPlatformAppEvents()
// On iOS this runs inside UIKit's will-resign-active / did-enter-background / will-terminate handlers.
appEvents.flushWhenLeaving(flushLearning)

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

/**
 * Speaker recognition (docs/speaker-id.md): the native module's voiceprints and the live turns' voices. On Android and
 * under Bun the module reports itself unavailable and the app keeps the language rule. The model loads off the
 * critical path, before anyone speaks.
 */
function speakerBook(): VoiceBook | undefined {
  try {
    const book = new SpeakerId()
    if (book.isAvailable) setTimeout(() => void book.prepare().catch(() => undefined), 0)
    return book
  } catch {
    return undefined
  }
}
export const voices: Voices = createVoices(speakerBook())
// History, Learn and the word sheet name a logged line's speaker from `speakerNames`; a voice's id ("spk-3") is not a
// name, so each confirmed voice's display name is mirrored there (the voiceprint stays the source).
function mirrorVoiceNames(): void {
  const names = settingsStore.get().speakerNames
  let next: Record<string, string> | undefined
  for (const voice of voices.speakers()) {
    if (voice.status !== 'confirmed' || voice.number === undefined) continue
    const name = voice.name ?? `Speaker ${voice.number}`
    if (names[voice.id] !== name) (next ??= { ...names })[voice.id] = name
  }
  if (next !== undefined) settingsStore.set({ speakerNames: next })
}
voices.subscribe(mirrorVoiceNames)
mirrorVoiceNames()

export const live: LiveSession = createLiveSession({
  engine,
  core,
  config: () => liveConfig(),
  speakerName,
  ready: () => settingsStore.get().firstRunDone,
  saveClips: () => settingsStore.get().saveClips,
  requestMicrophonePermission,
  // How many AirPods each pair is worn with, and the one Motion access request (src/app/buds.ts).
  buds: createBudsMemory(new MMKV({ id: 'ting-buds' })),
  voices,
})
engine.onSwap(() => live.engineChanged())
let names = settingsStore.get().speakerNames
settingsStore.subscribe(() => {
  const next = settingsStore.get().speakerNames
  if (next === names) return
  names = next
  live.feed.refreshSpeakers()
})
