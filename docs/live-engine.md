# Live engine

The live engine listens, sends the speech to Gemini 4 Live Translate, and plays the English
translation in the owner's ear and the Chinese translation in the other ear (or from the phone's
loudspeaker, the default). Audio never passes through JavaScript: capture, both WebSockets, playback and
timing run in the native module `Modules/LiveInterpreter` (Swift on iOS, Kotlin on Android).
JavaScript receives small events only.

```
mic ─▶ 16 kHz PCM ─▶ 40 ms chunks ─┬─▶ session EN (target en)      ─▶ jitter buffer ─▶ owner ear
                                   └─▶ session ZH (target zh-Hans) ─▶ jitter buffer ─▶ other ear / loudspeaker
            │                                │ transcripts      ▲ voice guard: hold / drop / play (4d)
            └─ voice activity ─▶ utterance tracker ─▶ events to JS (state, transcript, level, timing, route, reaction)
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

### Source and translation events: the contract (ENGINE-LEVELS)

Measured again with the real key on 2026-12-07 (`probe.ts` on `zh-short`, `en-short`, `zh-male`,
`en-male`, and 36 short-word trials): **both sessions' input transcripts are the speech as said, never
a translation**. The EN session's input for English speech is that English (`"Hey, did you finish…"`
is the English line itself). What goes wrong is mishearing: Mandarin (the male `say` voice) came back as
Vietnamese (`vi`) in the EN session and Japanese with kanji (`ja`) in the ZH session; a short English
"Sure." (male voice) came back as `そう` (3 of 3), and the EN session then "translated" it into English
("Right"). Before this unit, such an utterance was shown with the misheard text and its `vi`/`ja` label,
which the app reads as "not Chinese", so a roommate's Chinese could land on the owner's side; and both
sessions' output could be concatenated into one translation.

What the engine now guarantees (`SpokenLanguage`, `Utterance`, `UtteranceTracker`; Swift and Kotlin):

| Event | Guarantee |
|---|---|
| source, `language` | the **spoken** language: `en`, or for Chinese `zh-Hans` / `zh-Hant` (the session's label when it agrees) or `zh`. Never another language's label. Decided from the text in Ting's scripts: Han characters against English words, by units, over both sessions' clean texts (a Chinese sentence with "Costco" is Chinese; "Can you pass the 酱油, please?" is English) |
| source, `text` | the speech as said, in its own script, from one session (the one targeting the spoken language unless another is clearly more complete). **Text heard as another language (kana, Vietnamese letters) is never sent**: such an utterance has no source event, only its translation |
| source, `segments` | the text by script, joined equal to `text` (unchanged) |
| source, count | one stream per utterance (`utteranceId`); `session` names the session whose transcript was chosen and must not be used to pick a side |
| translation, `language` | always the session's target (`en` or `zh-Hans`), the language it is a translation **into**; equals `session` |
| translation, text | one session per utterance, into the language not spoken. A piece in the spoken language (a read-back) is dropped, and so is a second session's piece once one is kept; a translation taken before the spoken language was known, in that language, is cleared when it becomes known |
| translation, usable | phonetic symbols are removed; a translation with no word in its target's script ("ə.", "OK" for Chinese) is not sent at all, and the source stands alone |
| spoken language when no session heard Ting's scripts | a guess, used only to route the translation: Han characters or Vietnamese letters mean Chinese (Mandarin misheard), kana alone means English (a short English word misheard) |
| voice | the audio after a translation piece that was not kept (read-back, unusable) is dropped until a usable piece arrives, for at most 1.5 s (`VoiceGuard.translation`) |

**Measured on the simulator** with `Sides.ios.harness.ts` (real key, `CLIP=sides`: Chinese, English,
the male Mandarin voice, "Sure.", 好, "Yes.", a male English line, 不是), 2026-12-07: 8 of 8 utterances on
the right side, every source labelled with the spoken language and written in its script, every
translation labelled with its target and written in it, 0 problems:

| Part | Source (language) | Translation (language) |
|---|---|---|
| zh-short | 你好，今天晚上我们一起做饭吧，你想吃什么？ (zh-Hans) | Hello, tonight we're going to cook together. What do you want to eat? (en) |
| en-short | Hey, did you finish the groceries? I bought milk and eggs this morning. (en) | 嘿，你买完菜了吗？我今天早上买了牛奶和鸡蛋。 (zh-Hans) |
| zh-male | 好啊，我下班以后去超市买菜，大概七点到家。 (zh-Hans) | Hao, after work, go to the supermarket, let the ladies in. (en) |
| short-en-sure | Sure. (en) | 当然。 (zh-Hans) |
| short-zh-hao | 好， (zh-Hans) | Hello, (en) |
| short-en-yes | Yes. (en) | 是的。 (zh-Hans) |
| en-male | Sure, I can cook tonight. How about noodles with some vegetables? (en) | 当然，我可以今晚做饭。来碗面条配点蔬菜怎么样？ (zh-Hans) |
| short-zh-bushi | 不是。 (zh-Hant) | No. (en) |

In that run the service heard the male Mandarin voice correctly, so the mishearing path was exercised
by the unit tests (`tests/swift`, the measured `vi`/`ja` and `そう` transcripts), not on the simulator.

### Very short utterances

`sh tools/live-probe/short-clips.sh` makes 12 one-word clips (Yes, No, Okay, Yeah, Sure, Thanks;
好, 对, 不是, 行, 嗯, 谢谢). Three probe runs (36 trials, both directions), 2026-12-07:

- **Garbage translations: 0 of 36.** No lone phonetic symbol; the "Yes." → "ə." seen in a real-key
  replay did not reproduce with these voices. Every translation was a sensible word ("Yes." → 是的。,
  好 → "Okay.", 嗯 → "Yeah." / "Hmm.", 对 → "Right." / "Yes.").
- **Missed: 6 of 36** trials had no input transcript from the EN session (No ×3, 嗯, Okay, Sure); the
  ZH session had it each time.
- **Misheard: "Sure." (male voice) as `そう` 3 of 3**, with the EN session voicing "Right" / "That's
  right." back to the English speaker. Now: spoken English (kana guess), the EN output is a read-back,
  dropped with its voice; the Chinese 是的。 is kept.
- The guard for garbage is in place regardless (above).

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

### Looking for savings again (ENGINE-2)

The lag is speech start → its chunk sent (about 40 ms) + network and model (about 1.3 s) + the
playback cushion (400 ms) + output latency. Only the first and third are Ting's.

**The cushion.** `tools/live-probe/replay-policy.ts` was re-run over everything recorded so far:
46 session streams, 24.5 minutes of Gemini audio, 30.7 late chunks a minute. "Cuts" are holes
under 400 ms that interrupt a word (the stutter the owner heard); holes of 400 ms or more are the
model pausing.

| policy | cuts per min | holes ≥ 400 ms per min | added delay p50 / p95 |
|---|---|---|---|
| fixed 160 ms | 1.39 | 1.06 | 161 / 388 ms |
| fixed 300 ms | 1.55 | 1.18 | 300 / 475 ms |
| fixed 350 ms | 0.61 | 1.35 | 349 / 554 ms |
| **fixed 400 ms (kept)** | **0.00** | 1.51 | **399 / 603 ms** |
| adaptive 350 → 600 | 0.04 | 1.63 | 425 / 719 ms |
| start 150, play at 0.9× while under 350 queued | 1.02 | 0.53 | 344 / 483 ms |
| start 200, 0.9× under 400 | 0.90 | 0.53 | 393 / 531 ms |
| start 250, 0.9× under 400 | 0.69 | 0.61 | 410 / 553 ms |
| start 100, 0.85× under 400 | 0.98 | 0.33 | 411 / 552 ms |

Starting lower and letting the queue build by playing slightly slow (pitch kept) brings the stutter
back (0.7–1.0 cuts a minute) for at most 55 ms at the median, and it is no faster at the 95th
percentile once the slow-down is counted. Every cushion under 400 ms cuts words. **The cushion stays
at 400 ms**; the slow-down variant was not kept.

**Chunk size.** The first sweep (20, 40, 100 ms) found no difference beyond the model's own spread
(1.6–4 s). Going from 40 to 20 ms would send the first speech 20 ms sooner on average, which is
below what that spread lets a measurement show; it was not changed.

**Session setup and pre-warming.** Both sessions were ready 219–230 ms after the sockets opened in
every run today (TLS open about 130 ms, `setupComplete` about 90 ms later). That is paid once per
start, not per sentence, and audio already starts only after both are ready. Nothing to gain per
utterance; not changed.

**The new guard's cost.** `VoiceGuard` adds nothing to normal speech: it only holds the voice of a
possible reaction, and a real short answer waits at most until it is decided (0 ms after a question;
without one, 519 ms in the offline replay and 40 ms on the simulator; 4d).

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

## 4c. Mixed languages (E1, E4)

Measured on 2026-12-07 with `tools/live-probe/mixed-clips.ts` (macOS `say` voices: Tingting for
Mandarin, Samantha and Reed for English, composed into one stream) and `tools/live-probe/timeline.ts`,
which prints what each session returned over time. The clips and their part timings are in
`clips/mix-*.json` and `clips/ack-*.json`.

### What each session's input transcript holds

Both sessions transcribe **all** of the speech, **each language in its own script**, in pieces of
about one second that arrive within ~100 ms of each other. So nothing is lost by keeping one session's
text per utterance: that text already holds both languages.

| Said | Session EN's input | Session ZH's input |
|---|---|---|
| 明天去Costco，你要什么吗？ | `明天去` `Costco,你要` `什麼嗎?` (labelled zh-Hant) | `明天去` `Costco,你要` `什么吗?` |
| Can you pass the 酱油, please? | ` Can you pass` ` the` `醬油, please?` | ` Can you pass` ` the` `酱油, please?` |
| Amy说她明天早上七点的航班，从JFK起飞。 | `艾咪` `說他明天` `早上7點的` `航班,` `從` `JFK` `起飛。` | `艾米` `说他明天` … `JFK` `起飞。` |
| I bought some 饺子 for dinner tonight. | ` I bought` ` some 餃子 for` ` dinner tonight.` | ` I bought` ` some. for` ` dinner tonight.` (**dropped 饺子**) |
| 我刚下班， so tired, man. I just want to sleep. | `我` `剛下班,` ` so tired,` ` man. I just` ` want to sleep.` | the same in simplified |

- Language labels on the pieces are unreliable (the ZH session labelled `酱油, please?` as `en`); the
  **script** is the language. Digits follow the script next to them (`早上7点`, ` 100%,`).
- The EN session writes Chinese in Traditional characters about half the time. Conversion to
  Simplified belongs in `src/core` (CC-CEDICT); it is idempotent on Simplified text, so the core can
  always apply it.
- A name said in Chinese (Tingting saying "Amy") comes back in Chinese characters (艾米/艾咪), not Latin.

### What the engine now exposes (E1)

`TranscriptEvent.segments` (source events only): the shown text split into runs by script, each with
`language` (`zh` or `en`), `units` (Han characters or words) and when its first and last words arrived
(`startMs`, `endMs`). The segments joined equal `text`. Rules (`ScriptRuns.swift` / `.kt`): spaces and
punctuation join the run before them; digits join an adjacent Han character, otherwise they are
English. The per-utterance choice of session is unchanged; segments split the chosen text.

### What the translation sessions do with mixed speech (E4)

| Said | EN session (target en) | ZH session (target zh-Hans) |
|---|---|---|
| 明天去Costco，你要什么吗？ | translates: "Tomorrow I'm going to Costco, do you need anything?" | silent (correct) |
| Can you pass the 酱油, please? | **voices the whole sentence in English** ("Can you pass the soy sauce, please?") | translates: 你能把酱油递给我吗？ |
| Amy说她…从JFK起飞。 | translates, keeps "Amy" and "JFK" | silent |
| I bought some 饺子 for dinner tonight. | **voices it in English** ("I bought some dumplings for dinner tonight.") | translates but **drops the Chinese word**: 我买了一些。今晚晚餐吃的。 |
| 我刚下班， so tired, man… | translates the Chinese and **repeats the English** | **repeats the Chinese** and translates the English |

So E4 is real: an English sentence with one Chinese word is spoken back to the owner in English, and
a turn that switches language is partly read back to its speaker. The engine now drops this (the
repeat filter in 4d): in the replay of this run, the English read-backs ("Can you pass the",
"for dinner tonight.", "I just want to sleep.") and the Chinese read-back (我刚下班) were dropped
(4.5 s and 0.25 s of audio), and every real translation played.

### Two people at once

`mix-overlap`: a Chinese sentence with an English question (Reed, −2 dB) over its middle. **Both
sessions transcribed only the Chinese**; the English question was lost entirely. Overlapped speech
is not recoverable from the transcripts. The ZH session also read part of the Chinese back
(和水全…), which the repeat filter dropped.

## 4d. Not talking over the speaker: reactions and read-backs (E5)

Owner: "account for when the other person is just doing confirmations mid way through other persons
speach such as yeah, defiently, hunder prcent, agreed" and "theres infinite so its impossible to
account for all, app should be intelligent to just recognize any of them". There is no word list
anywhere in the engine: everything below is behaviour.

### What the model really does (probe, `ack-*` clips)

| Case | What came back |
|---|---|
| "oh no" / "hundred percent" in a short pause inside a Chinese paragraph (`ack-zh-para`) | Transcribed (`了。Oh no,`, ` 100%,可是我`). **ZH did not translate them.** EN passed "Oh no," and "100%," through inside its English stream, so the owner hears his own words in his ear. |
| "seriously?" said **over** the Chinese (−2 dB) | Not transcribed at all; nothing came back. |
| 对对对 in a pause inside an English paragraph (`ack-en-para`) | Transcribed by ZH only (EN dropped it); EN stayed silent; ZH passed 对对对 through in its Chinese stream. 嗯嗯 was heard as "Oh, no." (synthetic voice). |
| "yeah." / "no way." / "definitely." with 0.6–0.7 s pauses around them (`ack-zh-spaced`) | **Translated and voiced** by ZH (是的, 不可能, 当然) into the roommate's next sentence, 0.7–2.6 s after the reaction's text arrived. |
| 没错。 the same way in English (`ack-en-spaced`) | **Voiced** by EN ("That's right.") into the owner's next sentence. |
| After the first reaction, the rest of the turn | **The session that should stay silent starts reading the speaker back to them**: after "yeah." ZH said the roommate's next four Chinese sentences back from the phone's speaker (他说明天早上五点一定会来。…). The same in English after 没错 ("Could you let him in for me?"). |
| "yeah, but I think we should call him again…" (grows) | ZH translated it (是的，但我认为…): a turn. |
| "No." right after 你明天上午在家吗？ | EN read the question back plus "No."; ZH read the question back (你明天上午在家吗？) then 不在。 |

So two things talk over the speaker: a reaction translated in a pause, and a session reading the
speaker's own words back once the turn has mixed languages. The second is the larger by far (6.75 s of
read-back against 0.5 s of reaction translation in `ack-zh-spaced`).

### Signals (S1–S5) and the decision (`FloorTracker`)

The phone has one microphone, so a reaction said over someone is inside the same voice-activity
utterance. The unit is a **run**: consecutive input-transcript text in one script, per session (both
sessions are tracked and merged, because either can miss a reaction). A run in the other script than
the turn-holder's is classified; every time is when the text **arrived** (about 1 s after the words).

| Signal | How | Default (`LiveConfig.reaction`) |
|---|---|---|
| S1 other side | the run's script differs from the turn-holder's | |
| S2 short | `units` ≤ `maxEn` words / `maxZh` Han characters, and estimated speech (arrival span, or 300 ms a word / 220 ms a character) ≤ `maxSpeechMs` | 4, 4, 1200 ms |
| S3 inside | it arrived ≤ `gapMs` after the turn-holder's last words | 2500 ms (measured: "hundred percent" said 150 ms after the sentence arrived 2.05 s after it) |
| S4 holder goes on | the holder's next words arrive ≤ `resumeMs` after it | 1500 ms (pieces come about once a second) |
| S5 not an answer | the holder's text before it does not end in ?/？ or a final 吗/呢 | |
| clause end | the holder's text before it ends in punctuation; otherwise it is a word inside the speaker's own clause (`embedded`: Costco, JFK, 酱油, 饺子) | |
| silence | the microphone has been silent `silenceMs` since the run's words ended (arrival − 900 ms), and voice activity was not frozen by the speaker | 700 ms |

Decision: not short, not inside, or after a question → `turn`; mid-clause → `embedded`; holder went on
→ `reaction`; holder did not go on (next words late, `resumeMs` passed, or silence) → `turn`; else
`pending`. `reaction` and `turn` are final; `embedded` can still become a turn if the run grows.

### What the engine does with the voice (`VoiceGuard`)

- **Hold:** voiced translated audio of the voice that would translate a `pending` run (target language =
  the holder's) is kept in memory instead of played, unless that voice was already speaking (the end of
  an earlier translation is never cut). `reaction` → the held audio is dropped. `turn` or `embedded` →
  it is played at once, through the same jitter buffer. Never held longer than 3.5 s.
- **Late reaction:** a reaction can be decided before its translation arrives (the speaker went on
  quickly). The next burst (≤ 1.5 s) from that voice within 4 s, while the holder's language still holds
  the turn, is that translation and is dropped.
- **Read-back (`RepeatFilter`):** a session's output text that copies the input text of the last 4 s in
  its own target script (≥ 2 units) marks that voice as reading back; its audio is dropped while that
  language holds the turn, or at any time when the copy is ≥ 5 units. Any output piece that is not a copy
  ends it. Output text arrives 0.1–0.7 s before its audio, so the newest piece describes the audio
  arriving. The 4 s window comes from the measurement: copies arrived 0.4–3.3 s after the input they
  copy, and a phrase reused from 4.4 s earlier (我们应该, a real translation in `ack-turns`) was not a copy.
- `ReactionEvent` (one per run, re-sent on change) carries every signal, the decision, what happened to
  the voice (`none`, `held`, `dropped`, `released`) and how long it waited. `PlaybackStats` adds
  `reactionDroppedMs` and `repeatDroppedMs`.

### Measured offline on the recorded sessions

`Modules/LiveInterpreter/tests/swift/replay` feeds a probe run's real transcripts and audio arrivals
through the same Swift core, with voice activity from the clip's known timings. Every dropped chunk was
checked against the output text it belonged to.

| Clip | Reactions | Voice | Read-back dropped | Real short turns |
|---|---|---|---|---|
| `ack-zh-spaced` | yeah., No way., Definitely. → reaction | 是的 held 514 ms then dropped; 不可能 held 679 ms then dropped; 当然 dropped late (1.0 s) | 6.75 s (all copies of the roommate's Chinese) | "Sure, I will be home all morning." after a question → turn, 0 ms added |
| `ack-en-spaced` | 没错。 → reaction | "That's right." held 278 ms then dropped | 1.5 s ("Could you let him in for me?") | 可以，我明天上午都在家 after a question → turn, 0 ms added |
| `ack-zh-para` | Oh no, / 100%, → reaction | nothing was voiced to hold | 0 | — |
| `ack-en-para` | 對對對 → reaction | nothing was voiced to hold | 0 | — |
| `ack-turns` | — | — | 0.75 s (你明天上午 read back) | "yeah, but…" → turn (grew); "No." / 不在 / 好啊 after questions → turn, 0 ms added |
| `ack-short` | — | — | 2.0 s EN ("What time?" read back), 2.25 s ZH (几点？, 好的。) | "What time?" → turn by silence before its audio arrived, 0 ms; "Okay, sure." → held, released after **519 ms** |
| `mix-words` | Costco, 酱油, JFK, 饺子 → embedded | — | 4.5 s EN, 0.25 s ZH (E4 read-backs) | all real translations played |

**Added delay for a real short answer:** 0 ms when it follows a question (S5) or when the silence after
it is seen before its translation arrives; otherwise it waits until the silence rule decides, 519 ms in
the one case measured. Reactions decided as reactions never play.

### Measured on the simulator (the real engine, `Reactions.ios.harness.ts`)

`startFromFile` with the same clips, `splitEars`, 2026-12-07 (each run is a new set of live
sessions, so the model's output differs a little from the recorded run above).

| Clip | Run | Reactions → voice | `reactionDroppedMs` | `repeatDroppedMs` | Real short turns |
|---|---|---|---|---|---|
| `ack-zh-spaced` | guard on | Yeah → dropped; No way. → held 218 ms, dropped; Definitely. → dropped | 2000 | 0 (no read-back in this run) | "Sure, I will be home all morning." (after a question) → turn, not held |
| `ack-zh-spaced` | control (`GUARD_OFF=1`) | all three decided `reaction`, voice `none`: 是的, 绝不可能, 当然 all played | 0 | 0 | same |
| `ack-en-spaced` | guard on | 沒錯 → dropped | 1000 | 750 | 可以，我明天上午都在家 (after a question) → turn, not held |
| `ack-short` | guard on | — | 0 | 0 | "What time?" → turn, not held; "Okay, sure." → **held 40 ms, released**; 好的 → turn, not held |

Plain conversation (`CLIP=long`, the 80 s clip of §2, two runs): no reaction or read-back dropped
anything (0 ms and 0 ms), lag p50 / p95 2341 / 3350 ms and 1587 / 3078 ms, underruns 0.34 and 0 a
minute. That is within the model's spread of the earlier runs (1966–2130 / 2690–2817 ms).

**For the core:** the guard only drops audio. Translation **text** still contains what the model
read back (for example `我明天要去机场接我妈妈。几点？` in the Chinese stream of `ack-short`); the
engine does not edit transcripts.

**Not caught:** a reaction said over the speaker is not transcribed at all (nothing to decide, and
nothing came back in these runs); a misheard reaction in the holder's own script (嗯嗯 → "Oh, no.");
read-backs that paraphrase (你能帮我开一下门吗？ for 你能不能帮我开一下门？) or mishear (早上五点); EN passing the
owner's own "Oh no," through inside a running Chinese→English translation (cutting it would cut the
translation around it).

## 4e. Words Ting plays aloud (Platform's speech player)

The Platform module posts `TingPlatformPlayback` (iOS `NotificationCenter`; Android
`PlaybackNotice.add`) with `active`, `startMs`, `endMs` and `audibleToMicrophone` (docs/platform.md).
The engine listens for the whole listening run:

- `active: true` and audible to the microphone: the window `startMs − 100 ms … endMs` (plus the echo
  gate's 300 ms tail) is added to a gate of its own. Every microphone chunk that overlaps it is sent to
  **both** sessions as silence, and voice activity is frozen, so the word is never transcribed,
  translated or logged.
- `active: false`: the window is closed at the real `endMs` (a stopped or replaced sound).
- Through earbuds (`audibleToMicrophone: false`) nothing is gated: the microphone cannot hear it.
- Cost: whatever someone says in the room while the word plays is not translated, the same trade as
  the engine's own echo gate.
- `PlaybackStats.platformGatedMs` counts the gated microphone time.

**Measured** (`OwnPlayback.ios.harness.ts`, `CLIP=platform-echo`, simulator, 2026-12-07): the replayed
microphone holds a Chinese phrase (3.35 s) and an English one (2.13 s), and the Platform player plays
the same two files in `shared` mode at those moments. With the gate: **0 transcript events** of any
kind, `platformGatedMs` 6160. Control (`TingDisableEchoGate`): both came back as speech and were
translated (你好，今天晚上我们一起做饭吧。 → "Hello, tonight we're cooking together."; "Hey, did you finish the
groceries?" → 嘿，你买完菜了吗？). On a phone the microphone hears the real loudspeaker; the simulator
cannot show that acoustic path, only that the announced window silences the sessions.

The engine also posts `TingLiveSessionActive` (`userInfo["active"]: Bool`) when it starts and stops
using the audio session (also on a pause for another app), so the player can choose `shared` or `own`
without asking JavaScript. The Platform module does not listen to it yet; `src/platform` still asks
`liveActive()`.

## 4f. Another app's audio (E3)

`LiveState` gains `paused` and `LiveIssue` gains `otherAudio`. The rules are in `AudioPause.swift` /
`.kt`, unit-tested in `tests/swift`.

| Event (iOS) | Engine |
|---|---|
| `AVAudioSession.interruptionNotification` began (a call, a video, music that does not mix) | state `paused`, issue `otherAudio`, detail "Another app took the audio". Both voices drop what is queued (stale by the time listening resumes); the audio engine pauses; the translation sessions stay open. `TingLiveSessionActive` false |
| interruption ended with `.shouldResume`, and nothing else is playing | re-activate the session, rebuild the route and graph, `listening` |
| ended without `.shouldResume` | stay paused |
| `isOtherAudioPlaying` true while listening (an app that mixes with Ting, sampled every 0.5 s) | pause the same way: the microphone would hear it and it would be translated as conversation |
| the other sound has been quiet 1.5 s | resume |
| the app becomes active (the owner opens Ting) and nothing else plays | resume |
| re-activation refused (the other app still holds the audio) | stay paused; try again on the next event |

While paused, microphone audio is not sent. Paused time is in `PlaybackStats.pausedMs`.

**Android:** Ting now requests audio focus (`AUDIOFOCUS_GAIN`) when listening starts.
`AUDIOFOCUS_LOSS` / `LOSS_TRANSIENT` pause; `AUDIOFOCUS_GAIN` resumes; after a permanent loss, it
resumes once `isMusicActive` has been false for 1.5 s. Ducking is ignored. Android does not tell
which app plays mixed audio, so the mixing case is not detected there.

**Verified:** the rules, in `tests/swift` (14 checks). **Not verified on the simulator:**
`Interruption.ios.harness.ts` runs the engine for 70 s while a driver plays a clip in Safari; the
driver could not run, because agent-device refused the simulator (`DEVICE_IN_USE`, another thread's
session, which this unit must not close). The run itself showed no interruption, as expected without
the driver. A call, a video and music on the owner's phone are the real test.

**What the screen shows:** state `paused` with issue `otherAudio` is the design's "Paused while another
app plays sound" (calm-transcript 11.9); `src/app/liveStatus.ts` (not this unit's) currently shows
it as listening and must map it.

## 4g. The listen control's meter (`MeterEvent`)

The five bars on Live move with the sound in the room: each bar is one band of the speech range,
its height is that band's loudness above the room's own noise, and when nobody speaks they settle
to still dots. The engine computes it natively from the same 16 kHz audio the sessions get
(`Core/LevelMeter.swift`, `core/LevelMeter.kt`) and sends it on its own listener,
`addOnMeterListener`, about 30 times a second. `LevelEvent` (15 Hz, one level) is unchanged: the
app's chunk rules use its `isSpeechDetected`.

### What it computes

Every 16 ms hop of microphone audio:

- **Bands.** Five 4th-order band-pass filters (two RBJ sections each): 90–250 Hz (the voice's
  fundamental), 250–600, 600–1400, 1400–3000 and 3000–7000 Hz (the hiss of "s", "sh", "x", "f").
  Bars carry them in **display order**, left to right: 1.4–3 kHz, 250–600, **90–250 (centre)**,
  600–1400, 3–7 kHz. Speech is strongest in the low bands, so it peaks in the middle; consonants
  reach the edges. The kit maps `bands[i]` to bar `i`.
- **Scale.** Decibels: 0 at 7 dB above the band's noise floor, 1 at −22 dBFS (or 30 dB above the
  bottom in a loud room). The bottom follows the room, the top does not, so loudness still shows.
- **Noise floor.** Per band, the minimum of the 60 ms-smoothed energy over the last ~3 s (minimum
  statistics). It falls to a quieter room within a second and rises to a louder steady sound (a fan,
  a fridge, traffic) within about 5 s. The dips between syllables are too short to pull it up.
- **Motion.** Energy smoothed over 10 ms, then a 12 ms attack and a 120 ms release: a bar reaches a
  syllable within one or two hops and is about half-way down 130 ms after it.
- **Voice gate.** Bands are multiplied by a gate that opens (15 ms) when the engine's own voice
  detection (`VoiceActivity`) says someone is speaking and closes (90 ms) when not. Voice presence is
  the detector's speaking state with a **250 ms** hangover after the last voiced 10 ms frame (the
  utterance hangover stays 600 ms). It wakes 30–70 ms into a first syllable (three voiced frames,
  then the 40 ms chunk it is analysed in).
- **Level.** The broadband level on the same scale, **not** gated by voice: any sound above the
  room's floor.

Cost: 10 biquads per sample at 16 kHz and a few logarithms per hop, on the engine queue (not the
real-time audio thread, not the main thread). The caption hot path and the audio path are untouched:
the meter reads samples after they have been sent.

### Whose sound

| Moment | What the feed reports |
|---|---|
| People in the room talk, any output mode | the bands and level of the microphone, `isVoice` true |
| Nobody speaks | `bands` all 0, `isVoice` false, `level` at 0 in a quiet room; sent once, not repeated |
| **The phone speaks a translation from its loudspeaker** (`earsAndSpeaker` with Chinese on the speaker, `speakerTurns`) | `isPhoneSpeaking` true; `bands` and `level` fall to 0 over the release, `isVoice` false. The meter uses the echo gate's windows (each voiced chunk's span plus output latency, plus the 300 ms tail), so it never dances to the phone's own voice. Noise floors hold still meanwhile |
| **A word or phrase played aloud** (Platform player, audible to the microphone) | the same: `isPhoneSpeaking` true, still |
| The same through earbuds | nothing gated: the microphone cannot hear earbuds, so the room shows as usual |
| Paused for another app's audio | one still event |
| `TingDisableEchoGate` (debug) | the gates are off, so the phone's voice shows like a person's |

The cost of muting: someone speaking over the phone's loudspeaker is not shown (nor translated, the
echo gate's existing trade). The kit can show the phone speaking differently using `isPhoneSpeaking`.

### Measured on the probe clips (`Core` tests, macOS)

Room noise is pink noise at −65 dBFS. "Normal speech" is the clip at −18 dB (about −33 dBFS RMS,
a person a metre or two away). The feed is built exactly as the engine does it (10 ms deliveries,
voice detection per 40 ms chunk, 30 Hz pacing), by `MeterRoom.feed` in `tests/swift`.

| Input | `isVoice` frames | Tallest bar p50 / p90 (voice) | Bars left → right, p50 (voice) | Level p50 (voice) |
|---|---|---|---|---|
| Silence (room at −65 dBFS) | 0 of 734 | 0 / 0 | 0 0 0 0 0 | 0 |
| Quiet speech (conversation at −28 dB, ≈ −43 dBFS) | 140 of 734 | 0.50 / 0.58 | 0.13 0.42 0.50 0.25 0.05 | 0.47 (and 0.15 p50 while not voice) |
| Normal speech (conversation at −18 dB, ≈ −33 dBFS) | 496 of 734 | 0.59 / 0.73 | 0.29 0.53 0.52 0.40 0.19 | 0.59 |
| Normal Mandarin (zh-paragraph at −18 dB) | 820 of 853 | 0.57 / 0.66 | 0.28 0.51 0.44 0.37 0.23 | 0.54 |
| Normal English (en-paragraph at −18 dB) | 679 of 699 | 0.63 / 0.74 | 0.30 0.54 0.61 0.40 0.20 | 0.56 |
| Loud (conversation at full level, ≈ −15 dBFS) | 525 of 734 | 0.94 / 1.00 (21 % at 1) | 0.62 0.88 0.88 0.75 0.50 | 0.98 |
| Phone's own playback (normal speech, muted 2–6 s) | 0 from 2.5 s | 0 | 0 0 0 0 0 | 0, `isPhoneSpeaking` true |

Between syllables the centre bar falls to about a third and rises again (`--rows`); a
feed built this way follows the clip's own loudness with r = 0.95 (`meter-follow.ts`), switches
voice on in 97 % of the clip's speech frames and shows still dots in 98 % of its pause frames.

Speech quieter than about −42 dBFS in 10 ms frames is below the engine's voice detection, so the
bars stay as dots for most of it (the level still moves): the quiet row is on for 140 frames, not
~490. That threshold is the engine's, used for utterances too; check it on the phone with real voices
across a room. The `say` paragraphs never pause; real people do,
which keeps the floor at the room.

`sh Modules/LiveInterpreter/tests/swift/meter/run.sh <clip.wav> [--gain-db G] [--noise-db N] [--rows] [--json out.json]`
prints the feed for any clip; `bun tools/live-probe/meter-follow.ts <json> <clip.wav>` lines a feed
(from that tool or from the simulator) up with the clip.

### Measured on the simulator (the real engine)

`Meter.ios.harness.tsx`, "Ting iPhone 14" simulator, Debug build, `startFromFile` of `conversation.wav`
(at its full level, −15 dBFS speech, no room noise) with the debug key `offline-replay`, 2026-12-07. The
harness ran through `bun run nitro-ui test` (the test runner); nothing was tapped, so the agent-device
session was not needed.

- **Follows the clip** (`meter-follow.ts`): 592 events over 23.1 s (still readings are sent once);
  arrival gap p50 30.1 ms, p95 41.0 ms while moving. Level against the clip's own loudness: r = 0.927
  at 80 ms; bars: r = 0.938. Voice on in 100 % of the clip's speech frames; still dots in 93.6 % of its
  pause frames (≥ 300 ms into a pause).
- **Cost on the main thread** (the thread that runs React), the real `ListenControl` mounted with
  `subscribeMeter` fed by `addOnMeterListener`, while the demo engine streamed captions into text views,
  20 s each:

| Run | Meter updates | Time per update (set the bars) p50 / p95 / max | Frames | Hitches | Dropped | Longest frame |
|---|---|---|---|---|---|---|
| Captions only (first run, cold) | 0 | — | 1191 | 4 | 7 | 80 ms |
| Captions + meter | 544 | 0.61 / 0.99 / 4.6 ms | 1198 | 0 | 0 | 16.7 ms |

The baseline ran first, cold, so its hitches are first-mount costs; with the meter running warm there
was no hitch at all. At ~27 updates a second and 0.6 ms each, the meter takes about 1.6 % of the main
thread. The native side (filters, floors) runs on the engine queue, off the audio thread.

### The demo engine

`DemoLiveEngine.subscribeMeter` plays the same shape from the script (`src/live/demoMeter.ts`): each
Han character is a syllable, English words count their vowel groups; a syllable is an optional hiss
(outer bars) then a vowel's rise and fall (centre bars) and a short closure; commas pause 200 ms (the
bars dip, voice stays), sentence ends 480 ms (dots). Loudness varies per line and falls slightly
through a sentence; details vary with each repeat. Between lines it is still. While the phone plays
the Chinese for the owner's line (`earsAndSpeaker`, `speakerTurns`), it reports `isPhoneSpeaking`,
and the roommate now replies after the phone has finished. Its `LevelEvent.inputLevel` follows the
same track.

## 4h. When the translated voice plays (`VoiceMark`)

The app lines the translation's words up with the voice. The service sends no word timing, but the
engine knows when every chunk it schedules reaches the ear. `addOnVoiceListener` (and `LiveEvent`
`{type: 'voice'}`) sends a `VoiceMark` for each voiced chunk of translated audio (about every 250 ms
while a voice speaks):

`{utteranceId, language (the voice's language, the translation's target), textLength, playAtMs, endMs, isEstimate}`

- `textLength`: how much of the utterance's translation `text` (UTF-16 units, a JS string's length) had
  arrived when this audio arrived. The words between the previous mark's `textLength` and this one's
  are spoken from about this mark's `playAtMs`.
- `playAtMs` / `endMs`: when the chunk's first and last voiced samples reach the ear (monotonic ms, the
  clock of `TranscriptEvent.timestampMs`), including the jitter cushion and output latency.
- `isEstimate`: the voice is held (an output switch, a turn in `speakerTurns`, a held reaction); the
  times assume it plays as soon as it is released.
- Only translation text that was kept and is usable has marks.

Why "by arrival" works: a text piece arrives before the audio that speaks it. Probe, 324 voice onsets
over all saved runs: the voice starts a median 220 ms of receive time after its text (p10 22 ms, p90
1.1 s). Precise at the start of each run of voice; inside running speech within about one chunk.

**Measured on the simulator** (`Sides.ios.harness.ts`, real key, 8 utterances): 105 marks, 0 estimates.
From a translation piece's arrival to its voice at the ear: p10 234 ms, **p50 482 ms**, p90 748 ms,
max 1216 ms; for the first piece of each utterance 482, 579, 631, 733, 1216, 787, 764, 699 ms. The
app's fixed 600 ms is right on average and off by up to 0.6 s per piece; the marks give the real time.

The demo engine sends marks too: each translation piece at the moment its voice is "heard"
(`HEARD_MS` after the utterance, 600 ms after its text).

## 5. Native module API (`app-liveinterpreter`)

Spec: `Modules/LiveInterpreter/src/LiveInterpreter.nitro.ts`; types are in `src/types/`.

| member | what it does |
|---|---|
| `new LiveInterpreter()` | creates the engine |
| `state: LiveState` | `idle`, `connecting`, `listening`, `reconnecting`, `error` or `paused` (another app has the audio, 4f) |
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
| `addOnTranscriptListener` | `{utteranceId, role: source/translation, session, language, text (full text so far), isFinal, timestampMs, speechStartMs, segments?}`; `segments` on source events: the text by script (4c) |
| `addOnLevelListener` | about 15 Hz: `{inputLevel, isSpeechDetected, isOwnerEarPlaying, isOtherEarPlaying}` |
| `addOnVoiceListener` | `VoiceMark` per voiced chunk of translated audio: when it reaches the ear, against the translation text it carries (4h) |
| `addOnMeterListener` | about 30 Hz while listening: `MeterEvent {bands[5], level, isVoice, isPhoneSpeaking, timestampMs}` for the listen control (4g); a still reading is sent once |
| `addOnTimingListener` | per translated utterance: speech start, first chunk sent, first translation received, first translation heard, `lagMs` |
| `addOnRouteListener` | `AudioRouteInfo` on start, on route changes and on fallbacks |
| `addOnReactionListener` | `ReactionEvent` per short run said by the side not holding the turn: S1–S5 signals, decision (`pending`, `reaction`, `turn`, `embedded`), voice (`none`, `held`, `dropped`, `released`), `heldMs` (4d) |

`LiveConfig`: `apiKey`, `ownerEar` (used by `splitEars`), `ownerLanguage` (`en`), `otherLanguage` (`zh-Hans`), `ownerGain`,
`otherGain`, `outputMode`, `enableClipSaving`, `chunkMs`, and optional `reaction` (`ReactionConfig`:
the thresholds of 4d plus `holdVoice` and `dropRepeats`). The API key is passed in from JS, used
only in the socket URL, and never logged.

**Added by ENGINE-2 (all additive; screens coded against the old shapes still type-check):**

| where | addition |
|---|---|
| `LiveState` | `paused` |
| `LiveIssue` | `otherAudio` |
| `TranscriptEvent` | `segments?: TranscriptSegment[]` |
| new types | `TranscriptSegment {text, language, units, startMs, endMs}`, `ReactionEvent`, `ReactionDecision`, `ReactionVoice`, `ReactionConfig` |
| `LiveConfig` | `reaction?: ReactionConfig` |
| `PlaybackStats` | `reactionDroppedMs?`, `repeatDroppedMs?`, `platformGatedMs?`, `pausedMs?` |
| `LiveInterpreter` | `addOnReactionListener` |
| `src/live/types.ts` | `LiveEvent` gains `{ type: 'reaction'; event: ReactionEvent }`; re-exports `ReactionEvent`, `ReactionConfig`, `ReactionDecision`, `ReactionVoice`, `TranscriptSegment` |
| notifications (iOS) | posts `TingLiveSessionActive` (`active: Bool`); observes `TingPlatformPlayback` |

**Added by ENGINE-LEVELS (all additive):**

| where | addition |
|---|---|
| new type | `MeterEvent {bands: number[], level, isVoice, isPhoneSpeaking, timestampMs}` (`src/types/MeterEvent.ts`, exported from the package) |
| `LiveInterpreter` | `addOnMeterListener(listener)` |
| `src/live/types.ts` | re-exports `MeterEvent`; `LiveEngine.subscribeMeter?(listener): () => void` (optional, like `setOutputMode`) |
| `NativeLiveEngine`, `DemoLiveEngine` | `subscribeMeter`; the native one subscribes natively only while a JS listener exists |
| debug key (iOS) | `startFromFile` with the key `offline-replay` in a Debug build runs the audio path without the translation sessions (no real key needed) |
| `FileAudioInput` | delivers every 10 ms (was `chunkMs / 2`), like the microphone |
| new type | `VoiceMark {utteranceId, language, textLength, playAtMs, endMs, isEstimate}` (`src/types/VoiceMark.ts`) |
| `LiveInterpreter` | `addOnVoiceListener(listener)` |
| `src/live/types.ts` | `LiveEvent` gains `{ type: 'voice'; event: VoiceMark }`; re-exports `VoiceMark`; `LiveEngine.requestHeadMotionAccess?(): Promise<boolean>` (native: the module's; demo: `false`) |
| behaviour (not shape) | source `language` is always the spoken language; misheard text is not sent; translation `language` is always its target; read-back and unusable translations are not sent or voiced (§1 contract) |

All timestamps are monotonic milliseconds on one clock: iOS uptime (`systemUptime`, the same base
as `AVAudioTime` host time); Android `elapsedRealtimeNanos`.

## 6. The JS interface (`src/live`)

```ts
import { createLiveEngine, DEFAULT_LIVE_CONFIG, type LiveEngine, type LiveEvent } from '../live'

