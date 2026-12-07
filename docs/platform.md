# Platform capabilities

`Modules/Platform` (package `app-platform`) is one Nitro module with six native objects, in Swift for iOS and Kotlin for Android. `src/platform/` adapts them to the interfaces the app already uses, so each stub is replaced by one line. Audio never passes through JavaScript: JS gets a play's id, its length, a progress signal and its end.

| Native object | Kind | Adapter (`src/platform`) | Replaces |
| --- | --- | --- | --- |
| `SoundPlayer` | instance | `createPlatformSpeechPlayer`, `createPlatformSpeech` | `createStubSpeech` (`src/app/speech.ts`) and the core's `createFakeSpeechPlayer` |
| `AppFiles` | static | `createPlatformAudioCache`, `createPlatformClipFiles` | `createMemoryAudioCache`, `noClipFiles` |
| `SecretStore` | static | `createPlatformSecureStore` | `createMmkvSecureStore(new MMKV({ id: 'ting-secure' }))` |
| `Pasteboard` | static | `createClipboardReader` | no reader ("Paste key" only focuses the field) |
| `HapticFeedback` | static | `createHapticDriver` | the no-op haptic driver |
| `AppEvents` | instance | `createPlatformAppEvents`, `useTextScale` | flushes only at app-chosen moments; no text size |

Names avoid the SDK's own hybrid objects: the scaffold's `Platform` class clashed with `nitro-ui-core`'s `Platform`, so the module has no class of that name.

## Wiring (for the integration workers)

All imports are from `src/platform` unless shown. Nothing else in the app has to change.

1. **Speech** (`src/app/services.ts`). Replace `export const speech: Speech = createStubSpeech()` with:

   ```ts
   import { createSpeech } from '../core/speech'
   import { createPlatformAudioCache, createPlatformSpeech, createPlatformSpeechPlayer } from '../platform'

   const soundPlayer = createPlatformSpeechPlayer({ liveActive: () => engine.kind === 'native' && engine.isRunning })
   export const speech: Speech = createPlatformSpeech({
     player: soundPlayer,
     speech: createSpeech({ player: soundPlayer, cache: createPlatformAudioCache(), learning: core, gemini: { apiKey: () => settingsStore.get().apiKey || undefined } }),
   })
   ```

   The app's `Speech` interface is unchanged. `getPlaying().durationMs` becomes the real length as soon as the sound starts (and, for the device voice, once it has been rendered), so the sound buttons' playback line runs at the speed of the audio.
2. **Secure store** (`src/app/services.ts`). Replace `createMmkvSecureStore(new MMKV({ id: 'ting-secure' }))` with `createPlatformSecureStore({ legacy: new MMKV({ id: 'ting-secure' }) })`. On the first launch it moves the key into the Keychain (Android: Keystore-encrypted preferences), deletes the plain copy, then `clearAll()` and `trim()` the MMKV file so the old bytes leave the disk. Later launches find nothing to move.
3. **Flush on leaving** (`src/app/services.ts`, after `flushLearning`):

   ```ts
   import { createPlatformAppEvents } from '../platform'
   export const appEvents = createPlatformAppEvents()
   appEvents.flushWhenLeaving(flushLearning)
   ```

   On iOS the listener runs inside UIKit's notification handler (`willResignActive`, `didEnterBackground`, `willTerminate`) under a background task, so `core.flush()` finishes before the app can be suspended.
4. **Haptics, "Paste key", clip files** (`src/App.tsx`, module scope, after the services import): `import { installPlatform } from './platform/install'` and `installPlatform()`. It calls `setHapticDriver(createHapticDriver())`, `setClipboardReader(createClipboardReader())` and `setClipFiles(createPlatformClipFiles())`. `install.ts` is kept out of the barrel because `history/deps` loads services.
5. **System text size** (transcript text, wherever the size is computed): `const scale = useTextScale(appEvents)` and multiply the transcript's font sizes by it (or by `Math.min(scale, cap)`).
6. Remove the "stub" notes in `src/app/speech.ts`, `src/app/secureStore.ts`, `src/ui/haptics.ts`, `settings/clipboard.ts` and `history/deps.ts`, and keep `createStubSpeech` only for fixtures.

