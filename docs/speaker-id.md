# Speaker identity

Owner: "can detect when different people are talking so that I can understand who is saying what".
The roommates cannot be asked to record samples, so Ting learns voices from what it hears. Nothing is
enrolled. A new voice becomes "Speaker N" after about 13 s of its speech. The owner is found without
being asked. Voices are kept on the phone as numbers only.

`Modules/SpeakerId` (package `app-speakerid`) is a native module of its own. The live engine feeds it
audio in-process. The app reads its decisions through `src/speakers`. Sections 7 and 8 describe what
the engine and the app do with it (built on iOS, except 8.7).

**Wired (iOS, 2026-12-07).** How it runs now:

- **Engine** (docs/live-engine.md §4i): the microphone ring is kept on every run; the engine posts
  `TingSpeakerSegment` from its queue (early calls at 1.5 s and 2.5 s, a final call at the end of the
  utterance, echo and own-playback ranges zeroed, `overlap` from the reaction book), observes
  `TingSpeakerDecision`, passes each decision to JavaScript as a `SpeakerEvent`
  (`LiveEngine.subscribeSpeakers`), and does not voice a translation back to its speaker when a sure
  decision says so (E2, `SpeakerGate`).
- **App:** `src/app/services.ts` creates one `SpeakerId` and calls `prepare()` off the critical path;
  `src/app/voices.ts` holds the voiceprints and the per-turn speakers (`TurnSpeakers`); the live
  session feeds it the engine's `SpeakerEvent`s; the live feed takes a turn's side from a sure
  decision at its first chunk and its name line from the voice; a sure decision that arrives before
  the turn's first chunk is on screen still corrects the side, and after that only the name changes
  (the text never moves). While the owner is unknown, "This is me" is offered on the most recent named
  turn only, and on the first turn where an unsure voice speaks Chinese; the Speakers page renames, merges, forgets and sets the owner; Data says voices
  stay on the phone as numbers (§11).
- **The log follows late decisions:** a line logged before its voice was decided, or claimed with
  "This is me" afterwards, is re-recorded under the right speaker (`UtterancePatch.speaker`,
  `LiveFeed.relabel`).
- **Reactions by speaker (§7.7, R2):** where two utterances have sure, different voices, the engine's
  floor tracker treats same-language text as two people (live-engine §4i); tested on constructed
  timelines, not yet with real voices.
