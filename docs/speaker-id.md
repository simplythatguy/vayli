# Speaker identity

Owner: "can detect when different people are talking so that I can understand who is saying what".
The roommates cannot be asked to record samples, so Ting learns voices from what it hears. Nothing is
enrolled. A new voice becomes "Speaker N" after about 13 s of its speech. The owner is found without
being asked. Voices are kept on the phone as numbers only.

`Modules/SpeakerId` (package `app-speakerid`) is a native module of its own. The live engine feeds it
audio in-process. The app reads its decisions through `src/speakers`. Sections 7 and 8 list the
integration steps for the engine and for the app.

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
  engine should flag every reaction run (§7).

## 6. Measured: the module on the simulator (`SpeakerId.ios.harness.ts`)

Run on "Ting iPhone 14" (simulator), Debug build:

- **Parity.** 164 calls replaying one household gave decisions identical to the Mac probe on every
  call: speaker, status and reason. The largest confidence difference was 1.9e-6. So the Mac
  numbers in §5 are the app's behaviour on the same audio.
- **Bundle.** The model is embedded as `NitroUI.app/SpeakerId_SpeakerId.bundle/SpeakerEmbedding.mlmodelc`
  (SwiftPM resources).
- **Cost.** §1, "Bundle and cost".

## 7. Integration: the live engine (`Modules/LiveInterpreter`)

The steps below are iOS. Android needs the same steps once speaker identity exists there (§9).

1. **Keep the microphone ring on whenever identity is wanted.** Today it exists only with
   `enableClipSaving`. It is `MicRingBuffer`, 2 minutes, Int16, 16 kHz.
2. **Post segments from the engine's queue, never the audio thread.** Use
   `NotificationCenter.default.post(name: "TingSpeakerSegment", userInfo:)` with these keys:

   | Key | Type | Value |
   |---|---|---|
   | `pcm` | `Data` | Int16 little-endian samples from `ring.extract(start:end:)` |
   | `startMs`, `endMs` | `Double` | monotonic ms |
   | `utteranceId` | `String` | |
   | `language` | `"en"` / `"zh"` | when known |
   | `isFinal` | `Bool` | |
   | `overlap` | `Bool` | |
   | `budsInEar` | `Bool` | `AudioRouteInfo.budsInEar` with good `budsConfidence` |

   When to post:
   - **Early:** 1.5 s after `tracker.speechStarted` for the utterance's first 1.5 s
     (`startSample ..< startSample + 24000`), with `isFinal: false` and the language if a source
     event has given it.
   - **Final:** at `tracker.speechEnded` for `startSample ..< endSample`, with `isFinal: true` and
     the utterance's spoken language.
   - Skip echo-gated ranges and the Platform player's own playback (the ranges VoiceGuard and the
     own-playback gate already know). The phone's own translated voice must never teach a voiceprint.
3. **Flag overlap.** Set `overlap: true` for an utterance that holds a reaction run (4d, a run in
   the other script by the side not holding the turn) or two scripts in the same second.
4. **Sessions.** Nothing to do. The module already listens for `TingLiveSessionActive`
   (`active: true`) and loads the model then, before anyone speaks.
5. **Read decisions.** Observe `TingSpeakerDecision`, which is posted on the speaker queue; hop to
   the engine queue. Its keys:
   - `utteranceId`, `speakerId`, `likelySpeakerId`, `ownerId` (String, when known)
   - `status`, `reason` (String)
   - `confidence`, `ownerProbability`, `ownerConfidence`, `speechSeconds` (Double)
   - `isOwner`, `isFinal`, `revisesEarlier` (Bool)
   - `startMs`, `endMs` (Double)