## 1. Speech player

```ts
class SoundPlayer {
  playFile(path: string, rate: number, session: 'own' | 'shared'): { id; durationMs; estimated: false }
  speak(text: string, language: 'zh-CN' | 'en-US', rate: number, session): { id; durationMs; estimated: true }
  stop(): void
  getProgress(): { id; positionMs; durationMs }          // id 0 when idle; cheap, every frame is fine
  voiceFor(language): VoiceInfo | undefined
  recordOutput(path?: string): void                      // diagnostics, iOS only
  addOnFinishedListener((e: { id; completed }) => void)  // once per play; completed false when stopped or replaced
  addOnProgressListener((p) => void)                     // 10 per second while playing
}
```

One sound at a time: a play replaces the current one, which reports `completed: false`. Rates outside 0.25–4 throw, as does an unreadable file or a missing voice. `createPlatformSpeechPlayer` turns a throw into a warning plus an end event, so a waiting caller never hangs.

**iOS.** Its own `AVAudioEngine`: player → `AVAudioUnitTimePitch` (pitch 0, overlap 16) → main mixer. At rate 1 the time-pitch unit is bypassed, so normal speed is untouched. The engine runs only while a sound plays. The device voice is rendered with `AVSpeechSynthesizer.write` into buffers that go through the same player, instead of `speak()`. A synthesizer that plays by itself can deactivate the app's audio session when it finishes, which would cut the live interpreter off. Rendering also gives the voice the same progress, notices and exact length (known once rendering finishes; estimated until then).

**Choosing the Mandarin voice.** With Siri set to Cantonese, resolving a voice by language (`AVSpeechSynthesisVoice(language: "zh-CN")`, or an utterance with no voice) can return the Cantonese voice and read Mandarin text in Cantonese. `VoicePicker` never resolves by language. It lists the installed voices, keeps only those whose own language is exactly `zh-CN` (never `zh-HK`, `zh-TW` or `yue`), drops novelty and Personal Voice entries, takes the highest quality, and sets that voice on the utterance by identifier. `prefersAssistiveTechnologySettings` is off.

**Android.** `MediaPlayer` with `PlaybackParams().setSpeed(rate).setPitch(1f)` (Sonic time stretch), and `TextToSpeech` with the best offline voice for the exact locale (`zh-CN`, `en-US`) and `setSpeechRate(rate)`. Usage media, content type speech.

### Living with the live interpreter