- **Not built yet:** §8.7 (the owner's own Chinese recorded as "You said it"). Android has none of it (§9).

## 1. Model and runtime

**Model: 3D-Speaker CAM++, "zh_en common advanced"** (ModelScope
`iic/speech_campplus_sv_zh_en_16k-common_advanced`, Apache-2.0).

- 6.9M parameters, 192-dimensional embedding, 16 kHz, 80-band Kaldi fbank input.
- Trained on large Chinese and English data. ModelScope's description: "适用于中文和英文的识别任务"
  ("for Chinese and English recognition tasks").
- Sources:
  - https://www.modelscope.cn/models/iic/speech_campplus_sv_zh_en_16k-common_advanced
  - https://github.com/modelscope/3D-Speaker
  - paper: arXiv 2303.00332

**Runtime on iOS: Core ML, CPU, fp32.**

- Converted from the PyTorch checkpoint by `tools/speaker-probe/convert-model.py`. The checkpoint's
  sha256 matches ModelScope's listing.
- On 202 clips of 0.5–10 s, the Core ML embedding equals the PyTorch model and sherpa-onnx's ONNX
  export: minimum cosine 1.000000.
- Why fp32 and CPU:
  - FluidAudio found fp16 gave "unrelated embeddings" for CAM++ at some lengths
    (https://huggingface.co/FluidInference/campplus-coreml, FluidAudio issue #985).
  - The model's time axis is dynamic, which the Neural Engine does not take (same source).
- Core ML is part of iOS, so the app carries no third-party runtime.

Runtimes considered:

| Option | Finding |
|---|---|
| sherpa-onnx (k2-fsa) | Has CAM++ ONNX files and Swift/Kotlin APIs. Its v2.0.3 release (2026-11-22) ships no iOS binary among 290 assets; iOS means building it and ONNX Runtime from source (`build-ios.sh`). Used on the Mac only, as the reference for the comparisons |
| ONNX Runtime Swift package | `microsoft/onnxruntime-swift-package-manager` returns 404 on GitHub. Only unofficial forks remain, so not used |
| FluidAudio CAM++ Core ML (`FluidInference/campplus-coreml`) | The Chinese-only checkpoint, licence field "other". It downloads models from Hugging Face at runtime. It confirmed the fp32 and pooling pitfalls. Not used; Ting converts its own |
| ONNX Runtime for Android (Maven Central) + the same model as ONNX | The Android route. Not built (§9) |

### How the model was chosen (measured, `tools/speaker-probe/compare-models.py`)

The test sets:

- **ASCEND** (CAiRE/ASCEND, CC BY-SA 4.0): spontaneous Mandarin–English conversation in Hong Kong.
  - 2,181 utterances from 23 speakers, every one of whom speaks both languages.
  - Fetched through Hugging Face's public datasets-server; not in git.
- **macOS `say`**: 108 clips, 8 voice families that exist in both English and Mandarin, plus
  Tingting and Samantha.

Pairwise EER on ASCEND, every pair of utterances (a lower EER is better). "Cross-language" pairs
the same person in two languages (should match) against different people in one language (should
not).

| Model (sherpa-onnx ONNX) | all | shorter clip <1 s | 1–2 s | >2 s | cross-language | ms per 1.5 s (Mac, 1 thread) |
|---|---|---|---|---|---|---|
| CAM++ zh_en advanced (chosen) | 14.2% | 19.8% | 8.6% | 4.2% | 16.3% | 12.5 |
| CAM++ zh-cn common | 14.5% | 18.6% | 8.7% | 4.2% | 15.2% | 12.5 |
| ERes2Net base 200k zh-cn | 13.3% | 17.6% | 8.0% | 3.4% | 14.0% | 31.2 |
| ERes2NetV2 zh-cn | 14.0% | 18.4% | 8.2% | 3.3% | 14.6% | 100.7 |
| WeSpeaker CAM++ VoxCeleb (English) | 22.6% | 30.4% | 18.1% | 11.0% | 24.5% | — |

- ERes2Net base is about 1 point better but 2.5× slower.
- The two CAM++ models are close pair by pair, so both were run end to end (§5). zh_en made fewer
  errors: 0.8% wrong on segments over 2 s, against 1.5%. It is also the one trained on English,
  which matters for an English-speaking owner.

### Bundle and cost

| | Value | Where measured |
|---|---|---|
| On disk | 28.5 MB (`resources/SpeakerEmbedding.mlmodelc`, fp32 weights) + 4.7 KB language means | build output |
| Memory footprint | +0.2 MB at load, +1.2 MB after 218 embeddings (37.0 → 38.0 MB app footprint). The weights are memory-mapped, and clean mapped pages are not counted in `phys_footprint` | simulator, `getStats()` |
| Model load | 517 ms warm; 2.4 s the first time after install (Core ML prepares the model once) | simulator |
| Model load | 32 ms (Release), 408 ms (Debug) | Mac |
| One embedding of 1.5 s | p50 3.5 ms (Release); 8.5 ms (Debug) | Mac |
| One embedding of 1.5 s | p50 27–28 ms, p95 84–86 ms (Debug build, simulator CPU) | simulator |
| CPU while streaming | 1.7% of one core: 60 s of conversation, an early and a final call per utterance, 37 embeddings | simulator, worker thread CPU time |

All of these are on the simulator or the Mac. **The iPhone 14 will differ.** The A15's cores are
slower than this Mac's, and the app was a Debug build. The phone must be measured with live
translation running (§10).

## 2. What it takes in

**Push, one segment at a time:** `addSegment(pcm, startMs, endMs, hints)`.

- The engine copies the segment out of the microphone ring it already keeps (`MicRingBuffer`) and
  hands it over.
- Why push and not pull from the engine's buffer:
  - The ring is overwritten every two minutes and lives on the engine's queue. A pull from another
    queue would race the writer or hold a lock in the capture path.
  - A copy of 1.5 s of audio is 48 KB, which costs nothing.
  - The same entry point serves the probe and the tests.
- In the app, audio never passes through JavaScript:
  - The engine posts `TingSpeakerSegment` (NotificationCenter, in-process).
  - The module copies the audio and returns at once.
  - All work then runs on its own serial utility queue (`ting.speakerid`), never on the audio
    thread, the engine's queue or the main thread.
- The JS methods `addSegment` / `addSegmentFromFile` exist for tools and tests.

Hints (`SegmentHints`):

| Hint | Meaning |
|---|---|
| `utteranceId` | The engine's utterance id. Repeated calls for one utterance refine one decision |
| `language` | `en` or `zh` once the transcript shows it |
| `isFinal` | `false` for the early call |
| `overlap` | A second voice is known to be in this range |
| `budsInEar` | The owner is wearing AirPods |

The queue holds 12 segments. Beyond that the oldest early call is dropped. In the 60 s streaming run
nothing was dropped.

## 3. How it works

1. **Speech span.** 10 ms frame energies trim the quiet edges and measure the seconds of speech.
   They also estimate the signal-to-noise ratio.
2. **Embedding.** Kaldi fbank in Swift with Accelerate, matching kaldi-native-fbank to 0.001 in log
   energy (`run.sh check-fbank`). The per-band mean is removed, then CAM++ runs and the result is
   L2-normalised. Segments with more than 4 s of speech also get one embedding per 2 s window.
3. **Language compensation.** Every voice speaking English shares something, and so does every
   voice speaking Mandarin.
   - Ting subtracts the mean embedding of the spoken language. The language is unknown on an early
     call; the two means are then averaged.
   - The means come from 2,181 ASCEND utterances of 23 people and ship as `LanguageMeans.json`.
     They are a population average, not the household's own voices; subtracting the household's
     own mean would erase the owner, who may be the only English speaker.
   - Effect on speakers held out from the means:
     - Cross-language EER: 10.4% → 7.8% on one half and 5.6% → 3.7% on the other.
     - End to end, segments matched in a speaker's other language went from 10.7% wrong to 0.2%
       wrong.
4. **Matching** (`SpeakerBook`, pure Swift). A segment is scored against each speaker's centroid,
   and also against that speaker's per-language centroid once that centroid rests on 4 s of speech.
   It is matched only when both hold:
   - The similarity is at least 0.36. Below 2 s of speech the bar is 0.44.
   - The similarity beats the runner-up by 0.08.

   Otherwise:

   | Condition | Result |
   |---|---|
   | Under 0.6 s of speech | `unknown/tooShort` |
   | Flagged overlap | `unknown/overlap` |
   | Windows confidently matching two different people | `unknown/mixed` |
   | Under 0.26 against everyone | a new voice |
   | Anything else | `unknown/ambiguous` |

   A strong but unconfirmable resemblance is reported only as `likelySpeakerId`, never as the
   speaker.
5. **New voices.** A new voice is created only on a final, clean segment:
   - at least 1.5 s of speech
   - not overlapped
   - SNR at least 6 dB

   It is provisional. It is confirmed, and gets the next number, after 8 s of clean matched speech
   over at least two segments. In the simulation that took a median of 13 s of the person's speech.
   An unconfirmed voice is forgotten after 14 days unheard, and at most 6 are kept.
6. **Learning.** Only confident (≥ 0.6), clean, final matches move a centroid.
   - The step is the segment's share of the speaker's remembered speech, capped at 120 s. A voice
     with a long history moves slowly.
   - Speakers whose centroids converge (≥ 0.6) are merged automatically, and a `merged` event is
     sent.
7. **The owner.** Ting finds the owner from evidence, without asking:
   - English speech, counted fully while AirPods are in and at half otherwise.
   - The voice's share of all English heard.
   - Whether the voice speaks mostly English.
   - Whether it is present in every session.

   The confidence is the product of these factors. `isOwner` on a segment needs owner confidence
   ≥ 0.8 and a match to the owner's confirmed voice; how sure the match is stays in `confidence`,
   which each use weighs (the engine's mute asks for 0.8). Before R2 it also needed a match of ≥ 0.7,
   which hid 288 of the owner's own segments while no roommate segment was ever matched to the owner
   once known (0 of 1,325; §5).

   The owner's corrections always win:
   - `setOwner(id)` ("this is me") sets confidence 1.
   - `setOwner(undefined)` ("not me") bars that voice from being inferred as the owner again.
   - `rename`, `merge`, `forget` and `forgetAll` reach the stored voiceprints.

## 4. Timing: when a decision arrives

- **Early decision.** The engine sends the first 1.5 s of an utterance while the person is still
  talking. The decision is ready about 1.5 s after speech starts, plus the embedding time and the
  queue wait:
  - 3.5 ms embedding on the Mac.
  - 27 ms p50 embedding on the simulator (Debug).
  - 31 ms p50, 207 ms p95 for the whole call on the simulator, including the queue and a file
    read.
  - Transcripts arrive 0.8–1.6 s after the start, and the first translated voice 1.5–2.5 s after
    (live-engine §1, §2). So the early decision usually exists before the first chunk is laid out
    and before the translation is heard.
  - Accuracy on ASCEND: 91.8% right, 0.7% wrong, 7.5% unknown.
- **Final decision.** It comes when the utterance ends, from all of it. It replaced the early
  decision in 9.3% of utterances (`revisesEarlier: true`). Most of those were early "unknown"
  becoming known.

How a late or corrected identity reaches a turn already on screen (`src/speakers/turnSpeakers.ts`):

1. **A turn's side is decided once, at its first chunk** (calm-transcript 11.2, rule 3), with
   whatever is known then:
   - A confirmed, sure decision and a surely known owner decide it by voice.
   - Otherwise it is decided by language, as today.

   The side never changes afterwards. The lead line, the alignment and the chunk positions never
   move.
2. **Only the speaker line is late.** The turn gap should reserve the line where a speaker's name
   goes; the app worker must make that space exist.
   - When a sure decision arrives, the name resolves into that space with the kit's arrival, and
     nothing moves.
   - When a corrected decision, a merge, a rename or a forget changes it, the old name goes out,
     then the new one comes in. Two texts are never in one place at once.
3. **Records take the correction.** History, "You said it" and the speaker of saved phrases use
   the final decision. A turn shown on the language side whose final decision says otherwise is
   stored with the right speaker. A side flip shows up only in the stored record, never on the live
   screen.

## 5. Measured: identification (`run.sh simulate ascend households=60`)

The setup:

- 60 simulated households of 3 people drawn from the 23 ASCEND speakers. 350 minutes of speech,
  8 sessions each.
- The owner is a speaker with plenty of English. They say all their English and a quarter of their
  Chinese.
- Roommates say all their Chinese and an eighth of their English.
- AirPods are in for two sessions of every three.
- Language means are computed without the household's own speakers.
- "Right" means the speaker named is the one whose voice makes up most of that speaker's speech.

| Measure | Result |
|---|---|
| Under 1 s of speech | 31.7% right, 0.4% wrong, 67.9% unknown |
| 1–2 s | 90.6% right, 1.1% wrong, 8.3% unknown |
| Over 2 s | 98.7% right, 0.8% wrong, 0.5% unknown |
| Early decision (first 1.5 s) | 91.8% right, 0.7% wrong, 7.5% unknown |
| Matched in the speaker's first-heard language | 98.8% right, 1.2% wrong |
| Matched in their other language (cross-language) | 99.7% right, 0.3% wrong |
| Given to a same-gender housemate | 80 of 6,550 decided segments (1.2%) |
| Given to an other-gender housemate | 6 of 5,305 (0.1%) |
| Speech before a new person is confirmed | p50 13.0 s, p90 21.5 s; all 180 people confirmed |
| False new speakers | 201 provisional voices created for 180 people (34 per hour of speech; most merge back or expire). One person ended as two confirmed speakers in 10 of 60 households |
| Owner found (confidence ≥ 0.8) | 47 of 60 households, after a median 84.5 s of the owner's speech |
| Owner asserted for the wrong person | 0 of 3,021 checks |
| `isOwner` on a roommate's segment | 0 of 5,211 |
| `isOwner` on the owner's segments | 30.7% (R2; 21.7% with the old 0.7 match bar). 69.3% were decided before the owner was known; every segment matched to the owner's voice after that has it. 19.1% also match ≥ 0.8, the engine's mute bar (`results/final-ascend-r2.txt`) |
| Two people at once, flagged by the engine | 188 of 188 unknown |
| Two people at once, not flagged | 149 to one of the two, 35 unknown, 3 created a new voice, 1 to a third person |

Notes on these numbers:

- **The "one person, two speakers" splits are mostly the corpus.** In the cases inspected (ASCEND
  speakers 10 and 3), the two clusters of "one" speaker had centroid cosine 0.03–0.07. Those are two
  different voices under one label, not a model failure.
- **Gender** was not in the corpus. It was labelled by median pitch: 12 female (190–235 Hz) and 11
  male (93–139 Hz).
- **Without language compensation** (`compensate=0`, same thresholds):
  - over 2 s: 8.8% wrong
  - same-gender confusion: 10.9%
  - cross-language: 8.8% wrong
- **Synthetic voices** (`simulate say`, 30 households) do badly:
  - over 2 s: 14.4% wrong
  - same-gender confusion: 20.8%
  - owner never found (each voice has only 6 English lines)

  Voices of one TTS engine differ mostly by synthetic formant settings, so this is a weak proxy, as
  expected. It is reported, not tuned for.
- **Unflagged overlap.** One embedding of two people at once mostly looks like the louder one. The
  module can only say "unknown" when the engine flags the overlap or when 2 s windows disagree. The
  engine flags reaction runs and short runs still pending (§7.3); two people talking over each other
  in one language with no run of their own are not flagged.

## 6. Measured: the module on the simulator (`SpeakerId.ios.harness.ts`)

Run on "Ting iPhone 14" (simulator), Debug build:

- **Parity.** 164 calls replaying one household gave decisions identical to the Mac probe on every
  call: speaker, status and reason. The largest confidence difference was 1.9e-6. So the Mac
  numbers in §5 are the app's behaviour on the same audio.
- **Bundle.** The model is embedded as `NitroUI.app/SpeakerId_SpeakerId.bundle/SpeakerEmbedding.mlmodelc`
  (SwiftPM resources).
- **Cost.** §1, "Bundle and cost".

## 7. The live engine's side (`Modules/LiveInterpreter`, iOS, built)

Built and wired on iOS (read in `Modules/LiveInterpreter/ios/LiveEngine.swift` and
`ios/Core/SpeakerGate.swift`, 2026-12-08); the full account, with what was measured on the simulator, is
docs/live-engine.md §4i. Android has none of it (§9).

1. **The microphone ring is kept on every run** (`MicRingBuffer`, 2 minutes, Int16, 16 kHz), not only
   with `enableClipSaving`; `saveClip` still needs that flag.
2. **Segments are posted from the engine's queue**, never the audio thread
   (`NotificationCenter` `TingSpeakerSegment`, `postSpeakerSegment`), with these keys:

   | Key | Type | Value |
   |---|---|---|
   | `pcm` | `Data` | Int16 little-endian samples from the ring |
   | `startMs`, `endMs` | `Double` | monotonic ms |
   | `utteranceId` | `String` | |
   | `language` | `"en"` / `"zh"` | once a source text shows it |
   | `isFinal` | `Bool` | |
   | `overlap` | `Bool` | |
   | `budsInEar` | `Bool` | `AudioRouteInfo.budsInEar` one or two, with `budsConfidence` ≥ 0.8 |

   When:
   - **Early:** at 1.5 s of an open utterance, its first 1.5 s, and again at 2.5 s, its first 2.5 s,
     `isFinal: false`. The second call exists because the module caps confidence by length below 2 s,
     so the 1.5 s call alone can never be sure (live-engine §4i).
   - **Final:** at the voice detector's end of the utterance, the whole of it, `isFinal: true`.
   - Every range the echo gates or the own-playback gate covered is zeroed in the segment, so the
     phone's own translated voice never teaches a voiceprint.
3. **Overlap.** `overlap: true` when the utterance holds a reaction run or a short run still pending
   (a `ReactionBook` entry decided `reaction` or `pending`); not for a change of language between
   people, and not for embedded English words.
4. **Sessions.** The module listens for `TingLiveSessionActive` (`active: true`), which the engine
   posts, and loads the model then, before anyone speaks.
5. **Decisions.** The engine observes `TingSpeakerDecision` (posted on the speaker queue), hops to its
   own queue, and passes each one to JavaScript as a `SpeakerEvent` (`addOnSpeakerListener`;
   `LiveEngine.subscribeSpeakers` in `src/live`). Keys: `utteranceId`, `speakerId`, `likelySpeakerId`,
   `ownerId` (String, when known); `status`, `reason` (String); `confidence`, `ownerProbability`,
   `ownerConfidence`, `speechSeconds` (Double); `isOwner`, `isFinal`, `revisesEarlier` (Bool);
   `startMs`, `endMs` (Double).
6. **E2: a translation is not voiced back to its speaker** (`SpeakerGate`, the same rule as
   `voicePolicy` in `src/speakers/attribution.ts`). A decision counts only when `status` is
   `confirmed`, `confidence` ≥ 0.8 and `ownerConfidence` ≥ 0.8 (`muteSure`, `ownerKnown`). Then the
   owner speaking Chinese loses the EN voice for that utterance (the English text stays), and a voice
   other than `ownerId` speaking English loses the ZH voice; every other case plays as before. The
   possibly-muted voice is held from its first translated chunk until a decision arrives, at most
   `decisionWaitMs` (500 ms) after the latest call was posted; an unsure decision releases it at once,
   unless it already points to a mute, which keeps it for the next call. Nothing is held while the
   owner is unknown. A roommate must never lose a translation to an unsure guess; in the simulation
   `isOwner` never fired on a roommate (0 of 5,211). The Swift test suite
   (`Modules/LiveInterpreter/tests/swift`) checks the gate on constructed timelines.
7. **Reactions (4d).** Each decision tells `FloorTracker` the utterance's sure voice (`confirmed`,
   confidence ≥ 0.8) or that it is unsure. Two utterances with sure, different voices are two runs
   even in one script, so a roommate's English reaction inside the owner's English, or the owner's
   Chinese reaction inside a roommate's Chinese, is judged like a reaction in the other script; an
   unsure voice adds no boundary (nothing is swallowed). It only catches a reaction said as its own
   utterance of at least 0.6 s; one said over the speaker is inside the speaker's utterance and
   decided `unknown/overlap`. A same-language reaction is decided for the screen only: the voice that
   would translate it is also translating the turn-holder, in one stream, so its translation cannot be
   muted separately and is heard (live-engine §4i). Tested on constructed timelines, not yet with
   real voices.
8. `TranscriptEvent` and `ReactionEvent` carry no `speakerId`: the app joins decisions to utterances
   itself by `utteranceId` (§8).

## 8. The app's side (`src/app`, `src/screens`, `src/speakers`, built except 8.7)

1. **One instance.** `src/app/services.ts` creates one `SpeakerId` and calls `prepare()` off the
   critical path. `isAvailable` is false on Android and under Bun; there the language rule stays
   everywhere (docs/app-shell.md).
2. **Decisions and changes** go to `TurnSpeakers` (`src/speakers/turnSpeakers.ts`) through
   `src/app/voices.ts`; each `LabelUpdate` re-labels the turn's speaker line (§4).
3. **Turn attribution** in the live feed (`src/app/liveFeed.ts`): a sure decision at a turn's first
   chunk gives its side; one that arrives before the first chunk is on screen still corrects the side,
   and after that only the name changes (the text never moves). This gives calm-transcript `live-23`
   (Lin's English leads in English, with "Lin" on her speaker line).
4. **Speaker line.** It shows `label` only: a name, or "Speaker N". The owner's own turns and
   provisional voices show no name; `likelySpeakerId` is never shown.
5. **Speakers page** (`src/screens/settings/SpeakersScreen.tsx`): Rename (tap the name), Merge,
   Forget, "This is me" (`setOwner(id)`) and "Not me" (`setOwner(undefined)`), from `getSpeakers()`.
   While the owner is unknown, "This is me" is also offered on the live transcript (see the top of
   this page).
6. **Settings → Data** (`DataScreen.tsx`): "Forget voices" calls `forgetAll()`; the privacy sentence
   says voices are learned and kept on this iPhone as numbers, never sent (§11).
7. **Not built:** when a turn's final decision says the owner spoke Chinese, its words are not yet
   recorded as productions ("You said it", calm-transcript 11.6, `live-25`).

## 9. Android

The module has the same interface on Android and reports `isAvailable: false`. Every segment comes
back `unknown`, so Android keeps the language rule. `bun run android --build-only` succeeds.

The runtime exists: ONNX Runtime for Android on Maven Central, running sherpa-onnx's ONNX export of
the same checkpoint (`3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx`, 28.3 MB). What
is missing:

- A Kotlin port of `Fbank`, `SpeechSpan`, `SpeakerBook` and the store.
- A device or emulator to run it on. None was available in this run.

The probe's `results/*-observations.json` and the replay file are ready-made test vectors for that
port.

## 10. What is not verified until the owner's phone

- Every accuracy number comes from ASCEND (Hong Kong bilinguals, close microphones, one session's
  channel per speaker) and synthetic voices. These have not been tested:
  - a phone on a table in the owner's room
  - roommates at different distances
  - the owner's learner Mandarin
  - real overlap, laughter, TV
- Thresholds (0.36, 0.26, margin 0.08, confirm 8 s) and the owner formula must be re-checked on
  20–30 minutes of labelled house recordings.
- Owner inference assumes the roommates rarely speak English. A roommate who speaks a lot of English
  lowers the owner's confidence. This is safe, but slower; "this is me" settles it at once.
- iPhone 14 load time, embedding time, memory and CPU next to two live sessions are not measured.
  The simulator figures are a Debug build on a Mac CPU.
- E2's "never voiced to its speaker" and its hold are built in the engine (§7.6) and checked on
  constructed timelines only. Not measured: how often the owner's Chinese is still voiced to them,
  and how often a roommate's translation is dropped (must be near zero), with real voices on the
  phone.
- Whether the model's fp32 Core ML graph keeps identical results on the A15 CPU. The Mac and
  simulator matched to 1e-6.
- Licence: the language means are statistics of a CC BY-SA 4.0 corpus. They are attributed in
  `Modules/SpeakerId/NOTICE.md`; whether share-alike applies to two mean vectors is a question for
  the coordinator.

## 11. Privacy

- **What is stored.**
  - One JSON file: `Application Support/TingSpeakers/voices.json`.
  - Per voice: the centroid vectors (192 numbers overall and per language), seconds heard by
    language, session counts, first and last heard times, the number, the name the owner gave and
    the owner flag.
  - No audio, no transcript, no embeddings of single utterances.
- **Where.**
  - On the iPhone only.
  - The directory is excluded from iCloud and device backups.
  - The file is written atomically with protection "until first unlock".
  - The module makes no network calls. The model ships in the app.
- **Deleted by:**
  - `forget(id)`: one voice.
  - `forgetAll()`: removes the file and every voice.
  - Deleting the app.
- **In memory:** audio segments live only until their embedding is computed (tens of ms) and are
  never written.

## 12. Files

| Path | What |
|---|---|
| `Modules/SpeakerId/src/SpeakerId.nitro.ts`, `src/types/` | the JS contract |
| `Modules/SpeakerId/ios/Core/` | `Fbank`, `SpeechSpan`, `Embedder`, `SegmentAnalyzer`, `SpeakerBook`, `Vector`: shared with the probe |
| `Modules/SpeakerId/ios/SpeakerService.swift` | the queue, the notification bridge, stats, persistence |
| `Modules/SpeakerId/ios/HybridSpeakerId.swift` | the JS entry point |
| `Modules/SpeakerId/ios/SpeakerStore.swift` | the voiceprint file |
| `Modules/SpeakerId/resources/` | `SpeakerEmbedding.mlmodelc`, `LanguageMeans.json` |
| `Modules/SpeakerId/NOTICE.md` | attribution for the model and the means |
| `Modules/SpeakerId/android/` | the "not available" implementation |
| `Modules/SpeakerId/tests/harness/SpeakerId.ios.harness.ts` | the simulator test |
| `src/speakers/` | `attributeTurn`, `voicePolicy`, `speakerLabel`, `TurnSpeakers`; tests in `__tests__` |
| `tools/speaker-probe/` | the probe (its README lists every command) |
