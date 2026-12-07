# Live engine

The live engine listens, sends the speech to Gemini 4 Live Translate, and plays the English
translation in the owner's ear and the Chinese translation in the other ear (or from the phone's
loudspeaker, the default). Audio never passes through JavaScript: capture, both WebSockets, playback and
timing run in the native module `Modules/LiveInterpreter` (Swift on iOS, Kotlin on Android).
JavaScript receives small events only.

```
mic ─▶ 16 kHz PCM ─▶ 40 ms chunks ─┬─▶ session EN (target en)      ─▶ jitter buffer ─▶ owner ear
                                   └─▶ session ZH (target zh-Hans) ─▶ jitter buffer ─▶ other ear / loudspeaker
            │                                │ transcripts
            └─ voice activity ─▶ utterance tracker ─▶ events to JS (state, transcript, level, timing, route)
```

## 1. The service, as used and as measured

Sources:

- Live Translate guide: https://aistudio.google.com/docs/live-api/live-translate
- Model card: https://aistudio.google.com/docs/models/gemini-4-live-translate
- Live API reference (messages): https://aistudio.google.com/api-reference/live
- Session management: https://aistudio.google.com/docs/live-api/session-management
- Best practices: https://aistudio.google.com/docs/live-api/best-practices
- Ephemeral tokens: https://aistudio.google.com/docs/live-api/ephemeral-tokens

"Measured" in this document means `tools/live-probe` against the live API with the owner's key.
Measurements were taken on 2026-12-07 with macOS `say` voices as the speakers.

### Endpoint and setup message

`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=<API key>`

The first message on each socket is the setup message. Ting sends exactly this message, with
`targetLanguageCode` set to `en` on one socket and `zh-Hans` on the other. The code that builds it is
`src/live/protocol.ts`, `ios/Core/LiveProtocol.swift` and `core/LiveProtocol.kt`.

```json
{
  "setup": {
    "model": "models/gemini-4-live-translate",
    "inputAudioTranscription": {},
    "outputAudioTranscription": {},
    "generationConfig": {
      "responseModalities": ["AUDIO"],
      "translationConfig": { "targetLanguageCode": "zh-Hans", "echoTargetLanguage": false }
    },
    "sessionResumption": {},
    "contextWindowCompression": { "slidingWindow": {} }
  }
}
```

- No `speechConfig`. The model then mirrors each speaker's voice, which is how male and female
  speakers keep their own voice.
- `echoTargetLanguage: false` keeps a session silent while the speech is already in its target
  language. The EN session speaks only when Chinese is spoken, and the ZH session only when English is.
- `sessionResumption: {}` asks the server for resumption handles. A reconnect sends
  `{"handle": "<latest>"}`. The server accepted this setup, and it sent about one handle per second.
- `contextWindowCompression` is required for long sessions. Without it, audio-only sessions end
  after 15 minutes. One connection lasts about 10 minutes, and the server announces the end with
  `goAway`. Resumption handles stay valid for 2 hours.
- The model's limits are 16,384 input tokens and 32,768 output tokens. Audio costs 25 tokens per second.

### Messages

| Direction | Message | Use |
|---|---|---|
| out | `{"realtimeInput":{"audio":{"data":"<base64 PCM>","mimeType":"audio/pcm;rate=16000"}}}` | 16-bit mono little-endian, 16 kHz, 40 ms per message |
| out | `{"realtimeInput":{"audioStreamEnd":true}}` | sent when a replayed file ends |
| in | `setupComplete` | the session is ready; audio flows only after both sessions report it |
| in | `serverContent.modelTurn.parts[].inlineData.data` | translated audio, 24 kHz 16-bit mono |
| in | `serverContent.inputTranscription {text, languageCode}` | the words as spoken |
| in | `serverContent.outputTranscription {text, languageCode}` | the translation as text |
| in | `sessionResumptionUpdate {newHandle, resumable}` | latest handle for reconnects |
| in | `goAway {timeLeft}` | open the replacement socket now |
| in | `usageMetadata` | ignored |

Measured stream shape:

- Each session sends **250 ms audio chunks paced in real time**, about one every 250 ms. Silence
  is sent too, but during a long quiet stretch the session can send nothing for 5–25 s.
- Arrival intervals: p10 185 ms, p50 250 ms, p90 343 ms. 27.7 chunks per minute arrive more
  than 50 ms late. Some slots are skipped, with intervals of 420–700 ms.
- **No `turnComplete`, `generationComplete` or `interimInputTranscription` arrived** in any run.
  The stream is continuous, so the engine finds utterance boundaries itself, from voice
  activity on the microphone.
- Transcripts arrive in batches about once a second **while the person is still talking**. Input
  text first appears 0.8–1.6 s after the speaker starts, and output text 1.2–1.8 s after.
- How a bad key closes the socket: a bad key closes with code 1007 "API key not valid. Please pass a
  valid API key."; an empty key closes with 1008 "Permission denied on the service."; an unknown
  model closes with 1008 "… is not found …". The engine reports the first two as `keyRejected`.

### Does a Live Translate session return the original text? Yes

Both transcripts are returned when `inputAudioTranscription` and `outputAudioTranscription` are
set, and Ting requests both. On-device speech recognition and `gemini-3.5-transcribe-live` are not
needed for captions, so neither was built or tested.

The input transcript has measured flaws, and the engine handles each of them:

