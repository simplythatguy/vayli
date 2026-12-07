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

**iOS.** Its own `AVAudioEngine`: player → `AVAudioUnitTimePitch` (pitch 0, overlap 16) → main mixer. At rate 1 the time-pitch unit is bypassed, so normal speed is untouched. The engine runs only while a sound plays. The device voice is rendered with `AVSpeechSynthesizer.write` into buffers that go through the same player, instead of `speak()`. A synthesizer that plays by itself can deactivate the app's audio session when it finishes, which would cut the live interpreter off. Rendering also gives the voice the same progress, notices and exact length (known once rendering finishes; estimated until then). The voice always renders at its normal rate; slow plays the rendering through the same time-pitch unit as files. The utterance's own `rate` is not proportional to speed and differs per voice: on the simulator, "0.65 × default" made zh-CN only 1.20× longer and made en-US *shorter*.

**Choosing the Mandarin voice.** With Siri set to Cantonese, resolving a voice by language (`AVSpeechSynthesisVoice(language: "zh-CN")`, or an utterance with no voice) can return the Cantonese voice and read Mandarin text in Cantonese. `VoicePicker` never resolves by language. It lists the installed voices, keeps only those whose own language is exactly `zh-CN` (never `zh-HK`, `zh-TW` or `yue`), drops novelty and Personal Voice entries and the old MacinTalk voices (`com.apple.speech.synthesis.voice.*`, such as Fred), takes the highest quality, and sets that voice on the utterance by identifier. `prefersAssistiveTechnologySettings` is off.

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

`SecretStore.get / set / remove`. iOS: Keychain generic passwords, service `<bundle id>.secrets`, `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` (readable in the background after the first unlock, never in backups or on another device). Android: AES-256-GCM with a key generated inside the Android Keystore (`ting-secrets-v1`); the IV and ciphertext sit in private preferences `ting-secrets`. A failed write throws, so Settings never shows a key as saved when it is not.

**Unsigned builds.** The CLI builds the simulator app with `CODE_SIGNING_ALLOWED=NO`, so it has no entitlements and every Keychain call fails with `errSecMissingEntitlement` (−34018). `createPlatformSecureStore` reads a probe key once at startup; if secure storage does not answer, it keeps using the interim MMKV store (and warns once) instead of losing the key. Any signed build (a device, or Xcode with a team) has the entitlement and uses the Keychain. `migrateLegacySecrets` deletes a plain copy only after the secure copy reads back, keeps it when the secure write fails, lets an existing secure value win, and is idempotent.

## 5. Clipboard

`Pasteboard.readText()`. iOS checks `hasStrings` first (no paste notice) and reads `string` once only when there is text. Android checks the clip description first, then reads the clip once. `createClipboardReader()` also shares one in-flight read between overlapping calls, so a double tap reads once. On iOS 16 and later the system may still ask the owner to allow pasting; that prompt is the system's and appears at most once per tap.

## 6. Haptics

`HapticFeedback.play('selection' | 'success' | 'warning')`. iOS: `UISelectionFeedbackGenerator` and `UINotificationFeedbackGenerator`, which play nothing when System Haptics is off. Android: `performHapticFeedback` on the window (`CLOCK_TICK`, `CONFIRM`, `REJECT`; older fallbacks below API 30), which follows the Touch feedback setting. `createHapticDriver()` never throws into the action that asked for it.

## 7. App lifecycle

`AppEvents.addOnLifecycleListener` with `willResignActive`, `didEnterBackground`, `willTerminate`, `willEnterForeground`, `didBecomeActive`, and `isActive`. iOS: UIApplication notifications, listeners called synchronously (`callSync`) on the main thread, which is NitroUI's JS thread. Android: activity callbacks (paused, stopped, started, resumed, finishing). `flushWhenLeaving(flush, onReturn?)` calls `flush` on the first three.

## 8. System text size

`AppEvents.getTextScale()` and `addOnTextScaleListener`. iOS: `UIFontMetrics(.body)` for the current content size category divided by 17 pt. The values are about 0.82 at the smallest setting, 1 at the default, 1.35 at the largest standard setting, and up to about 3.1 with Larger Accessibility Sizes. Android: `Configuration.fontScale`. `useTextScale(appEvents)` re-renders on change.

## 9. Portrait only

`android/app/src/main/AndroidManifest.xml`: `android:screenOrientation="portrait"` on `MainActivity`.

`ios/NitroUI/Info.plist` has `UISupportedInterfaceOrientations` and `UISupportedInterfaceOrientations~iphone` = portrait, **but the built app still allows landscape**. The target's build settings generate the same keys, and the build settings win. The built `Info.plist` has `~iphone` = Portrait, LandscapeLeft, LandscapeRight. **Needed in `ios/NitroUI.xcodeproj/project.pbxproj`** (this unit does not own it), in both the Debug and Release target configurations (lines 188 and 218): `INFOPLIST_KEY_UISupportedInterfaceOrientations_iPhone = UIInterfaceOrientationPortrait;`. Then check the built plist with `plutil -p <NitroUI.app>/Info.plist | grep -A3 Orientations`.

## Verification

All runs on 2026-12-07, simulator "Ting iPhone 14" (iOS 27.2), with the build lock held.

| Check | Command | Result |
| --- | --- | --- |
| Unit tests (adapters on fakes) | `bun test src/platform` | 23 pass, 0 fail |
| Types | `bun run typecheck` | no errors (whole project) |
| iOS build | `bun run ios --build-only` | BUILD SUCCEEDED |
| Android build | `bun run android --build-only` (with `JAVA_HOME` = Homebrew openjdk@17, `ANDROID_HOME` = Homebrew android-commandlinetools) | BUILD SUCCESSFUL; `HybridSoundPlayer*.class` and the other platform classes in the runtime library |
| Native, in the app | `bun run nitro-ui test --platform ios --device <udid> 'Platform\.ios'` | 12 of 12 pass |