6. **E2: do not voice a translation back to its speaker.** This is `voicePolicy` in
   `src/speakers/attribution.ts`; port the same rule. A decision only counts when all of these hold:
   - `status == "confirmed"`
   - `confidence ≥ 0.8`
   - `ownerConfidence ≥ 0.8`

   When it counts:
   - Owner (`isOwner`) and the spoken language is Chinese: drop the EN voice for that utterance and
     keep the English text.
   - A speaker other than `ownerId` and the spoken language is English: drop the ZH voice.
   - In every other case, play as today.

   Use the existing hold: hold the possibly-muted voice from the first translated chunk until the
   early decision arrives, for at most about 300 ms past the decision deadline. If no sure decision
   has arrived, release it. A roommate must never lose a translation to an unsure guess; in the
   simulation `isOwner` never fired on a roommate (0 of 5,211).
7. **Reactions (4d). Built (R2).** Each decision tells `FloorTracker` the utterance's sure voice
   (`confirmed`, confidence ≥ 0.8) or that it is unsure. Two utterances with sure, different voices are
   two runs even in one script, so a roommate's English reaction inside the owner's English, or the
   owner's Chinese reaction inside a roommate's Chinese, is judged like a reaction in the other
   script; an unsure voice adds no boundary (nothing is swallowed). It only catches a reaction said
   as its own utterance of at least 0.6 s; one said over the speaker is inside the speaker's
   utterance and decided `unknown/overlap`. A same-language reaction is decided for the screen only:
   the voice that would translate it is also translating the turn-holder, in one stream, so its
   translation cannot be muted separately and is heard (live-engine §4i). The engine finalises a
   reaction only when the line's own form makes it one; any other short line is a candidate the app's
   core decides (live-engine §4d).
8. **Optional:** add `speakerId?` to `TranscriptEvent` and `ReactionEvent`, from the latest decision
   for the utterance. The app can do the same join itself (§8), so this is not required.

## 8. Integration: the app (`src/app`, `src/screens`, `src/core`)

1. **One instance.** Create `new SpeakerId()` from `src/speakers` and call `prepare()` at launch,
   off the critical path. `isAvailable` is false on Android and under Bun; then keep today's
   language rule everywhere.
2. **Subscribe.**
   - `addOnDecisionListener` → `turnSpeakers.addDecision(d)`.
   - `addOnChangeListener` → `turnSpeakers.setSpeakers(speakerId.getSpeakers())`, then
     `turnSpeakers.applyChange(change)`. Apply each returned `LabelUpdate` to the turn's speaker
     line (§4).
3. **Turn attribution** in the live feed, replacing "side by language":
   - At a turn's first chunk, call `turnSpeakers.openTurn(turnId, utteranceId, spokenLanguage)`
     and use `side`.
   - Call `extendTurn` when another utterance joins the turn, and `closeTurn` when the turn ends.
   - This gives calm-transcript `live-23` (Lin's English leads in English, with "Lin" on her
     speaker line) and `live-25` (the owner's Chinese leads, no spotlight, recorded as "You said
     it").
4. **Speaker line.** Show `label` only: a name, or "Speaker N". The owner's own turns and
   provisional voices show no name. Never show `likelySpeakerId`.
5. **Speakers page** (it already has Merge and Forget):
   - Merge → `merge(fromId, intoId)`.
   - Forget → `forget(id)`.
   - Rename (tap the name) → `rename(id, name)`.
   - "This is me" → `setOwner(id)`.
   - "Not me" on the inferred owner → `setOwner(undefined)`.

   The list comes from `getSpeakers()`: number, name, status, `isOwner`, `ownerConfidence` and
   seconds by language.
6. **Settings → Data.** "Forget voices" calls `forgetAll()`. The privacy sentence must say that
   voices are learned and kept on this iPhone as numbers, never sent (§11).
7. **Learning core.** When a turn's final decision says the owner spoke Chinese, record its words
   as productions (calm-transcript 11.6). Do this only from final decisions with `isOwner`.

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
- E2's "never voiced to its speaker" and the hold timing exist only as rules here. They need the
  engine work in §7 and a measurement of how often the owner's Chinese is still voiced to them, and
  how often a roommate's translation is dropped (must be near zero).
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