| Measured flaw | Handling |
|---|---|
| Both sessions transcribe the same speech; for Chinese the script varies by piece (`zh`, `zh-Hans`, `zh-Hant`) in either session | Each session's text is kept per utterance. The text from the session whose target matches the spoken language is shown, unless another session's text in the same script is clearly more complete |
| Some pieces carry tags such as `[zh-Already zh-Hans> ` | Removed (`TranscriptCleaner`) |
| Mandarin is sometimes transcribed as Vietnamese or Japanese, and English is sometimes labelled `zh` | The text is judged by its characters (`ScriptFamily`): a CJK transcript is Chinese, an ASCII transcript is English, and anything else is ignored when a clean transcript exists. The event's `language` follows the script |
| `languageCodes: ["en","zh"]` on `inputAudioTranscription` | The server accepts it, but the mishearings stayed in the measurement (`TRANSCRIPTION_HINT=en,zh bun tools/live-probe/probe.ts …`), so Ting does not send it |

Simplified/Traditional conversion of an occasional `zh-Hant` piece belongs in `src/core`
(CC-CEDICT has both forms). The event's `language` field says which script a piece uses.

Translation quality on the test clips: paragraph translations were accurate in both directions.
The synthetic male Mandarin voice (`say -v "Reed (Chinese (China mainland))"`) was mistranslated in
2 of 3 simulator runs, for example "Hoa, sit a little further away…" for "好啊，我下班以后去超市买菜". In
those runs the raw translated audio was clean, so this is model output on that voice. Test with real
speakers before drawing conclusions.

## 2. Latency

Lag means how far the translated voice in the ear runs behind the person speaking.

### Chunk size

`tools/live-probe` was run with 20, 40 and 100 ms chunks, two rounds each, on 6 clips (35
translated utterances). The time from the speaker starting to the first voiced translated audio
arriving was:

| chunk | p50 | p95 |
|---|---|---|
| 20 ms | 2560 ms | 2846 ms |
| 40 ms | 2639 ms | 4083 ms |
| 100 ms | 2390 ms | 2867 ms |

Chunk size makes no measurable difference; the model's own variance (1.6–4 s) dominates. Ting
uses **40 ms**, which follows Google's guidance (20–40 ms) and sends half the messages of 20 ms.

The translation **finishes 2.6 s (p50) after the speaker stops**, including on 23–28 s paragraphs
(maximum 4.8 s). The translation is simultaneous, not after silence.

### Where the lag goes (simulator run, 80 s clip, 6 utterances)

| stage | p50 | p95 |
|---|---|---|
| speech start → its chunk sent | 41 ms | 51 ms |
| chunk sent → first translated audio received (network + model) | 1316 ms | — |
| received → heard (jitter cushion + output latency) | 404 ms | — |
| **speech start → translation heard** | **1966–2130 ms** | **2690–2817 ms** |

On a phone with AirPods, add Bluetooth A2DP output latency, which AVAudioSession reports
(`outputLatencyMs`, typically 150–250 ms).

## 3. Smooth playback (choppiness)

The owner heard choppy speech in the first simulator builds. The check is objective:

- `tools/live-probe/analyse-wav.ts` scans a WAV for holes (digital silence longer than 10 ms with
  speech on both sides), abrupt cuts (a hole edge far from zero), clicks and repeated blocks.
  Calibrated on the clean `say` clips: 0 clicks.