const engine: LiveEngine = createLiveEngine(apiKey) // DemoLiveEngine when the key is empty
const unsubscribe = engine.subscribe((event: LiveEvent) => {
  // event.type: 'state' | 'transcript' | 'level' | 'timing' | 'route' | 'reaction' | 'voice'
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
  - It emits every event type except `reaction`, with levels at 15 Hz and a meter at 30 Hz through
    `subscribeMeter` (4g). Source events carry one segment (the line's language).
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
| `bun test tools/live-probe/tests` | PCM framing, resampling, levels, stereo routing and mixing, protocol shapes, playback policy, stats, and the demo engine timeline (with segments) |
| `bun tools/live-probe/mixed-clips.ts` | makes the mixed-language and reaction clips (`mix-*`, `ack-*`, `platform-*`) and a `.json` beside each with where every part was placed |
| `bun tools/live-probe/timeline.ts results/<run>.json clips/<clip>.json` | what each session returned over time for one probe run of one composed clip (probe with `--gap-ms 1000`) |
| `sh Modules/LiveInterpreter/tests/swift/replay/run.sh results/<run>.json clips/<clip>.json [--chunks] [--no-hold] [--no-repeats]` | replays a recorded run through the Swift `VoiceGuard`: every reaction decision, held, dropped and released audio, with the reason for each dropped chunk |
| `sh Modules/LiveInterpreter/tests/swift/run.sh` | the Swift core compiled with `swiftc` on macOS: resampler (chunk-edge continuity, anti-aliasing), chunker, routing, jitter buffer, stats, backoff, ring buffer, WAV, VAD, protocol, utterance tracker, output plan, echo gate, script detection, the meter (band split, scaling, attack and release, floor adaptation, voice gate and hangover, muting, pacing, recorded clips) |
| `sh Modules/LiveInterpreter/tests/swift/meter/run.sh clip.wav [--gain-db G] [--noise-db N] [--rows] [--json out]` | the meter feed for a clip as the engine would send it (4g) |
| `sh tools/live-probe/short-clips.sh` then `GEMINI_API_KEY=… bun tools/live-probe/probe.ts --gap-ms 2500 tools/live-probe/clips/short-*.wav` | one-word utterances both ways: what each session returns (§1, "Very short utterances"); the script also builds `clips/sides.wav` |
| `GEMINI_API_KEY=… CLIP=sides bun tools/live-probe/harness-server.ts` with `bun run nitro-ui test --platform ios --device <udid> Sides` | the side and language of every transcript event through both real sessions, and the voice marks (§1 contract, 4h) |
| `bun tools/live-probe/meter-follow.ts result.json clip.wav [--rows A B]` | how a logged meter feed follows the clip: correlation, voice in speech, dots in pauses |
| `CLIP=conversation bun tools/live-probe/harness-server.ts` and `bun run nitro-ui test --platform ios --device <udid> Meter` | the meter from the real engine on the simulator, and its main-thread cost next to streaming captions (4g) |
| `GEMINI_API_KEY=… CLIP=long bun tools/live-probe/harness-server.ts` with `bun run nitro-ui test --platform ios --device <udid> LiveInterpreter` | the module inside the app on the simulator: loads, `noKey` error, then `startFromFile` through both live sessions with results posted back. The server serves the key and clip path on 127.0.0.1 only |
| the same with `CLIP=english` and `EchoGate`; set `TingSimulateEchoGain` (and `TingDisableEchoGate` for the control) | echo handling in `earsAndSpeaker` (§4) |
| the same with `CLIP=turns` and `SpeakerTurns` | `auto` without earbuds → `speakerTurns` |
| the same with `CLIP=platform-echo` and `OwnPlayback` | words played by the Platform player while a session runs come back as nothing (4e); control with `TingDisableEchoGate` |
| the same with `CLIP=ack-…` and `Reactions` (`GUARD_OFF=1` for the control) | reaction decisions, held/dropped/released voice and read-back drops on the real engine (4d) |
| the same with `CLIP=long` and `Interruption`, while Safari plays `http://127.0.0.1:9877/clips/zh-paragraph.wav` | `paused` / `otherAudio`, then `listening` (4f; needs a driver) |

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
- Reaction and read-back handling (4d) was tuned on synthetic voices composed into one stream. Real
  people overlap, mumble and laugh; the thresholds must be checked on house recordings.
- Two people talking at once: the transcripts keep only the louder one (4c).
- Only the owner's phone can prove: the own-playback gate against the real loudspeaker-to-microphone
  path (4e); pausing for a call, a video or music and coming back (4f); reactions and read-backs with
  real voices, real overlap and room noise (4d); and any of it on Android, which compiles but has not
  run.
- The owner's own words passed through inside a running translation ("Oh no," in English inside the
  Chinese→English stream) are still heard; they cannot be cut without cutting the translation.

## 10. Plan: speaker identity without enrollment (E2; not built)

E2 (do not voice a translation back to the person who said it) and the "who said it" line both need
to know the speaker. The owner cannot ask roommates to record samples, so identity is learned
passively. This is the plan for the coordinator to schedule; nothing of it is built.

**Where it runs.** Natively, inside `Modules/LiveInterpreter`, on its own low-priority serial queue.
The engine already keeps the last 2 minutes of 16 kHz microphone audio (`MicRingBuffer`) and knows
each utterance's sample range, so the identity worker reads from there and never touches the audio
thread or the sockets. JavaScript only receives the result.

**Model and runtime.** A CAM++-class speaker embedding (3D-Speaker CAM++, about 7.2M parameters,
192-dimensional embedding, 16 kHz input). The earlier research (reports/Realtime English Chinese
translation app.md) cites FluidAudio's port at 0.48% EER on Mandarin AISHELL-1 trials, with mean
cosine similarity 0.805 for the same speaker and 0.256 for different speakers (third-party port).
Two runtimes fit an iPhone 14:
- **FluidAudio** (Swift, Core ML, Apache-2.0): the iOS-native option named in that report; Core ML
  can use the Neural Engine and keeps the CPU free for the sockets.
- **sherpa-onnx** (ONNX Runtime, C API with Swift and Kotlin wrappers): one implementation for both
  iOS and Android, CPU only. From memory, not re-checked: it ships 3D-Speaker CAM++ ONNX files of
  roughly 28 MB.
Pick by a measurement on the phone (below); Android needs sherpa-onnx or ONNX Runtime either way.

**How it works (online clustering, no enrollment).**
1. For each utterance, and for every 1.5 s window with 0.75 s hop inside a long one, compute an
   embedding from voiced audio only (skip windows the echo gates or the own-playback gate covered,
   and windows with two voices: the reaction runs of 4d mark where a second person spoke).
2. Compare with the known speakers' centroids by cosine similarity. Accept the best match when it
   clears a threshold and beats the runner-up by a margin (start at 0.55 and 0.10; tune on house
   recordings). Otherwise start a provisional speaker; it becomes "Speaker N" after about 6 s of
   speech. Merge two speakers whose centroids come within 0.7. Update a centroid only from confident
   matches (running mean).
3. Utterances under about 1.5 s carry the previous speaker forward unless the embedding clearly
   disagrees: short-utterance EER rises steeply (about 20% at 1 s and 8.9% at 2 s for one baseline,
   cited in the same report).
4. Keep centroids per language as well as overall: the report found no measurement of one person
   switching languages, and same-language different-speaker pairs score more alike.
5. Persist the centroids on the device (app files, never synced) so the roommates are the same
   "Speaker 1/2" tomorrow and keep the names the owner gave them.

**Who is the owner, passively.** Seed the owner from the speech the app is surest is theirs: long
English runs (the roommates do not speak English), confirmed over the first minutes; a roommate
speaking English later is then told apart by voice. If the dual-route tier delivers the AirPod's
microphone as a second input (4b, unverified), the AirPod's near-field signal is a much stronger
owner signal and should seed and confirm the owner's centroid.

**How it attaches.** Each utterance, run (4d) and transcript turn gets `speakerId` and
`speakerConfidence`. The decision for an utterance is needed before its translation is heard
(1.5–2.5 s after it starts): an embedding of the first 1.5 s is ready about 1.5 s in, plus compute.
- Engine additions: `SpeakerEvent { utteranceId, startMs, endMs, speakerId, isOwner, confidence }`
  (and later corrections), optional `speakerId` on `TranscriptEvent` and `ReactionEvent`,
  `getSpeakers()` (id, seconds heard, owner or not) and `forgetSpeakers()`.
- E2 uses the existing `VoiceGuard` hold: an utterance said by the owner in Chinese holds the EN
  voice until the speaker is known, then drops it (the owner already knows what they said; the
  English stays on screen); a roommate's English drops the ZH voice. Reactions' S1 becomes "a
  different speaker", which also catches a roommate's English "yeah" inside another roommate's
  Chinese.
- Turns on screen switch side by speaker instead of language (calm-transcript 11.5, 11.6).

**Cost next to the live sessions (estimates, to measure).** Memory: the model plus runtime, about
30–60 MB. Compute: one embedding of 1.5 s every 0.75 s while someone speaks. No A15 figure is
published for CAM++ (the report says so for its whole stack); for a 7M-parameter network on 1.5 s of
audio, expect milliseconds to tens of milliseconds per embedding on the CPU, which is a few percent
of one core, less on the Neural Engine. The live path today is two WebSockets, the audio engine and
the resampler; its own CPU on a device is also unmeasured.

**Steps.** (1) On the iPhone 14: time and profile FluidAudio CAM++ and sherpa-onnx CAM++ on 1.5 s
windows, CPU and memory, while live translation runs. (2) Record 20–30 minutes of real house talk
(the owner and each roommate, both languages, the phone on the table) and label who spoke; measure
identification accuracy by utterance length, for the same-gender pair, and for a person switching
language; tune threshold and margin. (3) Build the worker, `SpeakerEvent` and the E2 hold. (4) Measure
E2 on the recordings: how often the owner's own Chinese is still voiced to them, and how often a
roommate's translation is wrongly dropped (this one must be near zero).