- **Session.** `own` (live translation is off): the player sets `.playback` with `.duckOthers` (plays with the ring switch on silent), activates it, and deactivates it with `notifyOthersOnDeactivation` when the sound ends. It leaves the session alone if its category is no longer `.playback`, which means the live engine took it over meanwhile. `shared` (live translation is on): the player never touches the category, mode, options, route, speaker override or activation. Its engine plays into the session the live engine set up. The adapter picks the mode from `liveActive()`. Android requests transient ducking focus only in `own`.
- **Route.** In `shared` the sound follows the live engine's route: earbuds, or the loudspeaker when the live engine has overridden to it. In the split-ear mode a word plays in both ears; per-ear placement is not built.
- **Not translated.** While a sound is audible the player posts the `TingPlatformPlayback` notification (iOS `NotificationCenter`; Android `PlaybackNotice.add(listener)`) with `active`, `startMs`, `endMs` (expected audible window, output latency included, in the live engine's clock: `systemUptime` ms on iOS, `elapsedRealtimeNanos / 1e6` on Android) and `audibleToMicrophone` (output includes the loudspeaker or receiver). The live engine does not listen to it yet. **LiveInterpreter must add:** an observer that, when `audibleToMicrophone` is true, adds `startMs…endMs` to every voice's `EchoGate` (all sessions hear silence, the voice detector freezes, captions in that window are dropped as echo), and closes the window early on `active: false`. Without it, a word played from the loudspeaker while live translation runs is heard by the microphone and translated. Through earbuds there is no acoustic path, so nothing leaks.
- **What LiveInterpreter could expose to make this native-only:** a `TingLiveSessionActive` notification when its session activates and deactivates, so the player could choose `own` or `shared` itself instead of asking JS.

## 2. Audio file cache

`AppFiles.cachedClipPath(key)`, `writeCachedClip(key, ArrayBuffer)` (atomic write), `removeCachedClip`, `cachedClipsSize`, `clearCachedClips`. Keys are plain file names (no `/`, `.` or `..`). iOS: `Application Support/TingAudioCache`, excluded from backup (it can be fetched again) and, unlike Caches, never purged by the system, so saved phrases keep their natural voice offline. Android: `noBackupFilesDir/audio-cache`. All file promises run on one serial I/O queue, so a write and a later lookup of the same key happen in order. `createPlatformAudioCache()` implements the core's `AudioFileCache` plus `remove`, `size` and `clear`.

## 3. Clip files

`AppFiles.sizeOfFiles(paths)`, `removeFiles(paths)` (count removed) and `recordedClipsSize()` (everything in the live engine's clip folder: iOS `Caches/clips`, Android `cacheDir/clips`). `removeFiles` resolves each path with `..` and symlinks expanded and skips anything outside the app's own container, so a bad path in the log can never delete another file. `createPlatformClipFiles()` implements `ClipFiles` (`sizeOf`, `remove`) and adds `recordedTotal()`.

## 4. Secure store

`SecretStore.get / set / remove`. iOS: Keychain generic passwords, service `<bundle id>.secrets`, `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` (readable in the background after the first unlock, never in backups or on another device). Android: AES-256-GCM with a key generated inside the Android Keystore (`ting-secrets-v1`); the IV and ciphertext sit in private preferences `ting-secrets`. A failed write throws, so Settings never shows a key as saved when it is not. `migrateLegacySecrets` deletes a plain copy only after the secure copy reads back, keeps it when the secure write fails, lets an existing secure value win, and is idempotent.

## 5. Clipboard

`Pasteboard.readText()`. iOS checks `hasStrings` first (no paste notice) and reads `string` once only when there is text. Android checks the clip description first, then reads the clip once. `createClipboardReader()` also shares one in-flight read between overlapping calls, so a double tap reads once. On iOS 16 and later the system may still ask the owner to allow pasting; that prompt is the system's and appears at most once per tap.

## 6. Haptics

`HapticFeedback.play('selection' | 'success' | 'warning')`. iOS: `UISelectionFeedbackGenerator` and `UINotificationFeedbackGenerator`, which play nothing when System Haptics is off. Android: `performHapticFeedback` on the window (`CLOCK_TICK`, `CONFIRM`, `REJECT`; older fallbacks below API 30), which follows the Touch feedback setting. `createHapticDriver()` never throws into the action that asked for it.

## 7. App lifecycle

`AppEvents.addOnLifecycleListener` with `willResignActive`, `didEnterBackground`, `willTerminate`, `willEnterForeground`, `didBecomeActive`, and `isActive`. iOS: UIApplication notifications, listeners called synchronously (`callSync`) on the main thread, which is NitroUI's JS thread. Android: activity callbacks (paused, stopped, started, resumed, finishing). `flushWhenLeaving(flush, onReturn?)` calls `flush` on the first three.

## 8. System text size

`AppEvents.getTextScale()` and `addOnTextScaleListener`. iOS: `UIFontMetrics(.body)` for the current content size category divided by 17 pt. The values are about 0.82 at the smallest setting, 1 at the default, 1.35 at the largest standard setting, and up to about 3.1 with Larger Accessibility Sizes. Android: `Configuration.fontScale`. `useTextScale(appEvents)` re-renders on change.

## 9. Portrait only

`ios/NitroUI/Info.plist`: `UISupportedInterfaceOrientations` and `UISupportedInterfaceOrientations~iphone` = portrait. `android/app/src/main/AndroidManifest.xml`: `android:screenOrientation="portrait"` on `MainActivity`.

## Verification

<!-- results -->
