# Platform capabilities

`Modules/Platform` (package `app-platform`) is one Nitro module with seven native objects, in Swift for iOS and Kotlin for Android (tone practice is iOS-only for now). `src/platform/` adapts them to the interfaces the app already uses, so each stub is replaced by one line. Audio never passes through JavaScript: JS gets a play's id, its length, a progress signal and its end.

| Native object | Kind | Adapter (`src/platform`) | Replaces |
| --- | --- | --- | --- |
| `SoundPlayer` | instance | `createPlatformSpeechPlayer`, `createPlatformSpeech` | `createStubSpeech` (`src/app/speech.ts`) and the core's `createFakeSpeechPlayer` |
| `AppFiles` | static | `createPlatformAudioCache`, `createPlatformClipFiles` | `createMemoryAudioCache`, `noClipFiles` |
| `SecretStore` | static | `createPlatformSecureStore` | `createMmkvSecureStore(new MMKV({ id: 'ting-secure' }))` |
| `Pasteboard` | static | `createClipboardReader` | no reader ("Paste key" only focuses the field) |
| `HapticFeedback` | static | `createHapticDriver` | the no-op haptic driver |
| `AppEvents` | instance | `createPlatformAppEvents`, `useTextScale` | flushes only at app-chosen moments; the text size scales the transcript and, through the kit's `Text`, every label |
| `TonePractice` | instance | `createPlatformToneRecorder`, `installToneRecorder` | no recorder: the speaking card is listen-and-self-grade in Release |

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
5. **System text size**: the transcript multiplies its font sizes by `useTextScale(appEvents)` capped at `TRANSCRIPT_SCALE.max`; App passes the same value to `setUiTextScale`, which every other label follows through the kit's `Text` (`docs/ui-kit.md`, "Text size").
6. **Tone practice** (`src/App.tsx`, module scope, after `installPlatform()`): one call, see [10. Tone practice](#10-tone-practice). **Wired (R2-PREP):**

   ```ts
   import { installPlatform, installToneRecorder } from './platform/install'
   installToneRecorder({ pauseLive: () => live.lendMicrophone() })
   ```

7. Remove the "stub" notes in `src/app/speech.ts`, `src/app/secureStore.ts`, `src/ui/haptics.ts`, `settings/clipboard.ts` and `history/deps.ts`, and keep `createStubSpeech` only for fixtures.

## 1. Speech player

```ts
class SoundPlayer {
  playFile(path: string, rate: number, session: 'own' | 'shared'): { id; durationMs; estimated: false }
  speak(text: string, language: 'zh-CN' | 'en-US', rate: number, session): { id; durationMs; estimated: true }
  stop(): void
  getProgress(): { id; positionMs; durationMs }          // id 0 when idle; cheap, every frame is fine
  voiceFor(language): VoiceInfo | undefined
  recordOutput(path?: string): void                      // diagnostics, iOS only
  addOnFinishedListener((e: { id; completed; unplayable }) => void)  // once per play; completed false when stopped or replaced
  addOnProgressListener((p) => void)                     // 10 per second while playing
}
```

One sound at a time: a play replaces the current one, which reports `completed: false`. Rates outside 0.25–4 throw, as does an unreadable file or a missing voice. `createPlatformSpeechPlayer` turns a throw into a warning plus an end event, so a waiting caller never hangs. A play that began but made no sound because no voice could speak it ends with `unplayable: true` (Android only; a stop or a newer play never sets it), and the app shows "No voice" in its sound pair as it does for a play that throws (`src/platform/appSpeech.ts`).

**iOS.** Its own `AVAudioEngine`: player → `AVAudioUnitTimePitch` (pitch 0, overlap 16) → main mixer. At rate 1 the time-pitch unit is bypassed, so normal speed is untouched. The engine runs only while a sound plays. The device voice is rendered with `AVSpeechSynthesizer.write` into buffers that go through the same player, instead of `speak()`. A synthesizer that plays by itself can deactivate the app's audio session when it finishes, which would cut the live interpreter off. Rendering also gives the voice the same progress, notices and exact length (known once rendering finishes; estimated until then). The voice always renders at its normal rate; slow plays the rendering through the same time-pitch unit as files. The utterance's own `rate` is not proportional to speed and differs per voice: on the simulator, "0.65 × default" made zh-CN only 1.20× longer and made en-US *shorter*.

**Choosing the Mandarin voice.** With Siri set to Cantonese, resolving a voice by language (`AVSpeechSynthesisVoice(language: "zh-CN")`, or an utterance with no voice) can return the Cantonese voice and read Mandarin text in Cantonese. `VoicePicker` never resolves by language. It lists the installed voices, keeps only those whose own language is exactly `zh-CN` (never `zh-HK`, `zh-TW` or `yue`), drops novelty and Personal Voice entries and the old MacinTalk voices (`com.apple.speech.synthesis.voice.*`, such as Fred), takes the highest quality, and sets that voice on the utterance by identifier. `prefersAssistiveTechnologySettings` is off.

**Android.** `MediaPlayer` with `PlaybackParams().setSpeed(rate).setPitch(1f)` (Sonic time stretch), and `TextToSpeech` with the best offline voice for the exact locale (`zh-CN`, `en-US`) and `setSpeechRate(rate)`. Usage media, content type speech.

Whether the engine can speak a language is known only once it has started, and Google's engine lists its voices a moment after that: on the emulator, 4 of 4 plays made at a cold launch found no Chinese voice in the list although the data was installed (HEAD dropped 2 of 4 such plays with no sound and no notice). So a play that comes while the engine starts waits for it; with no voice listed yet but the language available (`isLanguageAvailable`), the engine speaks with its own voice for the locale (`VoiceChooser.select`), and only a language it has no data for, an engine that failed to start, or an engine error before any audio (`onError` before `onStart`, or `ERROR_NOT_INSTALLED_YET`) ends the play as `unplayable`. Checked on the emulator (`docs/design/built/android/m4/`): with the Mandarin packs removed and no network, the engine accepted the play, tried its server voice and failed before any audio, and the pair showed "No voice" (HEAD showed nothing); with the engine disabled, "No voice" (HEAD left the play pending until tapped); a play stopped by a tap showed no notice.

### Living with the live interpreter

- **Session.** `own` (live translation is off): the player sets `.playback` with `.duckOthers` (plays with the ring switch on silent), activates it, and deactivates it with `notifyOthersOnDeactivation` when the sound ends. It leaves the session alone if its category is no longer `.playback`, which means the live engine took it over meanwhile. `shared` (live translation is on): the player never touches the category, mode, options, route, speaker override or activation. Its engine plays into the session the live engine set up. The adapter picks the mode from `liveActive()`. Android requests transient ducking focus only in `own`.
- **Route.** In `shared` the sound follows the live engine's route: earbuds, or the loudspeaker when the live engine has overridden to it. In the split-ear mode a word plays in both ears; per-ear placement is not built.
- **Not translated.** While a sound is audible the player posts the `TingPlatformPlayback` notification (iOS `NotificationCenter`; Android `PlaybackNotice.add(listener)`) with `active`, `startMs`, `endMs` (expected audible window, output latency included, in the live engine's clock: `systemUptime` ms on iOS, `elapsedRealtimeNanos / 1e6` on Android) and `audibleToMicrophone` (output includes the loudspeaker or receiver). The live engine listens to it for the whole listening run (docs/live-engine.md §4e; `LiveEngine.platformPlayback` on iOS, `PlaybackNotice.add` in `LiveEngine.kt`): when `audibleToMicrophone` is true it adds `startMs − 100 ms … endMs` to a gate of its own, so both sessions hear silence and the voice detector freezes for that window; `active: false` closes the window at the real end. Measured on the simulator (`OwnPlayback.ios.harness.ts`): 0 transcript events while two played phrases were also in the microphone input, against both translated with the gate off. Through earbuds there is no acoustic path, so nothing is gated.
- **What LiveInterpreter could expose to make this native-only:** a `TingLiveSessionActive` notification when its session activates and deactivates, so the player could choose `own` or `shared` itself instead of asking JS.

### "No voice": a way to get one

When a play makes no sound, the sound pair shows the notice for `UNPLAYABLE_SHOWN_MS` (4 s). Where the phone has its own screen to add a speech voice, the notice is instead a quiet text button, "Get voice", that opens it (`VoiceData`, `src/platform/voiceData.ts`, `unplayableNotice` in `src/screens/live/SoundPair.tsx`); it is offered only in that moment and nowhere else.

- **Android:** the TTS engine's install-voice-data screen (`TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA`), opened from the activity so Back returns to Ting. `canInstall` resolves the intent first (the app manifest's `<queries>` entry makes it visible on Android 11+); with no engine that offers the screen, the notice stays "No voice". Not run on an emulator in round 9 (the device tools could not reach the Android SDK); unit-tested with a stand-in route (`src/ui/__tests__/sound-pair-notice.test.ts`).
- **iOS:** nothing is offered. Voices are added in Settings › Accessibility › Read & Speak › Voices, and there is no public way to open that page: `UIApplication.openSettingsURLString` opens Ting's own page, which has no voices, and the `App-prefs:` routes are private API. `VoiceData.canInstall()` is false there.

## 2. Audio file cache

`AppFiles.cachedClipPath(key)`, `writeCachedClip(key, ArrayBuffer)` (atomic write), `removeCachedClip`, `cachedClipsSize`, `clearCachedClips`. Keys are plain file names (no `/`, `.` or `..`). iOS: `Application Support/TingAudioCache`, excluded from backup (it can be fetched again) and, unlike Caches, never purged by the system, so saved phrases keep their natural voice offline. Android: `noBackupFilesDir/audio-cache`. All file promises run on one serial I/O queue, so a write and a later lookup of the same key happen in order. `createPlatformAudioCache()` implements the core's `AudioFileCache` plus `remove`, `size` and `clear`.

## 3. Clip files

`AppFiles.sizeOfFiles(paths)`, `removeFiles(paths)` (count removed) and `recordedClipsSize()` (everything in the live engine's clip folder: iOS `Application Support/TingRecordedClips`, Android `noBackupFilesDir/recorded-clips`, plus the cache folder earlier builds wrote to, `Caches/clips` / `cacheDir/clips`, while old lines still point there). `removeFiles` resolves each path with `..` and symlinks expanded and skips anything outside the app's own container, so a bad path in the log can never delete another file. `createPlatformClipFiles()` implements `ClipFiles` (`sizeOf`, `remove`) and adds `recordedTotal()`.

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

Android draws `Text` sizes as density-independent points, like iOS (`patches/nitro-ui-renderer@0.4.0.patch`, `HybridLabel.kt`): NitroUI 0.4.0 drew them in scaled pixels, so the system font scale was applied twice to the transcript (once by the app, once by Android) and once, uncapped, to every other label. At font scale 2.0 on the emulator the transcript's Chinese lines ended in "…", the first-run note was cut to "Stored only on this", and menu rows to "Spell…" and "Demo conver."; after that change the transcript grew to the 1.35 cap and the rest kept its designed size (`docs/design/built/android/*-font200.png`). Since round 9 every other label follows the scale too, through the kit's `Text` (capped at `UI_TEXT_SCALE.max`, `src/ui/textSize.ts`; `docs/ui-kit.md`, "Text size"), on both platforms: the scaling is in JavaScript, so it is the same code on each.

A chunk's closing mark hangs past the column into the margin (`src/ui/transcript/layout.ts`, "Hanging punctuation"). In a List whose margin is content padding (Live's feed), each row is only the column's width, and NitroUI 0.4.0's Android List clipped every row to its cell (the `RecyclerView` and each cell wrapper clip their children by default), so the mark was cut at the column edge; iOS collection view cells do not clip. The renderer patch turns that clipping off (`HybridListView.kt`), and the mark now hangs on Android as on iOS; nothing else moved (frame difference limited to the mark, `docs/design/built/android/m4/`).

Android takes a font scale change in place, as it does a light/dark change (`android:configChanges="uiMode|fontScale"` on `MainActivity`): the activity is not recreated, the views stay, and `addOnTextScaleListener` still hears the new scale from the application's configuration callback. NitroUI 0.4.0 recreated the activity, and with a screen pushed or a menu, sheet or Search open the recreated window never drew (black, then "isn't responding"; `docs/design/built/android/m5/`).

## 9. Portrait only

`android/app/src/main/AndroidManifest.xml`: `android:screenOrientation="portrait"` on `MainActivity`.

`ios/NitroUI/Info.plist` has `UISupportedInterfaceOrientations` and `UISupportedInterfaceOrientations~iphone` = portrait, **but the built app still allows landscape**. The target's build settings generate the same keys, and the build settings win. The built `Info.plist` has `~iphone` = Portrait, LandscapeLeft, LandscapeRight. **Needed in `ios/NitroUI.xcodeproj/project.pbxproj`** (this unit does not own it), in both the Debug and Release target configurations (lines 188 and 218): `INFOPLIST_KEY_UISupportedInterfaceOrientations_iPhone = UIInterfaceOrientationPortrait;`. Then check the built plist with `plutil -p <NitroUI.app>/Info.plist | grep -A3 Orientations`.

## 10. Tone practice

`TonePractice` records one spoken attempt at a phrase and judges each syllable's **tone from its pitch shape**. It does not judge pronunciation: initials, finals, vowel quality and fluency are never checked, and nothing in the app may say they were. The speaking card (`src/screens/learn/SpeakCard.tsx`) uses it through `createPlatformToneRecorder` (`src/platform/toneRecorder.ts`), which implements the card's `ToneRecorder` (`src/screens/learn/tone.ts`).

```ts
class TonePractice {
  readonly microphoneAccess: 'granted' | 'denied' | 'undetermined'
  requestMicrophoneAccess(): Promise<boolean>
  start(tones: number[], options: { autoStop: boolean; sourceFile?: string }): Promise<void> // spoken tones after tone changes, 1–5
  finish(): Promise<ToneAttempt>      // stops if still recording, analyses, resolves
  cancel(): void
  analyzeFile(path: string, tones: number[]): Promise<ToneAttempt>
  resetSpeaker(): void                // forgets the learned voice range
  addOnTraceListener((trace: { index; contour }) => void)   // each syllable once, as soon as it is finished
  addOnStopListener((reason: 'silence' | 'noSpeech' | 'maxLength') => void)  // stopped by itself
}
interface ToneAttempt { syllables: ToneSyllable[]; score; syllablesHeard; countMismatch; nothingHeard; speechMs; recordedMs; analysisMs; stopReason }
interface ToneSyllable { expected; detected; best; verdict: 'match' | 'mismatch' | 'unclear' | 'silent'; confidence; probabilities[5]; contour[12]; startMs; endMs; voicedMs }
```

### 10.1 Recording, the microphone and live listening

- **Rule: practice pauses live listening for the length of an attempt.** The live engine owns the microphone while it listens, and an attempt said while it listens would be translated and voiced to the roommate. The adapter calls `pauseLive()` before each attempt and the function it returns when the attempt ends (finish, failure or cancel, exactly once). Natively, `start` rejects with "Live listening holds the microphone" while the engine's `TingLiveSessionActive` notification says its session is active, and a running attempt fails if live listening starts during it. Sharing one capture was rejected: the attempt would still reach the translation sessions.
- **Permission:** `start` asks for the microphone when undetermined and rejects when denied. `NSMicrophoneUsageDescription` is already in `Info.plist` (the live engine's).
- **Audio session** (only when live listening is not running): `.playAndRecord`, mode `.measurement` (no automatic gain or voice processing, which bend pitch), options `.defaultToSpeaker` and `.allowBluetoothA2DP`, the built-in microphone preferred (the AirPods microphone is never used, as in the live engine). Released with `notifyOthersOnDeactivation` when the attempt ends, unless the live engine has taken the session meanwhile. An interruption (a call) fails the attempt.
- **Capture:** its own `AVAudioEngine` input tap, resampled to 16 kHz mono float by `AVAudioConverter`, pushed into the core on a serial queue. **The audio stays in memory and is dropped with the attempt; nothing is written to disk or sent anywhere.** Only the learned voice range (three numbers) is stored, in `Application Support/TingTone/speaker.json`, excluded from backup.
- **Stopping:** the card's tap (`finish()`), or by itself: after speech, 650 ms of silence once as many syllables as the phrase has were heard, 1.4 s while fewer were (a learner may pause mid-phrase); 6 s with no speech; a length limit of 2.5 s + 1.2 s per syllable (at most 15 s). A self-stop analyses at once, emits the stop event, and `finish()` then returns the stored result.
- **Live traces:** every 100 ms the recorder finds the syllables already finished (a level peak 6 dB above the dip after it and at least 120 ms old) and sends each one's contour once, in order. `finish()` returns the final, aligned contours, which replace the traces.
- **Testing input:** `sourceFile` feeds a WAV through the same path (10 ms every 10 ms, then room-level noise until the stop). No session, no permission.

### 10.2 Method (shared C++ core, `Modules/Platform/cpp/tone`)

One implementation, compiled three times: into the iOS app (SwiftPM target `PlatformTone`, imported by Swift), into the Android module library (`cpp/` is compiled there, but nothing calls it yet), and into the desktop probe (`tools/tone-probe`). It is self-written (no library): about 800 lines of C++ with a C interface.

1. **Pitch: YIN with pYIN-style candidates and a Viterbi path** (de Cheveigné & Kawahara 2002; Mauch & Dixon 2014). Every 10 ms, a 30 ms window of the 1 kHz low-passed signal gives the cumulative mean normalised difference for 60–500 Hz. Every dip is a candidate, weighted by the prior mass of YIN thresholds that would pick it first (Beta(2, 6), so the first deep dip beats its octave-down double). Voicing comes from the best dip's depth (logistic around 0.55): pYIN's narrower prior marked fast falling fourth tones unvoiced (their dips are 0.3–0.5). A Viterbi path through the candidates and an unvoiced state penalises jumps (Gaussian, 1.2 semitones per 10 ms; an octave costs about 50 nats). Then voiced runs shorter than 40 ms are dropped, runs 8.5 semitones or more from the attempt's median are folded by an octave, single-frame slips are fixed against a 7-frame median, and the track is smoothed (median of 5, mean of 3). **Checked against librosa's pYIN** (`librosa.pyin`, 60–500 Hz) on 60 files per set: 98.9 % of frames voiced in both are within 2 semitones on synthetic speech, 96.2 % on real conversation.
2. **Syllables: forced split to the expected count.** Speech is the span of level regions above the noise floor that contain voicing. Dynamic programming places `count − 1` boundaries, preferring level dips (up to 24 dB deep, relative to the louder side within 150 ms), unvoiced frames (consonants), silence and pitch breaks over 2 semitones, with a duration prior: syllables share the speech time equally, neutral tones 0.55 of a syllable, the last syllable 1.2 (final lengthening). Silence inside the span counts 0.2, so a hesitation does not stretch a syllable. **Too many or too few syllables:** the core also counts level peaks with 3 dB prominence. If the count is off by 2 or more (by half the phrase or more for 3+ syllables), the attempt is `countMismatch` and every syllable is `unclear` (contours are still returned). If it is off by one, nothing can be called wrong, only right or unclear.
3. **Speaker normalisation.** Pitch is in semitones against the owner's own centre (median voiced pitch) and range (bottom to top of the tone space, 7–16 semitones, 11 until learned), learned across attempts and stored. Height counts fully once about 3 s of voice is known; before that, a one-syllable attempt is judged on shape alone. An attempt whose median is 6 semitones or more from the learned centre (a cold, a pitch slip, someone else) is judged on its own centre, and does not update the range.
4. **Tone per syllable: template fit.** The voiced part of the syllable (edge frames of each run and frames 20 dB below its peak dropped) is resampled to 10 points in units of half the range, and fitted against templates: tone 1 high level; tone 2 dip-then-rise, level-then-rise, and (before another syllable only) a mid rise and a late rise; tone 3 full dip, half-third low fall, low level; tone 4 full fall and (before another syllable only) a partial fall. Each fit allows a free scale of the shape (0.5–1.6, penalised) and compares height with a robust (Huber) penalty. The first three points count less after another syllable (the previous tone's ending carries over). A voicing break low in the voice (creak) favours tone 3. Neutral is proposed only for a short, weak non-initial syllable. Costs become probabilities at temperature 1.5. The `contour` for the card is 12 points from 0 (owner's lowest) to 1 (highest).
5. **Verdict: leaning towards the learner.** `match` when the expected tone's probability is at least 0.10; `mismatch` only when another tone (not neutral) is at least 0.65 likely **and** the evidence is good (reliability ≥ 0.7: at least 200 ms voiced, periodic, syllable count matching); otherwise `unclear`. An expected neutral tone is always `match` when heard. `detected` (what the card shows) is the expected tone on a match, the heard tone on a mismatch, and empty otherwise. Thresholds were chosen with `tools/tone-probe/sweep.ts` on the synthetic set and half the ASCEND speakers, putting false alarms first.
6. **Score:** the mean probability of the expected tones (tone shape only).

### 10.3 Accuracy

Test sets (`bun tools/tone-probe/dataset.ts synth | ascend | lingualibre`, audio in `tools/tone-probe/.data/`, git-ignored):

- **synth:** 8 macOS Mandarin voices (Tingting, Eddy, Flo, Reed, Shelley, Sandy, Rocko, and Meijia for Taiwan Mandarin), 60 single-reading characters (15 per tone) and 70 household words and phrases each: 1,040 recordings. **A weak proxy:** synthesised contours are clean and regular.
- **ascend:** real native speakers in spontaneous conversation: the 428 short all-Chinese turns (23 speakers) of the ASCEND sample that `tools/speaker-probe/fetch-ascend.ts` fetched (CAiRE/ASCEND, CC BY-SA 4.0). Thresholds were tuned on half the speakers (A); half B is held out.
- **lingualibre:** read single words by native speakers (Lingua Libre on Wikimedia Commons, CC BY-SA 4.0 / CC0). Only 6 recordings arrived: Wikimedia's media server answered this unattended client with HTTP 429 and a 600 s Retry-After on every request after the first few.

Labels are the app's own spoken tones (`Analyzer.syllables`: CC-CEDICT readings with the tone changes of 一, 不 and third tones); words with more than one dictionary reading are skipped. **Wrong tones** are tested by asking for another tone than the one spoken (as if the learner said tone 3 when tone 4 was asked), for every syllable and every other tone.

| Set | Syllables right, judged right | Judged wrong although right (per syllable) | Attempts told wrong although all right | Wrong tone caught | Wrong tone judged right (missed) | Classifier's best tone right |
|---|---|---|---|---|---|---|
| synth, isolated (480) | 99.2 % | **0.4 %** | 2 of 480 (0.4 %) | 38.3 % | 43.9 % | 93.5 % |
| synth, 2–5 syllables (1,112) | 97.0 % | **1.1 %** | 11 of 560 (2.0 %) | 19.8 % | 49.3 % | 84.2 % |
| synth, isolated, first attempt ever (nothing known about the voice) | 99.0 % | 0.2 % | 1 of 480 | 12.2 % | 63.0 % | 81.3 % |
| ascend B held out, 2–5 syllables (560) | 69.8 % | **1.6 %** | 8 of 166 (4.8 %) | 3.2 % | 63.6 % | 31.8 % |
| ascend B, isolated (27) | 55.6 % | 14.8 % | 4 of 27 | 7.4 % | 70.4 % | 7.4 % |
| lingualibre, read words, cold (6 recordings, 9 syllables) | 100 % | 0 % | 0 of 6 | — | — | 100 % |

Per tone on synth, isolated syllables (warm): classifier right 100 % (tone 1), 84.2 % (2), 90.8 % (3), 99.2 % (4). Confusion (rows spoken, columns best):

| | 1 | 2 | 3 | 4 | none |
|---|---|---|---|---|---|
| 1 | 120 | 0 | 0 | 0 | 0 |
| 2 | 1 | 101 | 18 | 0 | 0 |
| 3 | 0 | 3 | 109 | 8 | 0 |
| 4 | 0 | 0 | 0 | 119 | 1 |

In words and phrases: tone 2 is read as tone 3 54 times in 240 and as tone 1 22 times; tone 3 as tone 4 30 times in 280. Which mistakes are caught (synth, isolated): a flat syllable for a rising or falling one is caught (asked 4 said 1: 70 %; asked 1 said 4: 71 %; asked 2 said 4: 79 %; asked 3 said 1: 77 %), **the tone 2/3 pair is mostly not** (asked 2 said 3: 12.5 %; asked 3 said 2: 8.3 %), nor a flat syllable when tone 2 was asked (2.5 %). Full tables: `bun tools/tone-probe/evaluate.ts synth`.

**What the numbers say.** On clean, deliberate speech the classifier is good (93 % isolated, 84 % in phrases) and false alarms are rare (0.4–2 % of attempts). On real spontaneous conversation it is near chance (32 %, against 25 % for guessing), because conversational tones are reduced and coarticulated; the verdict policy keeps false alarms at 1.6 % of syllables there by answering "unclear" (29 %) instead. A learner's practice attempt is deliberate read speech, between the two; the 6 read native recordings were all right, which is too few to state a number. **Catching mistakes is the weak side by design:** about a third of wrong isolated tones are named wrong, a fifth in phrases, and the tone 2/3 confusion, the hardest pair for learners, is rarely caught. Only the owner's own voice on the phone can say where real practice falls.

**Rerun:** `bun tools/tone-probe/dataset.ts synth && bun tools/tone-probe/dataset.ts ascend` (after `bun tools/speaker-probe/fetch-ascend.ts`), then `bun tools/tone-probe/evaluate.ts synth ascend --half B` and `bun tools/tone-probe/sweep.ts synth ascend --half A`. `tools/tone-probe/.build/tone-probe pitch <file.wav>` prints the cleaned pitch track.

**Speed:** the analysis after stop takes 0.02 ms median, 0.4 ms at most, on the Mac (Apple silicon); the stop-to-result time on the simulator is in 10.5.

### 10.4 In the app (wired, R2-PREP)

1. **Wiring** (`src/App.tsx`): `installToneRecorder({ pauseLive: () => live.lendMicrophone() })`. `LiveSession.lendMicrophone()` (`src/app/liveSession.ts`) does nothing when the demo engine runs, when the owner paused listening, or when nothing is listening. Otherwise it asks the engine to hold the microphone (`LiveEngine.holdMicrophone(true)`, [10.7](#107-the-live-engines-microphone-hold)) and resolves with the function that gives it back (`holdMicrophone(false)`, once). An engine without the hold is paused through the toggle instead (stop, then start again: a reconnect of about a second).
2. **Stop on silence:** `ToneRecorder.onAutoStop` (optional in `src/screens/learn/tone.ts`; the platform recorder and the development fake both have it). `SpeakCard` subscribes while recording and calls its own stop, so the result comes 650 ms after the owner falls silent, with no tap. The tap still works.
3. **Three calls per syllable** (`toneFeedback`, `SyllableCall`): `right` (verdict `match` with confidence of at least `SURE_MATCH`, 0.3: strong evidence), `different` (verdict `mismatch`: clearly another tone) and `unclear` (`unclear` or `silent`, no verdict and nothing detected, or a `match` below `SURE_MATCH`, counted as `weak`). An unclear syllable is never shown or graded as a mistake.
4. **What the result shows** (round 4; `SpeakCard`, `ToneContour`, DESIGN-SYSTEM 14.5): every syllable shows its target contour as a wide, quiet band (6 pt, the `track` colour) with the owner's pitch drawn over it as a thin solid stroke (`ink`), so the stroke lies inside the band where they agree and leaves it where they part (round 5: the dotted target it replaced vanished under the stroke wherever the two met; read in `src/screens/learn/shared/ToneContour.tsx`, 2026-12-08); a syllable clearly a different tone also shows "you" and the tone heard under it. Words only on strong evidence, since on real conversation only about 7 % of right attempts are strong matches (the round 4 review):
   - every tone a strong match: "4 of 4 tones sounded right." (one syllable: "That tone sounded right.")
   - one clearly different: "3 of 4 tones sounded right. 你 dips, then rises." (the first different syllable and its target shape); beside syllables it could not tell, only the fix: "你 dips, then rises."
   - weak evidence and nothing clearly different (a weak match, an unclear syllable): no sentence at all; the drawn pitch against each target is the answer, and the grade bar stands where Next would be, so the owner grades from the picture
   - the wrong number of syllables (`countMismatch`): "Say all 4 syllables once." (one syllable: "Say 你 once."); no per-syllable marks
   - nothing heard: "Nothing heard. Hold the phone closer and try again."
   - a recording that failed: why ("Microphone access is off. Turn it on in Settings." or "Recording stopped."), with Try again as the primary

   "Sounded right" rather than "right" or "correct": a `match` means the expected tone was plausible, not that the tone was proven. Nothing on the card mentions pronunciation (a test checks the lines).
5. **Grade** (`gradeFromFeedback`): a tone clearly different gives Hard when at least half of the judged tones (strong and weak matches and different ones) matched, else Again; every tone a strong match gives Good; anything weaker (weak matches or unclear syllables and nothing different, the wrong syllable count, nothing heard, a failed recording) is the owner's grade. Easy is never given automatically.
6. **Room for two lines:** the summary's slot is two lines high from the start, so a line appearing (or none) never moves the reply.
7. **Fixtures** for screenshots: `navigate('ReviewSession', { fixture: 'speakResultWeak' })` (weak evidence only: drawn pitches and the grade bar, no sentence), `{ fixture: 'speakResultUnclear' }` (one unclear, one clearly different), `{ fixture: 'speakResultCount' }` and `{ fixture: 'speakResultFailed' }`.
8. **Android:** nothing to do; `installToneRecorder` registers nothing there, so the card stays listen-and-self-grade.

### 10.5 Verification (2026-12-07)

| Check | Command | Result |
| --- | --- | --- |
| Adapter on a fake native object | `bun test src/platform` (`__tests__/tone.test.ts`) | 7 tone tests (30 in `src/platform`) pass: verdict mapping onto the card, unclear never shown as a tone, traces only for the running attempt, live listening paused and resumed exactly once (also on a failed start and on cancel before the start lands), auto-stop event |
| Types | `bun run typecheck` | no errors (whole project) |
| iOS build | `bun run ios --build-only` | BUILD SUCCEEDED |
| Android build | `bun run android --build-only` (Homebrew openjdk@17, android-commandlinetools) | BUILD SUCCESSFUL; `ToneCore.cpp.o` (arm64-v8a, x86_64) and `HybridTonePractice.class` in the runtime build |
| Simulator, the real module | `bun run nitro-ui test --platform ios --device <udid> 'Tone\.ios'` (`tests/harness/Tone.ios.harness.ts`, "Ting iPhone 14", iOS 27.2) | 6 of 6 pass |
| Pitch tracker against a reference | librosa 1.0.1 `pyin` on 60 files per set | 98.9 % (synthetic) and 96.2 % (ASCEND) of frames voiced in both within 2 semitones |

What the simulator run measured (Debug build, file-backed input of 你好 by Tingting, 0.85 s):

- **Tap to result: 3.0 ms** as measured in JS (`finish()` called at 1.2 s, while recording), of which 1.2 ms native. The card's budget is 300 ms.
- **Stop on silence:** the stop event came 1,203 ms after `start` (speech ends about 0.55 s in, so about 650 ms of trailing silence); `finish()` then returned in 2.3 ms (0.7 ms of analysis, done at the stop).
- **Live traces:** syllables 0 and 1 arrived once each, in order, while recording.
- **Verdicts:** 你好 asked as 2 3 → `match`, `match`; the same audio asked as 4 1 → `unclear`, `unclear` (neither called right). The adapter path gave the card's line "2 of 2 tones.".
- `analyzeFile` of the whole clip (pitch tracking included): 16.8 ms in the Debug build.

**Not verified: everything with a real microphone.** The simulator's microphone is the Mac's and nobody speaks into it during a test, so capture, the `.measurement` session, the permission prompt, the session hand-back and the live-listening guard (`TingLiveSessionActive`) have only been compiled, not run. The owner's own voice on the iPhone is the real test: how often a correct attempt is called wrong, and whether the voice range settles after a few attempts.

### 10.6 Android

Not built. `HybridTonePractice.kt` rejects every attempt ("Tone practice is not built on Android"). The core compiles into the Android library; a Kotlin recorder (`AudioRecord` at 16 kHz, `UNPROCESSED` source) plus a small JNI bridge to the core's C interface is the remaining work.

### 10.7 The live engine's microphone hold

Built (R2-PREP). `LiveInterpreter.holdMicrophone(hold: boolean): Promise<boolean>` (spec `Modules/LiveInterpreter/src/LiveInterpreter.nitro.ts`; `LiveEngine.holdMicrophone?` in `src/live`):

- **`true`**, while listening (or reconnecting, or paused for another app): both voices drop what is queued, the audio graph stops, the engine posts `TingLiveSessionActive` with `active: false, held: true`, and its state becomes `paused` with issue `none` (Live shows the paused control with no reason line). **Both translation sessions stay open**: no audio is sent meanwhile, and the sessions are not closed or reconnected.
- While held, the tone recorder's own audio session (`.measurement`) changes the route; the engine ignores those route and configuration changes (`AudioGraph.holdsRestarts`) instead of restarting its graph under the recorder.
- **`false`**: the engine says `active: true` first, then re-activates its audio session, re-plans the route, restarts the graph and is `listening` again, through the same path as the resume after another app's audio (4f). If another app took the audio during the hold, the engine stays paused for it.
- `ToneAudioSession.end()` leaves the session active when `held` is set (the engine takes it back at once; deactivating would let other apps' audio come back for a moment).
- **Cost of an attempt:** no reconnect. The pause through the toggle it replaces closed both sessions and opened new ones after each attempt (about a second before translation resumed).
- Android resolves `false` (tone practice is not built there).
- **Not verified with a real microphone:** the simulator has no one speaking, so the hold and release during a real attempt have been compiled and the JS path tested (`src/app/__tests__/liveSession.test.ts`), not run end to end. On the phone: start listening, open a speaking card, record, and check that translation resumes at once after the result.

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
- **The echo window on a phone.** The engine gates the announced window (above), but only the simulator was measured, which cannot show the real loudspeaker-to-microphone path.