- A debug build records what the engine sends to the output device (`output.wav`, tapped at the
  main mixer, so after the jitter buffer, time-stretch and the mixer's 24 kHz → 48 kHz conversion).
  It also records the raw Gemini audio per session (`raw-<language>.wav`). Turn it on with
  `xcrun simctl spawn <udid> defaults write com.example.ting TingRecordAudio -bool YES`; files go
  to `Library/Caches/debug-audio/<run>/`.
- The probe writes `results/<run>-raw-<target>.wav` the same way.

Findings:

1. **The raw Gemini audio is clean**: 0 holes, 0 clicks and 0 repeats over 59 s of translated speech
   (probe, and the engine's own raw recording).
2. **The engine's output path adds no artifacts**: no clicks, abrupt cuts or repeats in any run.
   That covers scheduling on one player node per ear, the mixer's resampling, and time-stretch.
3. **The choppiness was holes**: ~200 ms of silence when a 250 ms chunk arrived later than the
   cushion covered.

Playback policy (`src/live/playback.ts`, `JitterBuffer.swift`, `JitterBuffer.kt`, with identical
rules and test vectors):

- Speech arriving at an empty queue waits for a cushion before playing; after that, each chunk is
  queued behind the last, with no gaps.
- A silent chunk is dropped only while more than cushion + 100 ms is queued, so a backlog drains
  without losing words.
- A backlog more than 600 ms beyond the cushion plays faster, up to 1.25× with pitch kept.
- A 4 ms fade-in follows any forced hole.

The cushion was chosen with `tools/live-probe/replay-policy.ts`. It replays 18.6 minutes of
recorded Gemini arrival timelines (28 session streams) through every setting:

| policy | jitter holes mid-word per min (< 400 ms) | holes ≥ 400 ms per min | added delay p50 / p95 |
|---|---|---|---|
| first build (150 ms, cushion after every dry queue) | 1.29 | 1.08 | 150 / 431 ms |
| fixed 0 ms | 17.87 | 0.97 | 58 / 282 ms |
| fixed 80 ms | 3.82 | 0.97 | 88 / 361 ms |
| fixed 160 ms | 1.18 | 1.08 | 160 / 438 ms |
| fixed 300 ms | 1.67 | 1.18 | 300 / 550 ms |
| fixed 350 ms | 0.54 | 1.29 | 349 / 600 ms |
| **fixed 400 ms (shipped)** | **0.00** | 1.40 | **398 / 650 ms** |
| adaptive 120 ms (grows 100–400) | 0.48 | 1.40 | 276 / 608 ms |
| adaptive 400–600 ms | 0.05 | 1.51 | 464 / 733 ms |

- 400 ms is the smallest cushion with no jitter holes. It costs about +250 ms of lag compared
  with the first build.
- Growing the cushion added lag without removing holes on this connection, so growth is set to
  zero (`DEFAULT_JITTER` / `JitterBuffer.Settings.shipped`). The grow and shrink code stays, tested,
  for a worse network (for example cellular).
- Holes of 400 ms or more (about 1.4 per minute) are the interpreter itself pausing for more
  source words. The chunk before them often ends mid-word. Hiding them would take a cushion of
  about 1 s.

Before and after on the simulator. Same 80 s clip (two paragraphs and a four-turn conversation),
analysed from `output.wav`:

| run | host load | holes in speech | abrupt cuts / clicks / repeats | engine-counted underruns | late chunks |
|---|---|---|---|---|---|
| before: 150 ms | 17–20 | 3 (180–228 ms) | 0 / 0 / 0 | 3 (1.0 per min) | 37 |
| adaptive 120 ms | 10 | 2 (189, 274 ms) | 0 / 0 / 0 | 2 (0.7 per min) | 49 |
| **after: 400 ms** | **3.9** | **0** | **0 / 0 / 0** | **0** | 49, all absorbed |
| after: 400 ms, heavy load | 51–56 | 1 (132 ms) | 1 / 0 / 0 | 0 | 47 |

- In the heavy-load run, the 100 ms engine timer ran up to 37 ms late. The engine missed the one
  hole because, under starvation, playback-completion callbacks reach its queue late.
- Simulator output runs through macOS audio, which stutters when the CPU is starved. Judge
  smoothness on a quiet machine or on a device.

`LatencySummary.playback` exposes underruns, underruns per minute, jitter underruns, total hole
length, late chunks, dropped silent chunks, stretched chunks, the current cushion, and the
worst scheduler lateness. Each underrun, rate change and utterance timing is also logged: iOS
`Logger` subsystem `com.example.ting`, Android tags `TingPlayback` and `TingEngine`.

## 4. Output modes

`LiveConfig.outputMode`; the default is **`auto`**. The mode actually playing is in
`AudioRouteInfo.activeMode`, with `modeReason`, `budsInEar`, `budsConfidence`, `isModeGuess` and
`requestedMode`. For `earsAndSpeaker` the delivery tier is in `speakerTier` and `speakerTierDetail`.

| mode | owner's language (EN) | other language (ZH) |
|---|---|---|
| **`auto` (default)** | chooses below, and follows changes while listening | |
| `speakerTurns` | phone loudspeaker, after the roommate finishes | phone loudspeaker, after the owner finishes |
| `earsAndSpeaker` | the owner's earbud, on every channel (works with **one AirPod**) | the phone's loudspeaker, at the same time |
| `splitEars` | owner's bud only | other bud only |
| `bothEars` | both ears | both ears |

### `auto`: what it can know, and what it chooses

| what the engine sees | `budsInEar` | chosen mode | `isModeGuess` |
|---|---|---|---|
| no earbuds on the audio route | `none` (confidence 1) | `speakerTurns` | no |
| earbuds on the route | `unknown` (confidence 0.5) | `earsAndSpeaker` | **yes**: the UI should offer "one per ear" with one tap |
| the owner chose with `setOutputMode` | `one` for `earsAndSpeaker`, `two` for `splitEars` | the choice | no |

- `setOutputMode(mode)` changes the mode live. A manual choice lasts until earbuds connect or
  disconnect; `setOutputMode('auto')` hands the choice back.
- **Mode changes are glitch-free by construction.** Both translation sessions keep running. Both
  voices are held (their audio waits in memory) while the audio session changes category, the
  audio graph restarts with in-flight audio re-queued, and the voices are then released per the new
  mode. This has been run on the simulator (`auto` resolving to `speakerTurns`); a live change of
  earbuds can only be exercised on a device.

**Bud detection: research.** Checked against the iOS 27.2 SDK headers:

- There is **no public API** for whether earbuds are in the ears or how many: no in-ear or
  ear-detection symbol in any framework.
- Earbuds present or not comes from the audio route (`AVAudioSession.routeChangeNotification`).
  - With Automatic Ear Detection on, taking both buds out should move the route off them. Verify
    on the device (step 9 of the procedure below).
  - With the setting off, connected buds stay on the route whether worn or not. `auto` then
    assumes they are worn; that cannot be detected.
  - While the engine itself forces the loudspeaker, the earbuds are still seen as an available
    Bluetooth input, so the override is not mistaken for "buds removed".
- **Head tracking (`CMHeadphoneMotionManager`, iOS 14+).** The owner's **AirPods 4 (H2) support it**.
  - Motion is delivered only while a bud is worn, and `CMDeviceMotion.sensorLocation` names the ear
    (`headphoneLeft` / `headphoneRight`) of the bud supplying it.
  - Ting uses this as positive proof that a bud is worn and in which ear: `isHeadMotionActive`,
    `budSide`, and "(head tracking: an AirPod is in your right ear)" added to `modeReason`.
  - It **does not give the count**: with two buds in, motion still comes from one of them. A side
    switch only means the supplying bud was removed.
  - It needs Motion access (`NSMotionUsageDescription` is in Info.plist). The engine never prompts
    by itself; the UI calls `requestHeadMotionAccess()` at a calm moment, for example in onboarding.
  - Expected for the owner's single AirPods 4 bud: `isHeadMotionActive: true`, `budSide` = the ear
    it is in, `budsInEar: unknown`, mode `earsAndSpeaker` (the right guess for one bud). Unverified;
    see the device procedure.
- Remote-command pause/play from ear detection only reaches the "Now Playing" app, which Ting is
  not while recording, so it is not used.
- **Android:** earbuds present or not from `AudioManager` output devices, followed with
  `AudioDeviceCallback`. Android exposes no in-ear or count signal, so `budsInEar` is `unknown` and
  `requestHeadMotionAccess()` resolves `false`.

### `speakerTurns`: no earbuds

- Both translations come from the loudspeaker (`overrideOutputAudioPort(.speaker)`, not the quiet
  receiver), one at a time, and never while someone is talking. Captions stay live.
- A turn ends after **1.0 s** without speech on the microphone (`TurnTaking`). The phone's own
  playback is excluded by the echo gate.
  - Why 1.0 s: longer than most pauses inside a sentence (the voice detector's own hangover is
    600 ms), and short enough that the reply does not wait long.
  - If the speaker pauses and continues, anything not yet released keeps accumulating, so a
    paragraph is not cut in half by a short pause.
- The voice whose waiting speech is oldest plays first; the other waits for it to finish.
- Echo: while English plays, the ZH session hears silence, and while Chinese plays, the EN session
  hears silence. Captions of the phone's own speech are dropped.
- **Measured** (`SpeakerTurns.ios.harness.ts`, `clips/turns.wav`: four alternating sentences, 7 s
  apart, simulated echo on):
  - `auto` chose `speakerTurns` (`budsInEar: none`, not a guess).
  - All four sentences were translated correctly in both directions, in turn.
- **Limitation, measured**: with only 1.5 s between speakers (`clips/conversation.wav`), the next
  person started while the phone was still playing the previous translation. The echo gate then
  silenced the session that needed their first words, giving "You cook, what do you want to eat?"
  for "你好，今天晚上我们一起做饭吧，你想吃什么？".
  - Turn-by-turn means letting the phone finish. The phone cannot tell a person from its own voice
    while it is playing, without echo cancellation (only on some 2024+ iPhones).

### `earsAndSpeaker`: three tiers, chosen at runtime

| `speakerTier` | when | what plays |
|---|---|---|
| `simultaneous` | iOS 26.2+ and the dual route opened both a speaker port and an earbud port (checked in `currentRoute.outputs`); on Android, both AudioTracks were routed where asked | EN in the earbud and ZH from the speaker, at the same moment |
| `switching` | an earbud is connected but both outputs could not be opened together (iOS older than 26.2, or the phone refused the dual route) | one output at a time; it follows whichever translation has speech (§4.2) |
| `unavailable` | no earbud, or the phone refused to switch to its speaker twice | one output only. `speakerTierDetail` says why, for example "No earbud connected: Chinese plays from the phone speaker; English is captions only" |
| `off` | another mode was requested | — |

In `earsAndSpeaker`, a single AirPod is **not** a route problem: the EN voice writes the same audio to
every channel of the earbud. In `switching` and `unavailable` with no earbud, the engine forces the
**loudspeaker** with `overrideOutputAudioPort(.speaker)`. Without that, `.playAndRecord` would play
through the quiet earpiece receiver.

`switching` is implemented on iOS. On Android the two-track route is tried; if the phone refuses it,
the engine goes straight to `unavailable`, with English in the earbud and Chinese as captions.

#### 4.1 Simultaneous: what Apple allows

From the iOS 27.2 SDK headers (`AVFAudio.framework/Headers/AVAudioSessionTypes.h`), with the
online version at https://developer.apple.com/documentation/avfaudio/avaudiosession/category-swift.struct/multiroute.

- `AVAudioSessionCategoryMultiRoute`: "Eligible outputs consist of the following:
  AVAudioSessionPortUSBAudio, AVAudioSessionPortLineOut, AVAudioSessionPortHeadphones,
  AVAudioSessionPortHDMI, and AVAudioSessionPortBuiltInSpeaker. Note that
  AVAudioSessionPortBuiltInSpeaker is only allowed to be used when there are no other eligible
  outputs connected." **Bluetooth A2DP is not eligible, so multi-route cannot use the AirPods' A2DP
  port at all.**
- `AVAudioSessionModeDualRoute` (iOS 26.2): "A mode that provides simultaneous use of the built-in
  microphone/speaker and a secondary audio device that supports input and output. This mode can
  only be used with the AVAudioSessionCategoryMultiRoute category. It additionally requires you to
  set the allowBluetoothHFP option. … The primary audio route is always the built-in
  microphone/speaker. The supported secondary route types are … HeadsetMic, Headphones,
  BluetoothLE, and BluetoothHFP. … The hardware volume controls adjusts the volume for both
  primary and secondary routes."

So the simultaneous tier is `.multiRoute` + `.dualRoute` + `[.allowBluetoothHFP]`.

- The AirPod runs in HFP: mono, narrower band than A2DP. That is fine for one bud carrying English.
- The speaker is the primary route, so it is the loudspeaker and not the receiver. The session
  mode is not `.voiceChat`, so nothing ducks it.
- The I/O unit's channels are the ports' channels in route order. `OutputPlan` gives the EN voice
  the earbud's channels and the ZH voice the speaker's, through a discrete N-channel layout.

#### 4.2 Switching: one output, following the speech

`.playAndRecord` + `.allowBluetoothA2DP`; the earbud is the default output. `OutputSwitcher`,
unit-tested in `tests/swift`, decides:

- The output stays with the voice that is playing while it has speech playing or waiting, plus a
  400 ms hangover so a pause inside a sentence does not flip it.
- When that voice is idle and the other one has speech waiting, the engine calls
  `overrideOutputAudioPort(.speaker)` (or `.none` to go back) and waits for the route change.
  - The switch is confirmed only when `currentRoute.outputs` shows the new output.
  - It is given up after 1.5 s, and the output goes back to the voice that had it.
  - Two refusals in a row move to the `unavailable` tier.
- **Nothing is dropped across a switch.** The waiting voice is *held*: its translated audio stays in
  the voice's own memory, not on the player, so neither the switch nor an audio-engine restart can
  discard it. It is released only once the new output is confirmed.
  - A held backlog drains through the jitter buffer: silent pauses beyond the cushion are dropped,
    and speech above 600 ms of backlog plays up to 1.25× faster.
  - Audio already on the player during an engine restart is re-queued from the start of its chunk,
    not lost. `PlaybackStats.requeuedOnRestartMs` counts it, so up to that much may be heard twice.
- **Rule when both have speech at once: first come, first served.** The voice that is playing
  finishes its speech; the other waits, then catches up faster.
  - Why: interrupting mid-sentence costs two switches and leaves both listeners with half a
    sentence.
  - The two directions rarely overlap: when the owner speaks English, only the ZH session has
    speech; when the roommate speaks Chinese, only the EN session does.
- Added lag per switch is the switch time (`AudioRouteInfo.routeSwitchMs`, and the worst in
  `PlaybackStats.routeSwitchMsMax`) plus the 400 ms hangover when the other voice was speaking.
  The simulator has no second output, so **switch time is unmeasured**. It is logged
  ("output switched to speaker in N ms") and must be read off a device.

### Echo in `earsAndSpeaker`

The phone's microphone hears the Chinese it plays from the loudspeaker. Without handling, the EN
session translates it back into the owner's ear. Voice processing is not used: it would force HFP
and process the speech Gemini needs to hear.

- **Gemini's own echo handling does not cover this.** The model card's "improved speaker echo
  handling" helps a session ignore *its own* translated audio; here the EN session hears the *ZH
  session's* audio. The measurement below confirms it.
- `prefersEchoCancelledInput` is turned on where `isEchoCancelledInputAvailable` is true. Apple
  says "certain 2024 or later iPhone models", so probably not an iPhone 14.
  `AudioRouteInfo.isEchoCancelledInput` reports it.
- **Echo gate.** The engine knows exactly when it plays speech from the speaker: the voiced span of
  every scheduled chunk, plus output latency (in `switching`, the released backlog's span).
  `EchoGate` records those windows.
  - While a window plus a 300 ms tail overlaps a microphone chunk, the **EN session receives
    silence** instead.
  - The **ZH session keeps the real audio**, so the owner can keep talking. Its translation of the
    owner continues, and its echo of Chinese stays silent, because Chinese is already its target.
  - Chinese source captions arriving within 2.3 s of speaker playback are dropped (they are the
    echo).
  - Microphone voice-onsets inside a window do not start utterances.
  - Cost: if the roommate talks over the phone's own Chinese, that overlap is not translated.

**Measured** on the simulator with `Modules/LiveInterpreter/tests/harness/EchoGate.ios.harness.ts`:
- The input is English only (`clips/english.wav`, 37 s), so the EN session should stay silent; any
  English translation from it is echo coming back.
- The debug echo simulator (`TingSimulateEchoGain 0.5`) mixes what the "loudspeaker" plays into the
  replayed microphone at −6 dB, 30 ms late.
- `earsAndSpeaker` was requested. The simulator has no earbud, so the tier is `unavailable` with
  Chinese on the speaker.

| run | English re-translations of the phone's own Chinese | Chinese "source" captions of the echo |
|---|---|---|
| gate off | **10 events**, e.g. "morning. I bought milk and eggs to make a cake." | 7 |
| gate on (timing only) | 0 | 4 (fragments arriving up to ~3 s after playback) |
| **gate on (timing + text match, shipped)** | **0** | **0** |

The text match: a source fragment of 2 or more characters that appears inside what the speaker played in
the last 8 s is echo (`EchoText`).

While the speaker plays, the on-device voice detector is **frozen**. Feeding it the echo merged
separate sentences; feeding it silence split the owner's ongoing sentence mid-word. An utterance
then ends when its captions stop for 3 s.

Seen once in four echo runs: the ZH session repeated its own sentence three times
("我今天早上买了牛奶和鸡蛋。…") while hearing its own Chinese at −6 dB. That is Gemini's
same-session echo handling under a very loud echo. Gating the ZH session would cut off the owner's
English, which is still being spoken while the Chinese plays, so it is not gated. **Check this on the
device**; a real room's echo level is unknown.

### `splitEars` (second priority)

`.playAndRecord` + `.allowBluetoothA2DP`. The EN voice goes to the owner's channel and the ZH voice
to the other channel of the A2DP stereo route; Mono Audio and HFP are reported as warnings. With no
stereo earbuds (phone speaker, or a route reporting one channel) both languages play everywhere and
the warning is `notHeadphones` or `monoOutput`. The iOS simulator's only output is "Speaker", so it
**cannot show the left/right split**.

### On-device test procedure: `auto` with one AirPods 4 bud (iPhone 14)

Only the owner's phone can prove this mode. Use a debug build with a valid key in Settings, Xcode
connected, and the console filtered to subsystem `com.example.ting`. Read the route fields either from
the console lines or from `getRoute()`.

1. **Setup.**
   - On the iPhone, open Settings → General → About and note the iOS version. On 26.2 or later the
     expected tier is `simultaneous`; earlier versions should give `switching`.
   - Check whether Automatic Ear Detection is on: Settings → [AirPods] → Automatic Ear Detection.
   - Set the phone volume to about 75 %. Turn Mono Audio off (Settings → Accessibility → Audio &
     Visual).
   - Lay the phone on a table between you and the roommate, speaker facing them.
2. **Motion access.** Trigger `requestHeadMotionAccess()` (in onboarding, or temporarily from a debug
   button) and allow it.
3. **No AirPod.** With the AirPod in its case, tap the listen control.
   - Expect `activeMode: speakerTurns`, `budsInEar: none`.
   - Say an English sentence and stop. About 1 s after you stop (plus the remaining translation
     time), the Chinese plays from the loudspeaker. Nothing plays while you are talking.
   - The roommate answers in Mandarin after the phone has finished. The English plays from the
     loudspeaker after they stop.
4. **One AirPod in.** Put the single bud in your ear while still listening. Expect:
   - the console line "output mode speakerTurns → earsAndSpeaker";
   - `budsInEar: unknown`, `isModeGuess: true`;
   - `isHeadMotionActive: true`, `budSide` = the ear the bud is in, with the reason ending in
     "(head tracking: an AirPod is in your … ear)";
   - `speakerTier` `simultaneous` or `switching`, `warning: none`;
   - no Gemini reconnect lines (the sessions must not restart).
   Write down all of these values; they are the first real reading of what a single AirPods 4 bud
   reports.
5. **Chinese → English in the AirPod.** The roommate says "你好，今天晚上我们一起做饭吧，你想吃什么？"
   (or play `tools/live-probe/clips/zh-short.wav` from another phone at speaking volume).
   - Expect: English in **your AirPod**, starting 2–3 s after they start, while they are still
     talking, and **nothing from the phone speaker**.
6. **English → Chinese from the speaker.** You say "Sure, I can cook tonight. How about noodles
   with some vegetables?"
   - Expect: Chinese from the **loudspeaker**, loud across the room, and **not in your AirPod**.
   - In `switching`, note "output switched to speaker in N ms".
7. **Echo.** During step 6, listen in the AirPod. You should hear no English re-translation of the
   phone's Chinese. On screen, no new Chinese "source" line should appear for the phone's own
   playback. Listen too for the Chinese repeating itself (the risk noted in §4).
8. **Back-and-forth and talk-over.** Alternate five sentences each, then start a second English
   sentence while the Chinese is still playing.
   - Count the switches (in `switching`) and listen for clipped first words; there should be none.
   - Your second sentence should still come out in Chinese.
9. **Ear detection.**
   - Take the bud out and hold it in your hand (not in the case). Expect the route to leave the
     AirPod and the mode to return to `speakerTurns`, with `isHeadMotionActive: false`. If the route
     stays on the AirPod, record that: it means Automatic Ear Detection is off, or AirPods 4 behave
     differently.
   - Put the bud back in. Expect `earsAndSpeaker` again.
10. **One-tap correction.** Call `setOutputMode('splitEars')`.
    - Expect `budsInEar: two`, `isModeGuess: false`, and English in the bud's channel only.
    - Call `setOutputMode('auto')` and expect the guess back.
    - Nothing should be dropped or restarted at either change.
11. **Speed page.** Open Settings › Latency and write down:
    - the big figure (median lag) and "Slowest 5%";
    - the three stages;
    - "Gaps in the audio".
    Expected on Wi-Fi: lag 2–3 s, "Audio to your ear" about 0.4 s plus Bluetooth, and gaps close to
    0 per min.
12. **Report.** Send the coordinator:
    - the route events (all fields);
    - the Latency page values;
    - `getLatencySummary().playback`;
    - the console lines;
    - what was heard where at steps 3–10.

The Latency page does not yet show the mode, tier, bud fields or switch figures. The coordinator may
want the screen builders to add `activeMode`, `modeReason`, `isModeGuess` (with the one-tap
correction), `speakerTier` / `speakerTierDetail` and `playback.routeSwitches` / `routeSwitchMsMax`.

## 4b. Input audio: which microphone

**Ting always listens with the phone's built-in microphone, in every mode.** Ways this was
verified:

- The session prefers `.builtInMic` (`setPreferredInput`).
- Bluetooth input is never requested: `.allowBluetoothA2DP` only, except in the dual-route tier,
  where Apple's dual route itself defines "the primary audio route is always the built-in
  microphone/speaker".
- Voice processing is never enabled.

Why not the AirPods microphone:

1. **It switches the AirPods to the call profile (HFP).** Output becomes mono and narrower-band,
   which breaks the two-language split (`splitEars`) and degrades the translated voice.
2. **AirPods microphones are tuned to the wearer.** Beamforming and noise suppression aim at the
   owner's mouth and push down other voices, but the roommate is the person Ting most needs to hear.
3. Input is one route at a time on iOS: the multi-route header says "Input is limited to the
   last-in input port". So taking the owner's voice from the AirPod means not hearing the room
   through the phone.

Practical consequence: **the phone should sit out in the room**, on a table between the two people,
microphone uncovered, not in a pocket or bag. A pocket muffles the roommate, and the owner's voice
loses its high frequencies.

**Could the AirPod microphone ever help, for the owner's AirPods 4 (H2) specifically?**

- **High-quality Bluetooth recording** (`AVAudioSessionCategoryOptionBluetoothHighQualityRecording`,
  iOS 26). AirPods 4 are in the supported group. The SDK header says it "will enable full-bandwidth
  audio in both input & output directions, if the Bluetooth route supports it (e.g. certain
  AirPods models). It is currently compatible only with mode Default."
  - So output stays full-bandwidth while recording. The header **does not say whether output stays
    stereo**; that would need a device test.
  - The same header warns: "This option may increase input latency when enabled and is therefore
    not recommended for real-time communication usage." Ting's first priority is latency.
  - It is a single input: it would replace the phone microphone, losing the roommate. **Not a
    better option for Ting.**
- **Dual route (iOS 26.2)**: "simultaneous use of the built-in microphone/speaker and a secondary
  audio device that supports input and output".
  - Ting already uses this mode for `earsAndSpeaker`, with the AirPod in HFP. In that tier the
    AirPod microphone is open anyway, and HFP's 16 kHz wideband speech matches what Gemini takes as
    input (16 kHz).
  - If the dual route delivers **both** microphones at once (to be checked on the device: count the
    entries in `currentRoute.inputs` and the input node's channels), Ting could take the owner's
    voice from the AirPod (close-talk, clean) and the roommate from the phone.
  - The two streams would go to the two sessions, or be mixed with the owner's channel attenuated
    while the roommate talks.
  - The `farFieldInput` option (iOS 26.2, dual route) is worth testing for the same reason.
  - Needs: a device test of the dual-route inputs with AirPods 4, then per-channel capture in
    `AudioGraph` and a mixing rule. **Not built**; this is the one plausible improvement found.

## 5. Native module API (`app-liveinterpreter`)

Spec: `Modules/LiveInterpreter/src/LiveInterpreter.nitro.ts`; types are in `src/types/`.

| member | what it does |
|---|---|
| `new LiveInterpreter()` | creates the engine |
| `state: LiveState` | `idle`, `connecting`, `listening`, `reconnecting` or `error` |
| `start(config)` | opens both sessions, then the mic. Resolves when listening or in error; runtime failures arrive as state events |
| `startFromFile(path, config)` | the same pipeline fed from a 16-bit WAV in real time (the testing input) |
| `stop()` | stops audio and closes both sessions |
| `requestMicrophonePermission()` | shows the system prompt if needed |
| `requestHeadMotionAccess()` | asks for Motion access, used only to confirm a worn AirPod and its ear (iOS); `false` on Android |
| `setOutputMode(mode)` | changes the output mode live; a manual choice overrides `auto` until earbuds connect or disconnect |
| `saveClip(utteranceId)` | path to a 16 kHz mono WAV of the utterance's microphone audio (200 ms before to 300 ms after; last ~2 minutes buffered; needs `enableClipSaving`) |
| `getLatencySummary()` | p50/p95 per stage (capture, model, playout, lag) over the last 50 utterances, plus `playback` health |
| `getRoute()` | output kind and name, stereo, Mono Audio, output latency, warning, active mode, echo-cancelled input, `speakerTier`, `speakerTierDetail`, `routeSwitchMs`, `budsInEar`, `budsConfidence`, `requestedMode`, `isModeGuess`, `modeReason`, `budSide`, `isHeadMotionActive` |
| `addOnStateListener` | `{state, issue, detail, timestampMs}`. `issue` is `none`, `noKey`, `microphonePermission`, `network`, `keyRejected`, `audioRoute`, `audioDevice` or `server` |
| `addOnTranscriptListener` | `{utteranceId, role: source/translation, session, language, text (full text so far), isFinal, timestampMs, speechStartMs}` |
| `addOnLevelListener` | about 15 Hz: `{inputLevel, isSpeechDetected, isOwnerEarPlaying, isOtherEarPlaying}` |
| `addOnTimingListener` | per translated utterance: speech start, first chunk sent, first translation received, first translation heard, `lagMs` |
| `addOnRouteListener` | `AudioRouteInfo` on start, on route changes and on fallbacks |

`LiveConfig`: `apiKey`, `ownerEar` (used by `splitEars`), `ownerLanguage` (`en`), `otherLanguage` (`zh-Hans`), `ownerGain`,
`otherGain`, `outputMode`, `enableClipSaving`, `chunkMs`. The API key is passed in from JS, used
only in the socket URL, and never logged.

All timestamps are monotonic milliseconds on one clock: iOS uptime (`systemUptime`, the same base
as `AVAudioTime` host time); Android `elapsedRealtimeNanos`.

## 6. The JS interface (`src/live`)

```ts
import { createLiveEngine, DEFAULT_LIVE_CONFIG, type LiveEngine, type LiveEvent } from '../live'

const engine: LiveEngine = createLiveEngine(apiKey) // DemoLiveEngine when the key is empty
const unsubscribe = engine.subscribe((event: LiveEvent) => {
  // event.type: 'state' | 'transcript' | 'level' | 'timing' | 'route'
})
await engine.start({ ...DEFAULT_LIVE_CONFIG, apiKey })
```

- `LiveEngine` is the one interface both engines satisfy. Its members are `kind` (`native` or
  `demo`), `start`, `stop`, `subscribe`, `saveClip`, `getLatencySummary`, `getRoute` and
  `requestMicrophonePermission`.
- `NativeLiveEngine` wraps the module and also has `startFromFile`.
- `DemoLiveEngine` replays a scripted bilingual conversation. The texts and translations are real
  Gemini output from the probe, and the timing is the measured timeline: captions about 1.3 s in,
  translation text about 1.6 s, voice heard about 2.2 s, finals 1.5 s and 2.5 s after the speaker stops.
  - It emits every event type, with levels at 15 Hz.
  - Options: `{ timeScale, loop }`.
  - `saveClip` rejects, because the demo has no recorded audio.
  - `createLiveEngine` returns it when no key is set (the "demo" state).
- `DEFAULT_LIVE_CONFIG`: `auto`, left ear (used by `splitEars`), `en`/`zh-Hans`, gains 1, clip
  saving on, 40 ms.
- `LiveEngine.setOutputMode?(mode)` is optional on the interface: both engines implement it, and
  existing fakes still type-check.

## 7. Platform notes

**iOS** (`Modules/LiveInterpreter/ios`):

- One `AVAudioEngine`. The input node feeds an `AVAudioSinkNode`; the real-time thread only copies
  into a lock-protected ring. A worker thread low-passes and resamples to 16 kHz
  (`StreamResampler`, which keeps its state across buffers).
- Each language has one `AVAudioPlayerNode` → `AVAudioUnitTimePitch` (bypassed at 1×) → main mixer.
- Route changes, interruptions, media-services resets and `AVAudioEngineConfigurationChange`
  rebuild the graph. Mono Audio is observed through `UIAccessibility`.
- `Info.plist` has `NSMicrophoneUsageDescription` and `UIBackgroundModes: audio`, so listening
  continues with the screen locked.

**Android** (`Modules/LiveInterpreter/android`):

- `AudioRecord` at 16 kHz uses the `UNPROCESSED` source where supported, otherwise
  `VOICE_RECOGNITION` (no AEC or noise suppression).
- Each language has one stereo `AudioTrack`; time-stretch uses `PlaybackParams` with pitch kept.
- The WebSocket client is OkHttp 4.12 (`android/build.gradle`).
- `LiveListeningService` is a microphone foreground service. The manifest declares `RECORD_AUDIO`,
  `MODIFY_AUDIO_SETTINGS`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MICROPHONE` and
  `POST_NOTIFICATIONS`.
- Android exposes no output latency; the engine assumes 200 ms for Bluetooth and 30 ms otherwise.
- The debug audio recorder is iOS-only.

## 8. Tools and tests

| command | what it checks |
|---|---|
| `sh tools/live-probe/make-clips.sh` | makes the test speech (macOS `say`, 16 kHz WAV) and the `conversation` and `long` clips |
| `GEMINI_API_KEY=… bun tools/live-probe/probe.ts [--chunk-ms 40] clip.wav …` | two live sessions, real-time streaming. Prints per-clip lag, texts, gaps and the jitter buffer needed; writes `results/*.json`, `.txt` and the raw WAVs. Without a key it exits 2 with a message |
| `bun tools/live-probe/replay-policy.ts` | playback policies over the recorded timelines (the table in §3) |
| `bun tools/live-probe/analyse-wav.ts file.wav …` | holes, abrupt cuts, clicks and repeats per channel |
| `bun test tools/live-probe/tests` | PCM framing, resampling, levels, stereo routing and mixing, protocol shapes, playback policy, stats, and the demo engine timeline |
| `sh Modules/LiveInterpreter/tests/swift/run.sh` | the Swift core compiled with `swiftc` on macOS: resampler (chunk-edge continuity, anti-aliasing), chunker, routing, jitter buffer, stats, backoff, ring buffer, WAV, VAD, protocol, utterance tracker, output plan, echo gate, script detection |
| `GEMINI_API_KEY=… CLIP=long bun tools/live-probe/harness-server.ts` with `bun run nitro-ui test --platform ios --device <udid> LiveInterpreter` | the module inside the app on the simulator: loads, `noKey` error, then `startFromFile` through both live sessions with results posted back. The server serves the key and clip path on 127.0.0.1 only |
| the same with `CLIP=english` and `EchoGate`; set `TingSimulateEchoGain` (and `TingDisableEchoGate` for the control) | echo handling in `earsAndSpeaker` (§4) |
| the same with `CLIP=turns` and `SpeakerTurns` | `auto` without earbuds → `speakerTurns` |

## 9. Known limits

- `earsAndSpeaker` on a real phone (tier chosen, switch time, speaker loudness, echo with a real
  room), the left/right split, AirPods latency and screen-locked listening are untested on a device.
  The simulator cannot show them; §4 has the procedure.
- The Android engine compiles (`bun run android --build-only`: BUILD SUCCESSFUL) but has not been
  run; there was no emulator or device session.
- Bud count: no public API on iOS or Android. `auto` guesses one bud when earbuds are connected and
  says so (`isModeGuess`).
- `speakerTurns` needs people to let the phone finish (§4).
- About 1.4 holes per minute of ≥ 400 ms remain where the interpreter pauses mid-word. That is
  model behaviour.
- Under heavy CPU load, the engine's underrun counter can miss a hole; the WAV analyser does not.
- Source-language detection is unreliable on synthetic voices (Vietnamese and Japanese
  mishearings). Script-based selection hides it whenever one session gets it right.