### What the simulator run proved (`tests/harness/Platform.ios.harness.ts`)

- **File playback.** A 3.471 s Mandarin sentence (`say -v Tingting`, 16 kHz WAV) reports 3471 ms at 1.0 and 5341 ms at 0.65 (exact to the frame). The finished event fires with `completed: true` 3709 ms and 5441 ms after the call (100–240 ms start latency, cold engine). There were 35 and 54 progress events, and the last position equals the length.
- **Stop and replace.** Mid-play progress is past 100 ms; a newer play ends the older one with `completed: false`; `stop()` ends the current one the same way; progress then reads id 0. A missing file throws.
- **Device voice.** It picks `com.apple.voice.super-compact.zh-CN.Tingting` (language `zh-CN`) and `…en-US.Samantha`. Rendered lengths are zh-CN 3471 → 5341 ms and en-US 1670 → 2570 ms at 0.65 (both 1/0.65 within 2 %, asserted). The first Mandarin play took about 1 s before sound (voice loading); later plays about 0.2 s.
- **Files.** Write, find, size, remove and clear work; keys with `/` or `..` are refused; `removeFiles` removed 1 of `[file, same file, /etc/hosts, …/../etc/hosts]`.
- **Keychain.** In the unsigned simulator build every call fails with −34018 (asserted), and the app store keeps the interim key (asserted). The Keychain round trip itself has not run (see below).
- **Haptics** for all three kinds do not throw; **text scale** reads 1.0 at the default size; **clipboard** resolves.

### Slow playback, measured from the recorded output

`recordOutput(path)` tapped the main mixer (after the time-pitch unit) at 48 kHz. `tests/tools/analyze-playback.ts` measured each pair. Audible length is first to last 10 ms frame within 40 dB of the peak. Pitch is the median of a 70–400 Hz autocorrelation over voiced 40 ms frames. A jump is a second difference above 10× its local RMS. The tool was checked on a clean 48 kHz resampling of the source (0 jumps, −75 dB above 10 kHz) and on the same file with one injected click (1 jump, −29.7 dB).

| Sound | Length 1.0 → 0.65 | Ratio (target 1.538) | Median pitch 1.0 → 0.65 | Jumps | Above 10 kHz |
| --- | --- | --- | --- | --- | --- |
| Mandarin file (source 3290 ms, 225.4 Hz) | 3290 → 5020 ms | 1.526 | 226.4 → 220.2 Hz (−2.7 %) | 0, 0 | −75.1, −72.5 dB (no artefacts) |
| zh-CN device voice | 3290 → 5080 ms | 1.544 | 227.5 → 220.2 Hz (−3.2 %) | 0, 0 | not applicable (a 22 kHz voice has real content there; the same at 1.0) |
| en-US device voice | 1460 → 2250 ms | 1.541 | 180.5 → 181.1 Hz (+0.4 %) | 0, 0 | not applicable |

The time-pitch unit keeps the pitch. The 3 % lower median for Mandarin is probably weighting rather than a shift: stretching lengthens steady vowels more than tone glides, which moves the median. A fixed-pitch test tone would separate the two; that has not been run. There are no clicks. Slow playback peaks about 2.5 dB lower than normal (0.531 against 0.707).

Rerun: run the harness, copy `harness-*.wav` from the app's `Library/Application Support/TingAudioCache` (under `~/Library/Developer/CoreSimulator/Devices/<udid>/data/Containers/Data/Application/*/`), then `bun Modules/Platform/tests/tools/analyze-playback.ts harness-file-1.wav harness-file-0.65.wav harness-mandarin.wav`.

### Not verified

- **On a real iPhone: everything.** This includes the session sharing with the live engine (a word played while live translation runs: route, no break, `shared` mode), the AirPods route, Bluetooth output latency, and the haptics themselves (the simulator has none).
- **Keychain round trip.** The CLI's simulator build has no entitlements, and re-signing it ad hoc with a Keychain entitlement made the simulator refuse to launch it. Needs a signed build.
- **Lifecycle events, a text size change, and the clipboard with text.** `tests/harness/Interactive.ios.harness.ts` scripts them: it waits while a driver presses Home and reopens the app, changes the text size, and accepts the paste prompt. Its run timed out, because agent-device refused the simulator: `DEVICE_IN_USE: Device is already in use by session "t3-0e8eabd14663ccd9157b922f"` (another thread's session, which this unit must not close). The clipboard step got as far as the system paste prompt: the log shows one read, and the simulator's SpringBoard failed to show the prompt (`CFUserNotification authorization failure`), so the read was refused (`PBErrorDomain Code=13`) and returned nothing. Rerun: `bun run nitro-ui test --platform ios --device <udid> Interactive` with agent-device free.
- **The Cantonese guard with Siri set to Cantonese.** The picker only accepts voices whose language is exactly `zh-CN`, and it sets the voice by identifier. Whether that alone avoids the bug, which iOS version still has it, and how an enhanced Tingting sounds have not been checked.
- **Android at runtime.** It compiles, but nothing has run on an emulator: `MediaPlayer` time stretch, `TextToSpeech` voice choice, Keystore encryption, haptics and lifecycle mapping.
- **The echo window.** The `TingPlatformPlayback` notice is posted, but nothing listens to it until LiveInterpreter adds the observer described above.
