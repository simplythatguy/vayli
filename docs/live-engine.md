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
- **Reconnects (AUDIO-ENGINE, 2026-12-16).** A dropped connection reconnects with backoff (250 ms doubling
  to 8 s, `Backoff`), logged as "connection N ended (reason); reconnecting in X ms, attempt K".
  - A connection resumed from a handle translates again what was in flight when the handle was taken (the
    rotation measurement below). Rotations filtered that repeat; reconnects after a drop did not, so the
    owner could hear a phrase twice after a "Reconnecting". The reconnected connection now gets the same
    filter (`RotationRepeat`) from its setup ("reconnected as connection N from a handle; its repeat … is
    filtered"). Not run against the service: there is no recorded drop to replay.
  - When the app comes back to the front (`UIApplication.didBecomeActiveNotification`: opened again, or the
    phone unlocked with Ting open), a reconnect waiting for its backoff opens at once ("app active:
    reconnecting now, not after the backoff"), and a set-up connection must answer a WebSocket ping within
    1.5 s or is replaced at once ("connection alive, pong in N ms" / "replaced now: …"). A phone that slept
    can hold a socket that is already dead without having been told.
- `contextWindowCompression` is required for long sessions. Without it, audio-only sessions end
  after 15 minutes. Google's docs say a connection lasts about 10 minutes and the server announces
  the end with `goAway`; no `goAway` has been seen here (an 11.3-minute probe connection got none), so
  the real lifetime is unknown. Resumption handles stay valid for 2 hours (docs).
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

### Connection rotation (R1-ENGINE)

Per Google's docs the server ends each connection with `goAway {timeLeft}` (about every 10 minutes;
**never observed here**, see "Not measured" below), and the client opens a new connection that resumes the session with the latest `sessionResumptionUpdate`
handle. Before R1-ENGINE the engine switched the audio to the replacement the moment it was set up
and cancelled the old connection, which still owed the translation of the last second or two.

**What the service does (probe, real key, 2026-12-07).** `probe.ts --rotate-at-ms 14000 --rotation
<mode>` forces the same rotation 14 s into `zh-paragraph` (mid-sentence), then `en-paragraph`. The
clause at the switch is 打扫完以后，我们可以一起走到车站旁边的市场 ("after cleaning, we can walk together to
the market next to the station"). What the owner would hear for it:

| Run | How the old connection ended | English for that clause | Lost | Repeated |
|---|---|---|---|---|
| no rotation | — | After cleaning, we can walk together to the market next to the station | — | — |
| cut ×2 (before R1-ENGINE) | closed at the switch | "After I finish cleaning, After cleaning, I'll go to the market" / "After cleaning, we can go to the market" | "we", "walk together", "next to the station" | "after cleaning" (run 1) |
| drain, `audioStreamEnd`, mid-clause | kept receiving, quiet = any event | "After I finish cleaning, After I finish cleaning, I'll go to the market nearby" | "we can walk together" | the whole clause start |
| drain at a 150 ms pause, `audioStreamEnd` ×3 | kept receiving | "…we can walk together After I finish cleaning, I'll buy fruit" | "to the market next to the station" | "after I finish cleaning" |
| **idle ×2 (shipped)** | **drained on silence** | **"After I finish cleaning, we can walk together to the market next to the train station" / "After cleaning, we can walk together to the market next to the station"** | **nothing** | **nothing** |
| idle, deadline forced 0.5 s after the request (fallback) | drained on silence, mid-sentence | "After I finish cleaning, the kitchen and living room, because we can walk to the market next to the train station together" | nothing | "the kitchen and living room, because" |

What the runs showed, and the official docs explain (https://aistudio.google.com/api-reference/live:
handles are only issued at resumable points, "resumption is not possible at some points in the
session"):

1. **A resumed connection carries on from the last resumable point,** not from the switch. Whatever
   was in flight at that point is translated again by the new connection, and audio between that
   point and the switch reached only the old one.
2. **After `audioStreamEnd` the old connection stops**, dropping words it had heard but not yet
   translated (到车站旁边的市场 was never translated in the pause runs). Fed silence instead, it finishes,
   as it does when a person stops talking.
3. **The old connection keeps sending silent audio**, so "quiet" must mean no voiced audio and no text.
   Counting silent chunks kept the first drain open to its 5 s cap and held the new connection back 3 s.

**What the engine does now** (`RotationPlan` in `Core`, `TranslateSession`; Swift and Kotlin):

- `goAway` makes a rotation due, with a deadline 2.5 s before `timeLeft` runs out (30 s when no
  `timeLeft` is given).
- The replacement is opened only from a handle that arrived after the speaker stopped (600 ms without
  a voiced frame) **and** the connection went quiet (no voiced audio or text for 1 s): nothing is in
  flight in the state it resumes. In a conversation that is the next pause between turns; in the
  probe both sessions rotated in the gap between the two paragraphs (EN at 38.2 s, ZH at 36.4 s).
- At the deadline it is opened from the latest handle anyway (the fallback row: nothing lost, one
  fragment repeated, the new connection's first words about 4 s late because they wait for the drain).
- Once set up, the replacement takes over at the next 150 ms pause (at most 4 s later).
- The old connection is drained on silence: every chunk sent to the new connection is matched by a
  chunk of silence to the old one, until it has sent nothing it still owes for 1.2 s (at most 6 s).
  "Owed" (`RotationPlan.owesOutput`) is voiced audio, output text, or input text **not in the
  session's target language**: before R2 any input text counted, and a probe run (`14-19-24`) shows an
  English session that was hearing English, and owed nothing, held its drain open 3.1 s on input text
  alone, with 10 of the replacement's events waiting.
  The replacement's events wait meanwhile and follow the old one's, so the two never interleave.
- **The replacement's repeat is dropped once it is confirmed to be one** (`RotationRepeat`, R2; rule rewritten in
  R3, R4 and R5, Swift, Kotlin and the probe copy `tools/live-probe/rotationRepeat.ts`). A connection resumed from a
  handle translates again whatever was in flight when the handle was taken, while the drained old connection says it
  too. From the switch, a replacement output piece whose words (English) or Han characters start one contiguous run of
  what the old connection said since the replacement's handle (and one text batch, 1 s, before it; at most the last 120
  units), or continue the run, is only a *possible* repeat: the speaker may say the same words again. It is held back,
  with the audio after it.
  - **What may start a run (R5, council round 5 S-1).** A piece of at least two words or three Han characters may start
    one anywhere in those words. A shorter piece only within 6 units of their end, and never one Han character alone:
    one more output piece is all that arrives within the hold to take a run to the end, and it carries at most 5 words
    or 6 Han units at p95 (979 English and 864 Chinese pieces of the probe runs). Before R5 a two-character piece could
    start a run anywhere in the old words and be held up to 1.5 s. A piece that occurs in the old words but may not start
    a run is delivered at once and the filter goes on.
  - **When it is dropped (R5, Sol round 5).** Every held piece stays provisional until the run is confirmed as a replay:
    it reaches the end of what the old connection said (and is at least 3 words or 4 Han characters), or it is long
    (5 words or 9 Han characters said again in order). Then all its pieces are dropped. Before R5 a piece followed by
    another matching piece was dropped as proof, so a fresh sentence that shared a prefix with the old words lost that
    prefix whenever the prefix arrived in more than one piece (Sol: old "I will wash the dishes."; fresh "I", " will",
    " wash the", " clothes." delivered " wash the clothes."). The long-run length is the shortest that keeps Sol's
    examples: four words would drop the fresh "I will wash the" before " clothes.", seven characters the fresh
    我今天早上买了 of 我今天早上买了面包。 after 我今天早上买了牛奶和鸡蛋。.
  - **When it is delivered.** Everything held is delivered, in order, when a piece diverges from the run, or when the
    oldest held item has waited 1.5 s (output pieces come 1.0 s apart at p50 and 1.33 s at p95 over 1,651 gaps in the
    probe runs). Before R5 the 1.5 s restarted at each matching piece, so "I" at 0 ms and " will" at 1,000 ms were both
    held to 2,500 ms (Sol). Now 1.5 s from the oldest held item is the longest any text or voice waits; on the recorded
    rotations the longest wait was 1,278 ms.
  The first piece that matches nothing ends the filter, as does 10 s after the switch (what is held then is delivered).
  Input transcripts and other events pass at once.
  - **New words said again (R6, council round 6 Sol 3).** Matching words cannot tell a replay from a new sentence that
    begins the same way (Sol: old "I will wash the dishes tonight.", fresh "I will wash the dishes" + " tomorrow."; R5
    delivered " tomorrow." alone, and a higher threshold only moves the failure). What can is what each connection
    *heard*. A replay translates audio from before the switch, which the replacement never transcribes: on every
    recorded rotation its first input piece continues where the old connection's input stopped (pause runs: old
    站旁邊的, replacement 買一個; drain: old 一起走到車, replacement 旁邊的; deadline 14-20-44: old 掃完以後, replacement
    我們可以). New words are transcribed by the replacement before it translates them (all 221 translation starts of the
    probe runs came after the session's own transcript of the line). So new words that match the old words can only be
    the speaker saying those words again, and then the replacement's own input shares them with the old connection's
    input. The rule: a run is confirmed as a replay only while the replacement's input since the switch shares no run of
    two words or two Han characters with the old connection's input since 4 s before the handle (its output since the
    handle translates input up to 2.5 s older: on the recorded rotations a translation piece came 1.25-2.5 s after its
    source piece). Once it does, everything held is delivered at once, in order, and the filter ends: the owner may hear
    a repeat rather than lose new words to one. That is the intent, not a guarantee: what was measured is 0 ms of new
    voice cut on the recorded rotations, and two constructed cases still lose words under R7 (below): an output piece
    that arrives before its own input transcript (the reviewer's input 300 ms late: " I will wash the dishes" dropped; heard
    since R8, below),
    and words said again that the replacement translates before its first input piece (taken as a replay; never
    recorded: 0 of 60 lines and 0 of 221 starts had output before input). Word matching stays as the supporting evidence (a run must still match the
    old output to be dropped). What did not decide: the time the output arrives (replays came 2.1-2.9 s after the switch
    on the pause and cut runs, new output from 2.8 s), and when the old output came after the handle (replayed pieces
    came up to 1.84 s after it, a piece never replayed 2.37 s after it on the same clip, but a translation can follow its
    source by 1.25 s, so no time cut separates them).
    **Recorded runs** (`repeat-replay.ts`): the replacement's input first shares a run with the old input 13.5-14.6 s
    after the switch on the probe pause, cut and drain runs (the paragraph comes back to words said before), 5.5 s on
    the deadline run 14-20-44, after its replay was decided (its first new piece came at 5.0 s), and never on the idle
    runs; so every recorded drop stands: repeat voice heard 4,296 ms, new voice cut 0 ms, either 4,193 ms heard and 0 cut,
    as under R5. The two simulator rotations recorded no per-connection input and are unchanged.
    **Attacked** (tests in `tests/swift`, `tests/kotlin/RotationCheck.kt`, `tools/live-probe/tests/rotationRepeat.test.ts`):
    Sol's case in three batchings, and the same in the Chinese session (old heard "I will wash the dishes tonight.", said
    我今晚洗碗。; replacement hears " I will wash", says 我今晚 + 洗碗。): delivered whole. The same pieces with the replacement
    hearing other words (我们一起): still dropped. A sentence across the switch (the old connection heard 这个周末我们一起去
    and said "This weekend, let's go"; the replacement heard 超市买菜吧。): the part said again is dropped, " to the
    supermarket to buy groceries." heard. A new sentence with the same opening 3 s later (我今天早上 + 买了面包。 after
    我今天早上买了牛奶和鸡蛋。): heard whole. A held possible repeat is released the moment the replacement hears words
    again. **What it does not survive:** two units heard again by chance (的市 in 站旁边的市场) let a replay through (heard
    twice, the least harm; on the recorded runs the first chance match came 5.5 s after the switch, after the replays);
    a new sentence whose source shares no two units with the old input yet translates to five or more of the old words
    in order (a paraphrase of what was just said) is still dropped; the same words written in another script by the two
    connections (們 / 们) do not count as heard again. The rule depends on the replacement's input arriving before its
    output, as measured; not checked live in R6 (no key).
  - **R7 (council round 7, A-1): the replacement's first input, not its words, decides.** The R6 rule still compared
    words, and two cases defeated it: a paraphrase (old heard 今晚我来洗碗 and said " I will wash the dishes tonight."; the
    replacement hears 碗明天再刷吧, no two characters in common, and says " I will wash the dishes" + " tomorrow.": R6 dropped
    the first piece), and an input transcript arriving 300 ms after the first output piece. Now no word of the input is
    compared. A replay translates audio from before the switch; the replacement cannot translate new words before it has
    transcribed them. Measured on the nine hand-labelled runs (`tracker/score.sh --parts --lags`, column 14): for all 60
    lines, the session's first transcript piece that could hold the line (600 ms or more after the line began) came before
    the line's first translation piece, by 103 ms at least (p50 about 1.3 s); the probe runs gave 221 of 221 translation
    starts after the session's own transcript. So the order is reliable enough to decide on: a run can be confirmed as a
    replay only from output that arrived before the replacement's first input piece with words plus 100 ms
    (`RotationRepeatRule.inputLeadMs`); the first output after that ends the filter and everything held is delivered.
    `TranslateSession` no longer keeps the old connection's input. Swift, Kotlin and the probe copy.
    **Recorded rotations** (`bun tools/live-probe/repeat-replay.ts`, now printing when the replacement's first input came):
    repeat voice heard 5,296 ms (R6 4,296), new voice cut 0 ms, either 4,193 ms heard and 0 cut; 0 of 335 new text pieces
    held. The 1,000 ms more is 14-11-18 en: its replacement's first input came at 2,467 ms, before its replay ("a bit
    dirty. After cleaning,", 2,911 ms), so that replay is heard again. In the other recorded replays the first input came
    with or after the last repeated piece (14-07-39 and 14-20-44: all at 5.0 s, events held back by the drain), or before
    a replay that R6 already let through (14-13-31, 14-14-38).
    **Attacked** (tests in `tests/swift`, `tests/kotlin/RotationCheck.kt`, `tools/live-probe/tests/rotationRepeat.test.ts`):
    Sol's case in three batchings and in Chinese: heard whole; the reviewer's paraphrase: heard whole; output 100 ms after
    the first input: heard; a replay before any input: dropped; the same replay after the first input: heard (a repeat);
    a sentence across the switch, said-again part before the replacement's input: dropped, new part heard; an input with no
    words (a lone mark) starts nothing. **What it does not survive:** the reviewer's late input (the first output piece
    300 ms before the input it translates): that piece is taken as a replay and dropped, " tomorrow." heard (R8: heard
    whole, next bullet). Output before
    its own input was never recorded (0 of 60 lines, 0 of 221 starts); the test keeps the case to show the behaviour. A
    replay that comes after the speaker has begun again is heard twice (the least harm), as in 14-11-18.
  - **R8 (council round 8, Sol Accuracy 1): no input yet is not proof of a replay.** R7 still dropped output that came
    before the replacement's first input (Sol: old "Please leave the door open tonight.", fresh "Please leave the door
    open" with its input 300 ms later: the prefix dropped, and all 500 ms of its voice when the voice came first). Now a
    run confirmed as a replay while the replacement has heard nothing is held, text and voice, with everything after it,
    for `inputGraceMs` = **1,200 ms** from the piece that confirmed it. An input piece with words in that time delivers
    everything held, in order, and ends the filter (a repeat may be heard); otherwise the run is dropped as before and
    what waited behind it goes through the filter as it would have. Why 1,200 ms: output before its own input was never
    recorded, so its input would be in the session's next input piece, and a session's input pieces during speech came
    1,001 ms apart at p50 and 1,200 ms at p95 (2,425 gaps under 3 s in the probe runs); it stays under the 1.5 s hold. A
    piece of a run that arrived before a grace that passed with no input is decided with that run (a continuation does not
    start a grace of its own). Swift, Kotlin and the probe copy; the tests that expected the loss now expect the words
    heard: the late input (with voice), Sol's case (voice before text), a replay with input 600 ms after it (heard, a
    repeat) and 1,300 ms after it (dropped), the sentence across the switch with its input 100 ms later (the said-again
    part heard twice) and 1,300 ms later (dropped).
    **Recorded rotations** (`bun tools/live-probe/repeat-replay.ts`): every recorded replay came after its replacement's
    first input or in the same released batch behind it, so nothing changes: repeat voice heard 5,296 ms before and after,
    new voice cut 0 ms before and after, either 4,193 ms heard and 0 cut; 0 of 335 new text pieces held. The longest any
    item waited rises from 444 to 1,200 ms: the simulator run 15-10-51 recorded no input at all, so its replay now waits
    the grace before it is dropped (voice not heard either way). **What it costs:** a replay before any input that is
    followed within 1.2 s by the replacement hearing new speech is heard twice; a fresh sentence whose output precedes its
    input by more than 1.2 s is still dropped; and anything after a run that waits is held up to 1.2 s more (at most
    about 2.7 s from the run's first piece). The phone run must show whether output ever precedes its own input after a
    rotation (`input|output <target> connection <n>` log lines) and by how much.
  **Batching.** Tests in `tests/swift`, `tests/kotlin/RotationCheck.kt` and `tools/live-probe/tests/rotationRepeat.test.ts`
  split the same sentence at every piece boundary (16 splits of each English sentence, 512 and 4,096 of the Chinese
  ones), with the
  pieces together, 300 ms apart and 1,000 ms apart: the fresh sentences ("I will wash the clothes." after "I will wash
  the dishes."; 我今天早上买了面包。 after 我今天早上买了牛奶和鸡蛋。) are delivered whole in every split at every cadence; a
  replay arriving together is never heard out of order, and is dropped whole when every piece but the last is two
  words or three characters or more. The R4 filter fails the English case (it delivers " the clothes." for the
  one-word split), the oldest-deadline case and the S-1 case (checked by compiling the R4 `RotationRepeat.swift`
  against the new tests).
  **Audio** belongs to the text piece before it (the model sends text first: 264 of 277 voiced onsets in the
  probe runs). It is cut only where it is positively a repeat's: between two dropped pieces, and after a dropped piece
  that ends the run up to the next piece, less the last 850 ms of voice before that piece (a piece's voice began before
  its text by up to 830 ms, 13 of the 277 onsets); items with no voice at the front of those 850 ms (silence, a lone
  punctuation mark) go with the dropped piece. Voice before the replacement's first text waits for that text and shares
  its fate. No duration estimate is used.
  **Measured on every recorded rotation** (`bun tools/live-probe/repeat-replay.ts`: the nine probe rotations of both
  sessions with their audio, and the two simulator rotation runs, which recorded text only and get synthetic voice at
  the probe runs' median 301 ms a word; held items are released at their deadline in time order). The repeat pieces of
  each run were read by hand; "either" is the last 850 ms of voice before the first new piece, which may be that
  piece's voice:

  | Run (policy) | R3 rule: repeat heard / new voice cut / either heard, cut (ms) | R4 rule | R5 rule | Repeat text heard, R5 |
  |---|---|---|---|---|
  | 14-06-32 en (cut) | 0 / 0 / 500, 0 | 0 / 0 / 500, 0 | 0 / 0 / 500, 0 | "After cleaning," (reworded, never matched) |
  | 14-07-39 en (drain) | 670 / 0 / 630, 0 | 0 / 0 / 630, 0 | 0 / 0 / 630, 0 | none |
  | 14-11-18 en (pause) | 250 / 0 / 320, 250 | 0 / 0 / 570, 0 | 0 / 0 / 570, 0 | none |
  | 14-13-31 en (pause) | 350 / 0 / 230, 370 | 0 / 0 / 600, 0 | 350 / 0 / 600, 0 | "After I finish cleaning," |
  | 14-14-38 en (pause) | 630 / 0 / 500, 120 | 0 / 0 / 620, 0 | 630 / 0 / 620, 0 | "After I finish cleaning," |
  | 14-20-44 en (idle, deadline) | 0 / 0 / 670, 0 | 490 / 0 / 670, 0 | 0 / 0 / 670, 0 | none |
  | 15-10-51 en (simulator run 2) | 4,823 / 0 / 603, 0 | 3,316 / 0 / 603, 0 | 3,316 / 0 / 603, 0 | "colleague… in the evening, maybe we can watch a movie together." |
  | 12-25, 18-06, 19-24 (probe), 15-07-45 (simulator run 1); every Chinese session (nine) | 0 / 0 / 0, 0 | 0 / 0 / 0, 0 | 0 / 0 / 0, 0 | no repeat |
  | **Total** | **6,723 / 0 / 3,453, 740** | **3,806 / 0 / 4,193, 0** | **4,296 / 0 / 4,193, 0** | |

  New voice cut is 0 ms on every recorded run under all three rules. R5 hears 490 ms more repeated voice than R4: in the
  two pause runs "After I finish cleaning," never reaches the end of the old words (they went on "we can walk") and is
  four words, so it is delivered; R4 dropped its "After" only because a matching piece followed it, the rule Sol's
  example shows drops fresh words. In 14-20-44, "the kitchen and living room," is five words said again and is now
  dropped whole. Fresh speech held by the filter on these runs: 0 of 335 new text pieces under R4 and under R5 (no new
  piece of a recorded rotation started a run), so the S-1 change shows only in the constructed case: 我们 far from the end
  of the old words, held up to 1.5 s by R4, delivered at once by R5.
  A rotation at a quiet moment is untouched (the old connection said nothing after the handle).
- Every event carries its connection's number (1, 2, … per session), and the engine logs each
  transcript as `input|output <target> connection <n> -> <utteranceId>` (category `engine`), and each
  rotation step with connection numbers (category `session`), so a late or misplaced line can be traced
  to the connection and utterance it came from.
- `PlaybackStats.rotations` counts rotations. Debug builds can force one:
  `defaults write com.simplythatguy.vayli TingForceRotationAfterMs 14000`.

**On the simulator** (the real engine, `LiveInterpreter.ios.harness.ts`, `CLIP=long`, real key,
`TingForceRotationAfterMs 14000`, two runs, 2026-12-07; the session log category `session` now logs
every step):

- Both sessions rotated (`PlaybackStats.rotations` 2, both runs). No idle moment came in `long.wav`'s
  1.5 s gaps, so both replacements opened at the 30 s deadline (44 s, mid-paragraph) and switched
  2.9 s later at a pause.
- Run 2: the paragraph's English came through whole ("…After that, we can walk together to the market
  near the station…") **but its last sentences were repeated** after the switch, and the English
  drain ran to its 6 s cap (27 events of the new connection held back), so that part was up to about
  6 s late. Lag over the run p50 / p95 1,614 / 3,516 ms; the four conversation lines after it were
  right and on time (1.6–3.5 s).
- Run 1 (before the session log existed): the same paragraph also came through whole, but the Chinese
  translation of the next English line arrived 25 s late (lag 13.7 s on the line after it), and that
  line's own translation was not shown. The cause was not found; it did not recur in run 2.
- So the deadline path, which a conversation without a 2 s pause will take, costs a repeat and a
  delay of up to the drain cap. The idle path costs nothing (probe). Which one the phone sees depends
  on the real `timeLeft`, still unmeasured.

**R2: where the deadline path's delay comes from, from the recorded runs** (no live key was available
for this round, so nothing below is a new live run; the Swift and Kotlin tests replay the recorded pieces):

- **The 6 s delay is the old connection still talking, plus the repeat.** In both recorded deadline
  rotations mid-paragraph the old connection was genuinely translating audio heard before the switch
  until close to the cap: probe `14-20-44` (EN), voiced output until 4.7 s after the switch ("…the
  floor is really dirty. After I finish cleaning,"), first silent chunk at 4.95 s; simulator run 2,
  last sentence "…watch a movie together in the evening." 4.9 s after the switch, cap at 6.0 s. A
  shorter end rule does not help: on 46 recorded probe runs, ending a translation after 600 ms of
  silent chunks (with clause-ended text and no input for 1 s) ended 6 of 183 translations early, the
  1.2 s rule 3 of 172; it would save 0.4–0.6 s. What made the wait cost the owner is that the
  replacement's first seconds repeated the old connection's last words: 2.25 s of voiced audio in the
  probe ("the kitchen and living room,"), a whole sentence on the simulator ("colleague… on Sunday,
  I'll probably sleep in, and in the evening, maybe we can watch a movie together."). That repeat is
  now dropped when what follows shows it is the same words in the same order (`RotationRepeat`, above):
  in the probe case "the kitchen and" and its voice are dropped and " living room," is heard (R4 table
  above). On the simulator the replacement reworded and reordered the
  sentence ("colleague… on Sunday", "in the evening, maybe we can watch a movie"), so since R3 it is
  heard again rather than risk dropping new words. Not yet measured end to end with a live key.
- **The 25 s late line (run 1) is the replacement connection's own lag, not the client.** Run 1's
  record (`results/simulator-2026-12-07T15-07-45-552Z.json`): the rotation was forced 14 s in, so the
  deadline fell inside the Chinese paragraph (44 s), where the Chinese session is silent. Its
  replacement transcribed the next English line on time (source text 1.6 s after the words, 54.8 s)
  but its translation began 24.3 s later (77.5 s), arriving piece by piece at the normal 1 s cadence,
  not in one burst as held-back events are released, so the client did not hold it. The line after
  ("Sure, I can cook tonight…", said at 65 s) would then be due around 90 s, after the clip stopped
  (88.8 s), which is why "the next translation was missing". The app attached the late translation to
  that newer English utterance, the one waiting for a translation when it came. Why the server lagged
  is unknown; it did not recur in run 2 or in the probe, and every handle in the probe runs was
  resumable. The connection and utterance logs above are there to confirm it on the next long run.
- **Where a translation goes (`UtteranceTracker.translation`, Swift and Kotlin; R4, rebuilt in R5).** R3 decided between an
  overdue line and a newer one by the connection's known lag and failed both ways (council round 4). R4 held such a
  piece off screen and, when its text did not decide, placed it on no line, but left the overdue line owed: the next
  piece met the same overdue line and a newer one on time, was undecided again, and so on, so one skipped line or one
  stall blanked every later line on that side (council round 5, A-1: the reviewer's three timelines left lines 1-5,
  1-14 and 2-8 empty, and the third put line 2's text under line 1). R5 keeps, per session, everything that can leave a
  line owed (`UtteranceTracker.Lane`), and each of these ends by itself:
  1. **Order.** A session translates what it heard in order: the oldest open line in another language comes first,
     including one closed after 8 s with no translation that this session owes (awaited at most 45 s after its speech;
     run 1's late translation came 24.3 s late). A line older than one this session already translates is passed.
  2. **Own transcript.** Only lines the session has transcribed are candidates (all 221 translation starts of the probe
     runs came after the session's own transcript of the line).
  3. **Length, both ways.** A piece is at most 2.6 units (words, Han characters) per unit of its line plus 1 (360 line
     and sentence pairs of the probe runs). And, for a final line of one clause (no punctuation inside) and a
     translation whose first sentence has ended, at least 0.5 (English to Chinese) or 0.25 (Chinese to English) units
     per unit, less 1: whole translations of the probe runs are at least 0.80 and 0.38 of their source
     (`bun tools/live-probe/length-pairs.ts`: 83 and 42 distinct pairs, none outside the bounds). A first sentence of a
     longer line can be far shorter (down to 0.07 of a paragraph), so no other line is judged by the lower bound.
  4. **Timing, last.** A line with no translation is on time while the piece comes within 4 s of its speech, or within
     the connection's known lag plus 2.5 s. A line's first translation text came 3.2 s after its speech at p95 over 147
     probe clips (6.8 s at most); consecutive clips' lags differed by 0.3 s at p50, 0.95 s at p90 and 2.2 s at most (74
     pairs). The lag is learned from a line's first piece when no newer owed line was also on time for it (an ambiguous
     placement teaches nothing), and forgotten at a rotation (a new connection number).
  5. **Undecided.** When the oldest owed line is overdue and a newer one is on time, the model may have skipped the old
     line or the connection may have stalled; timing cannot tell which. The piece is held off screen (its voice plays)
     until its first sentence ends or 4 s pass. Then the one line its length and question mark fit gets it (first
     sentences that ask agreed with their lines in 213 of 213 sentence pairs), and every owed line before that one is
     passed. If no single line fits, it goes on no line, the late line is passed, and its further pieces follow it there.
     **Passing is per session (R6, council round 6 Sol 1).** A session's decision passes only lines in a language it
     translates; a line in its own target language is the other session's, and only that session's output can retire
     it. Before R6 a skip or stall decision of one session closed every older line without a translation, so in a
     conversation in both languages the other session's late line was closed and its translation went one line down or
     on no line (the Sol 1 timeline: an English line skipped by the Chinese session while the Chinese line before the next
     English line is 16 s late; 144 constructed variants, 66 pass before, 144 after). The R5 test of run 1's replay had
     this in it: the Chinese session's decision retired the Chinese line U4 and its English translation went on no line;
     the test now checks that U4 keeps it.
  6. **Backlog or skip.** The first sentence after one placed on no line settles the rest. The skip reading: the held
     sentence was the oldest newer line it was on time for, and this one is the next owed line's, both at the
     connection's usual lag (its known lag, else the first of the two) within 1.25 s, and of a length that line allows;
     at most two lines in a row are read as skipped (three or more is one stall). If it holds, every line up to the
     held sentence's is passed. Otherwise, if it comes within 3 s of the last piece and its lag on the next owed line is at
     least 1 s shorter than the late line's (the output running ahead of the speech, which only a stalled connection
     catching up does), it is the next line's translation (between two lines' translations with the second already said,
     the probe runs show gaps of at most 2.5 s, 15 cases). Else the skip reading.
  7. **Read-backs (rebuilt in R6, council round 6 UX-1 and Sol 2).** A read-back is a session saying a line back in that
     line's own language; an answer is a translation of a different, newer line, and it often reuses the question's
     words (你吃饭了吗？ then "I ate." gives 我吃了。; "I bought milk." then 我买了鸡蛋。 gives " I bought eggs."). Before R6 a
     piece was a read-back when it matched recent same-language words (a run of two words or three Han characters, or all
     but one in order) whatever else was owed, so both of those answers were silenced, and the line stayed owed and
     blanked the next answer too. Now ownership decides first:
     - **A line in the other language is owed, on time and fits the piece.** The piece is that line's translation unless
       it is the whole of a line said before that owed line in the session's own language (comparing only the line's
       words in that language) and asks if the line asked, states if it stated. A piece that is only the opening of such
       a line is held off screen (its voice is heard) until its sentence ends, at most 4 s: a read-back if the whole
       sentence is that line, or its opening of at least six words or eight Han characters; otherwise it goes where any
       sentence goes. Evidence: in the nine labelled probe runs, every read-back that came while such a line was owed
       was a whole short line said before it (" Yeah,", " No way.", " Definitely.", 没错。, " How much?", " When?");
       read-backs of longer lines (none while a line was owed) opened with the line's first 4 words or 4-5 Han
       characters, once 16. An answer can open the same way (明天上午 + 我不在。 after 明天上午你在家吗？), which is why the
       opening is decided on the whole sentence, not its first piece.
     - **Otherwise** the R5 rule: the whole line, a run of two words or three Han characters, or all but one of three or
       more units in order, a line the session has not passed and is on time for.
     - A read-back continues only while its sentence has not ended (before R6 any run of the same line within 3 s
       continued it, so " Noodles." after the read-back " Do you want rice or noodles?" was silenced).
     **Attacked** (`conversations.ts --echoes`: 25 question-and-answer pairs in both directions, with 了 and 吗, the same
     verb, "Yes, …" answers, numbers said back, an answer that is a part of the question or opens like it; the answer
     1.3, 1.8, 2.5 and 3.5 s after the question; lags 1.6, 2.4 and 3 s; the answer's translation as the model's pieces,
     as one piece and split after every unit; the question not said back, said back whole, and said back in two pieces;
     four ordinary lines after): 5,904 of 5,904 conversations end with every line's own translation (R5: 4,440). The
     reviewer's probe (`run/council/r6-probes/p1`) now gives every line its own translation in both directions (R5: "I
     ate.", "I'm home tomorrow." and 对，去商店。 empty, and the line after 对，去商店。 empty too). The recorded read-backs
     are still caught (the recorded-run score below did not lose a line).
     **What it does not survive:** an answer whose translation is the whole of the question said before it, with the
     same question mark ("Okay." then 好的 gives " Okay.": silenced); an answer that opens with six or more words of the
     question and says nothing else; a read-back of a line said after the owed line (taken as the owed line's
     translation, a wrong translation under that line); and a read-back of a long line arriving while a line is owed whose
     sentence is not the line's whole or its six-word opening (shown under the owed line). None of these is in a recording.
     **Late read-backs (R6B).** Three recorded read-backs came after the horizon (4 s from the line's start, or the lag plus
     2.5 s) and landed on lines: 他说明天… (ack-zh-spaced, 1.7 s after its line ended, 4.5 s after it began); 可是 + 我明天上午 +
     … (a read-back whose first piece, two Han characters, was too short to recognise, so its sentence followed it onto a
     line); " My cousin is coming…" and " She's staying with us for two nights." (ack-questions, the English session 10 s
     behind, 6.9 s and 4.2 s after their lines ended; the second said with a contraction its line did not have). Now:
     a line of at least 4 words or 5 Han characters stays a candidate until 8 s after it ended (`readBackLateMs`), but
     only for what a short answer cannot match by chance: the whole line, a held opening of it (of two units or more),
     or a run of at least 4 units (`lateRunUnits`); with a line owed, long lines said after the owed line count too (" The ticket was only $20."
     said back while 多少钱？ was owed: the case listed above as not survived, now caught for long lines only, so "Okay."
     after a later "Okay." is still a translation); English contractions compare in full (she's = she is, don't = do
     not); a piece of two Han characters that opens a recent line is held to its sentence end and decided by the rule
     for a session with nothing owed (a run, or all but one in order: 所以你能帮我开一下门吗？ says back 所以你能不能帮我开一下门?);
     and a piece without letters (" $20.") continues a read-back in progress. All three recorded cases are caught now except
     ack-zh-spaced's 早上五点 (the model said back 上午50点 as 早上五点: no run of the line), which still lands under the
     line after. The 25 echoing pairs (`--echoes`, 5,904 conversations) all pass, as before.
  **Constructed conversations** (`bun Modules/LiveInterpreter/tests/conversations.ts` writes
  `tests/fixtures/conversations.tsv`; replayed by `tests/swift/Conversations.swift` and `tests/kotlin/TrackerLateCheck.kt`):
  36 conversations, 465 lines (R6; R5 had 23 and 269), each with one odd event: the reviewer's three timelines and their stall (probe d); a skip
  at the first line, in the middle, twice in a row, twice apart, with lines 3.5 s and 7 s apart; stalls of 6 s, 8.5 s
  (also with lines 3.5 s apart) and 25 s with the backlog after them; a rotation with no stall, a 6 s stall at a
  rotation, run 1's persistent 24.3 s lag after a rotation, a skip right after a rotation (no known lag); a skip before
  a question; short lines ("Okay.", "Yes.", "Really?") skipped or after a skipped long line; two languages with a skip
  or a stall on one side; and since R6 alternating conversations with an event on each side at once (Sol 1's timeline
  and its neighbours), echoing answers in both directions, a question said back in two pieces while its answer is owed,
  and recorded-style read-backs while the other side is owed. The check: every line except the event's line and the
  next on its side ends with exactly its own translation (none for a skipped line), and no line shows any of another
  line's text. Swift and Kotlin pass all 36; the R5 tracker (c095af6) passes 27. Read-backs in a conversation are
  written as the session's output in its own language (`readBacks`).
  **Two sides at once** (`conversations.ts --random-both <n> <seed> <file>`, R6: lines 2.5-7 s apart in either language
  at even odds, echoing pairs and read-backs of short lines at random, an event on an English line and one on the
  nearest Chinese line at once): 486 and 491 of 500 (seeds 1 and 2; R5: 419 and 407). The 23 left are the residuals
  below (a skipped line showing the next line's translation when lines are under about 4 s apart, a long stall's backlog
  landing on the next line). The single-event random suite (`--random 500`, seeds 1-6): 2,992 of 3,000 before and after
  R6, the same 8 failing. Swift and Kotlin fail the same number on every suite (`tests/swift/conversations/run.sh`, and
  `TrackerLateCheckKt <file> random` on the JVM).
  **Random conversations** (`conversations.ts --random <n> <seed> <file>`: 10-19 lines 3-8 s apart, a third of them
  short or Chinese, a lag of 1.6-2.7 s varying ±0.5 s line to line, never under the 1.6 s measured, one event: a skip,
  two skips, a stall of 6-26 s, a stall of 5-11 s at a rotation, or a skip at a rotation; judged as above): 2,894 of
  2,900 pass over six seeds; Swift and Kotlin fail the same six. Two seeds (1,000 conversations) were first run after
  the rules were set and passed 997; the last change (the length check in the skip reading) came from one of their
  failures, and they now pass 998. 20a6ac8 passes 1,350, b809d0d 1,825. The six: three where a stall's backlog
  sentence lands in front of a short reply's own translation ("请不要把鞋子放在走廊上。好的。", two of them at a rotation;
  one of these runs on into the next two lines); two where a later line is left empty; one where a skipped line shows
  the next line's text because it came within 4 s of the skipped line's speech (the lines were about 3 s apart), so
  the skipped line was still on time and order decided.
  **Recorded conversations** (`sh Modules/LiveInterpreter/tests/swift/tracker/score.sh`: the nine probe runs with clip
  timings, mix-words, mix-overlap and the seven ack-* clips, 237 translation pieces, each labelled by hand with the line
  it translates in `tests/swift/tracker/oracle/`; a line is own (all its pieces, nothing else), partial (some, nothing
  else), none, or wrong (it shows a piece of another line)):

  | Run | b809d0d: own / partial / none / wrong | 20a6ac8 | R5 |
  |---|---|---|---|
  | mix-words | 5 / 0 / 0 / 0 | 5 / 0 / 0 / 0 | 4 / 1 / 0 / 0 |
  | mix-overlap | 0 / 1 / 0 / 1 | 0 / 1 / 0 / 1 | 0 / 1 / 0 / 1 |
  | ack-zh-para | 2 / 1 / 0 / 3 | 2 / 1 / 0 / 3 | 3 / 1 / 0 / 2 |
  | ack-en-para | 1 / 0 / 1 / 4 | 1 / 0 / 2 / 3 | 1 / 0 / 3 / 2 |
  | ack-turns | 5 / 0 / 0 / 3 | 5 / 0 / 0 / 3 | 7 / 0 / 0 / 1 |
  | ack-zh-spaced | 2 / 1 / 0 / 5 | 2 / 1 / 0 / 5 | 6 / 0 / 0 / 2 |
  | ack-en-spaced | 2 / 2 / 0 / 4 | 2 / 2 / 0 / 4 | 4 / 2 / 0 / 2 |
  | ack-short | 4 / 0 / 0 / 4 | 4 / 0 / 0 / 4 | 5 / 1 / 0 / 2 |
  | ack-questions | 6 / 0 / 0 / 8 | 6 / 0 / 0 / 8 | 7 / 1 / 1 / 5 |
  | **Total** | **27 / 5 / 1 / 32** | **27 / 5 / 2 / 31** | **37 / 7 / 4 / 17** |

  Most of the R5 gain is read-backs no longer shown under the next line. The R5 text said the 17 wrong lines left were
  the replay's cutting more than placement. R6 checked that and it is mostly not so:
  **Segmented by the engine's own voice activity (R6).** `score.sh` now makes the lines the way the engine does:
  `VoiceActivity` (600 ms hangover) over each clip's audio in 40 ms chunks, a start stamped at its first voiced frame
  and reported 30 ms later, an end stamped at its last voiced frame and reported when the hangover runs out; a line is
  scored against the clip parts its speech covers (`--parts` gives the R5 replay). The scorer also no longer counts a
  piece labelled for no line as owed (R5 on the parts now reads 37 / 7 / 5 / 17).

  | Run | lines (VAD) | R5, VAD: own / partial / none / wrong | R6, VAD | R6, parts |
  |---|---|---|---|---|
  | mix-words | 5 | 4 / 1 / 0 / 0 | 5 / 0 / 0 / 0 | 4 / 1 / 0 / 0 |
  | mix-overlap | 1 | 1 / 0 / 0 / 0 | 1 / 0 / 0 / 0 | 0 / 1 / 0 / 1 |
  | ack-zh-para | 1 | 1 / 0 / 0 / 0 | 1 / 0 / 0 / 0 | 3 / 1 / 1 / 2 |
  | ack-en-para | 1 | 1 / 0 / 0 / 0 | 1 / 0 / 0 / 0 | 1 / 0 / 3 / 2 |
  | ack-turns | 7 | 4 / 1 / 1 / 1 | 4 / 1 / 1 / 1 | 7 / 0 / 0 / 1 |
  | ack-zh-spaced | 8 | 6 / 0 / 0 / 2 | 6 / 0 / 0 / 2 | 6 / 0 / 0 / 2 |
  | ack-en-spaced | 8 | 4 / 2 / 0 / 2 | 4 / 2 / 0 / 2 | 4 / 2 / 0 / 2 |
  | ack-short | 4 | 0 / 3 / 0 / 1 | 0 / 3 / 0 / 1 | 5 / 1 / 0 / 2 |
  | ack-questions | 14 | 7 / 1 / 1 / 5 | 7 / 1 / 1 / 5 | 7 / 1 / 1 / 5 |
  | **Total** | **49** | **28 / 8 / 2 / 11** | **29 / 7 / 2 / 11** | **37 / 7 / 5 / 17** |

  Voice activity joins the paragraph clips (mix-overlap, ack-zh-para, ack-en-para: reactions said over or right after
  the paragraph) into one line each, and in ack-short each reply into the line before it (turns 300 ms apart, under the
  hangover): that is the engine's own segmentation, and one line carries one translation, so the second language's
  translation of a joined line is not shown (ack-short's three partial lines, ack-turns' first). ack-zh-spaced,
  ack-en-spaced and ack-questions segment exactly as their parts. R6 left 11 wrong lines there: 6 where a new line's first
  source piece went to the line before, 3 late read-backs, 1 translation closed during a stall, 1 misheard reaction.

  **Where a source piece goes (R6B-SOURCE).** Before, a source piece went to the newest line that began at least 900 ms
  before it (`sourceLagMs`). The lag between speech and its source text, measured on every recorded probe run whose audio
  can be rebuilt (`sh Modules/LiveInterpreter/tests/swift/sourcelag/run.sh`: 46 runs, the engine's `VoiceActivity` over
  the stream each run sent; a line's first and last units found by text in each session's input, Traditional read as
  Simplified; 83 edges unmatched because the speech was misheard or said as digits):

  | edge | spoken | session | n | min | p5 | p50 | p95 | max (ms) |
  |---|---|---|---|---|---|---|---|---|
  | first words after the line began | en | en | 95 | 647 | 907 | 1422 | 1854 | 2424 |
  | | en | zh-Hans | 102 | 695 | 798 | 1384 | 1875 | 2113 |
  | | zh | en | 93 | 721 | 876 | 1467 | 1996 | 3157 |
  | | zh | zh-Hans | 102 | 671 | 786 | 1480 | 2016 | 2312 |
  | last words after the line ended | en | en | 97 | 537 | 602 | 1006 | 1493 | 1884 |
  | | en | zh-Hans | 103 | 556 | 627 | 998 | 1498 | 1573 |
  | | zh | en | 96 | 518 | 568 | 1050 | 1530 | 2958 |
  | | zh | zh-Hans | 103 | 538 | 564 | 1128 | 1551 | 1804 |
  | a piece after the line ended that did not hold its last words | en | both | 83 | 4 | 17 | 395 | 498 | 651 |
  | | zh | both | 69 | 43 | 116 | 388 | 623 | 1685 |

  The 3157, 2958 and 1685 ms values are one run (03-40-44) whose Chinese transcript stalled. Speech rate per line: at most
  6 units a second (真的吗, 500 ms), 2.5-4.8 for longer lines. Sessions send pieces about once a second, so a new line's
  first words usually share a piece with the previous line's last words or come in the next one; with lines 0.6-1.3 s
  apart (the usual gap between turns) timing alone cannot place them, which is why 900 ms failed one way and any single
  number fails the other. `UtteranceTracker.sourcePlacement` (Swift and Kotlin) now decides in the brief's order:
  1. **Voice activity and the measured lags.** A line is a candidate if it began at least 600 ms before the piece
     (`sourceHeadMinMs`, measured minimum 647), ended at most 1.9 s before it (`sourceTailMaxMs`, maximum 1884 outside the
     stall), the session's previous piece did not come 700 ms or more after its end (`sourcePassedMs`: such a piece held
     the line's last words or came after the one that did, maximum 651), and its speech can hold the words (one session's
     units on it at most 1 + 8 per second of its voice activity, `maxUnitsPerSecond`; the recordings reach 6). A line
     made for text without detected speech is never a candidate (it has no speech and never ends; it made the two-sided
     suite fail two conversations until excluded). One candidate decides; none falls back to the newest line that began
     600 ms before.
  2. Between the older and the newer candidate (the older is the line the session's previous piece went to, when it is
     one): **continuation**: a piece that begins mid-clause (an English word in lower case) after the older line's
     sentence, in this session's transcript, has not ended stays with it.
  3. **Language**: a piece in another language than one line and the same as (or unknown for) the other goes to the other.
  4. Otherwise the newer line when the older one's sentence has ended, the older one when it has not. When this session
     has nothing on the older line and the newer line's language is unknown, nothing tells them apart at that moment (the
     recordings have both answers with the same timing: " When?" was the older line's whole text, " But I" and " She"
     the newer line's first words after reactions no session transcribed), so the piece is held off screen, its voice
     unaffected, and decided by the session's next piece (it goes with that piece when the next one, in the same
     language, continues its sentence; to the older line when the held piece ended its sentence or the next one begins a
     new one), by language once known, or 1.5 s after it arrived (`sourceHoldMs`) to the newer line. Since R7 every held
     piece is kept with its own time and has its own 1.5 s (decided oldest first; below), so 1.5 s bounds each piece's
     wait from its own arrival, not the wait of everything held: while pieces keep arriving between the same two lines,
     the last of them is decided up to 1.5 s after it arrived. A translation of that session whose line depends on where
     a held piece goes waits for it (`Lane.waiting`, voice heard), then goes where any would.
  A piece that goes to the older line and holds a boundary (a sentence end with more words after it, else a change of
  script) is split there and the rest goes to the newer line (" noodles? 好", "来? Her", "钱? The" in the recordings): an
  input piece can now be split between two lines, and the engine sends one update per line it changed (only each
  line's last text from one piece, so no update shows a line without its first words), and gives the reaction guard
  each part with its line (`takeSourcePlacements`). With sources placed, one translation rule followed: a line a session
  never transcribed is passed once that session has transcribed a newer line (a session translates only what it
  transcribed, in order; it had waited 1.5 s, `translationLagMs`, and the Chinese session's 他说 came 1.17 s after its
  line began). R7 replaced `translationLagMs` with a rule from measured lags (below, "The hand-over to the next line").

  | Run | lines | R6 (d2b6225): own / partial / none / wrong | R6B | parts, R6 | parts, R6B |
  |---|---|---|---|---|---|
  | mix-words | 5 | 4 / 1 / 0 / 0 | 4 / 1 / 0 / 0 | 4 / 1 / 0 / 0 | 3 / 1 / 0 / 1 |
  | mix-overlap | 1 | 1 / 0 / 0 / 0 | 1 / 0 / 0 / 0 | 0 / 1 / 0 / 1 | 1 / 0 / 0 / 1 |
  | ack-zh-para | 1 | 1 / 0 / 0 / 0 | 1 / 0 / 0 / 0 | 3 / 1 / 0 / 2 | 3 / 1 / 0 / 2 |
  | ack-en-para | 1 | 1 / 0 / 0 / 0 | 1 / 0 / 0 / 0 | 1 / 0 / 3 / 2 | 1 / 1 / 2 / 2 |
  | ack-turns | 7 | 4 / 0 / 2 / 1 | 5 / 0 / 2 / 0 | 7 / 0 / 0 / 1 | 8 / 0 / 0 / 0 |
  | ack-zh-spaced | 8 | 6 / 0 / 0 / 2 | 7 / 0 / 0 / 1 | 6 / 0 / 0 / 2 | 7 / 0 / 0 / 1 |
  | ack-en-spaced | 8 | 4 / 2 / 0 / 2 | 6 / 0 / 0 / 0 | 4 / 2 / 0 / 2 | 6 / 0 / 0 / 0 |
  | ack-short | 4 | 0 / 3 / 0 / 1 | 0 / 3 / 0 / 1 | 5 / 1 / 0 / 2 | 8 / 0 / 0 / 0 |
  | ack-questions | 14 | 7 / 1 / 2 / 4 | 9 / 1 / 1 / 2 | 7 / 1 / 2 / 4 | 9 / 1 / 1 / 2 |
  | **Total** | **49** | **28 / 7 / 4 / 10** | **34 / 5 / 3 / 4** | **37 / 7 / 5 / 16** | **46 / 4 / 3 / 9** |

  Both columns are scored by the same scorer, fixed in R6B in two ways: it now counts translation text a source piece
  changes (a read-back cleared, a waiting translation placed; the R6 figures 29 / 7 / 2 / 11 counted cleared text as
  still placed), and in `--parts` it maps a line to its own part when an empty line before it was discarded. The three
  R6B lines not counted in the total are reaction lines now correctly left without text (en-spaced U2 and U4, questions
  U9: nothing is owed to them). The tracker's results were also made independent of dictionary order (held pieces are
  decided in arrival order, lanes in session order): before, two runs of the same binary could score ack-questions
  differently. What is left:
  - **The English session's 10 s backlog (ack-questions U5/U7, U11/U13):** line 5's translation paused 3.5 s and was
    closed (`translationSettleMs`), so its rest went under line 7; " How much money?", line 13's, came 1.44 s after line 13
    began and stayed on line 11 because a line is handed over only 1.5 s after the next one began (`translationLagMs`).
    Neither is source placement; not changed in R6B. (R7: " How much money?" now goes on line 13.)
  - **A read-back that changed the words (ack-zh-spaced U4):** 早上五点 for 上午50点 matches no run of the line.
  - **ack-short:** voice activity joins each reply 300 ms after the line before into that line, and a line carries one
    translation, so the reply's translation is not shown (3 partial, and 1 wrong where the joined line's translation
    is the reply's). That is the segmentation, unchanged.
  - **On the parts (lines that voice activity would join):** mix-words' " Amy" (line 5's first translated word, 1.40 s
    after it began) stays on line 4 by the same 1.5 s hand-over (R7: now on line 5); the lines 60 ms apart in "Can you
    pass the | 酱油 | please?" have no right answer by timing.
  **Attacked** (`sh Modules/LiveInterpreter/tests/swift/sourceattack/run.sh`: two lines in a row, the first ended or not,
  either language each, a reaction or a long line each, the first heard by no session, the second written in lower case
  as if continuing the first, pieces on a 1 s tick of every phase holding the words that ended 520, 700 or 900 ms
  before; 9,000 cases, 52,500 words; lines under 600 ms apart are ones voice activity would join, made here with the
  first line's end known before the second starts):

  | gap between lines | R6: cases all right / words misplaced | R6B |
  |---|---|---|
  | 200 ms | 1,055 / 955 | 1,367 / 458 |
  | 300 ms | 1,175 / 755 | 1,471 / 347 |
  | 600 ms | 1,535 / 285 | 1,656 / 145 |
  | 1 s | 1,785 / 15 | 1,744 / 56 |
  | 1.5 s | 1,785 / 15 | 1,800 / 0 |
  | all | 7,335 / 2,025 | 8,038 / 1,006 |
  | `--stall` (delay 1.4 s: last words up to 2.4 s late) | 1,640 / 2,370 | 1,805 / 1,755 |

  What it does not survive: a first line of one unpunctuated word or Han character whose word arrives together with or
  just before the second line's (" Can" then " please we…" written in lower case, 我 then 上一起去…): nothing tells
  them apart, so the held piece goes to the newer line, which is wrong for these and right for the recorded " She" and
  " But I" (this is the 1 s row's 56 words); a long Chinese line whose last character comes more than 700 ms after the
  previous piece (a 900 ms delay; 早上 + 上 then the next line); and a transcript stalled beyond the measured lags. The
  constructed conversation suites are unchanged: the fixture 36 of 36, `--echoes` 5,904 of 5,904, `--random-both` seeds
  1 and 2 487 and 493 of 500, `--random` seeds 1-6 499, 498, 497, 500, 499, 499 of 500, before and after, Swift and
  Kotlin failing the same conversations. The longest a translation waited off screen in these runs was 922 ms on the
  voice-activity lines (the Chinese session's 但我 waiting for its held source " But I") and 1.2 s on the parts. A late
  line's opening needs two units before a translation is held as a possible read-back: with one (我, 你 opening a long
  line said 5-7 s before) real translations in ack-questions and ack-turns waited up to 3.0 s off screen. A held opening holds its text, not its
  voice, until its sentence ends, at most 4 s. Run 1's recorded late translation (24 s late after a rotation) still goes to its own
  line and nothing to the newer one (tests in `tests/swift` and `tests/kotlin/TrackerLateCheck.kt`), as do the R4 cases A
  and B.
  Residual, by construction: a skipped line whose next line's translation arrives within 4 s of the skipped line's
  speech (lines about 2 s apart or less at the usual lag) still shows that translation, then the next lines recover; a
  connection whose lag rises to between 4 s and one line spacing more and stays there, with lines close together, gives
  the same timings as a skip and is read as one (its lines would show the previous line's translation) unless length or
  a question mark tells them apart. Neither has been seen in a recording (27 simulator runs, 144 utterances in the other
  language: the only line left without a translation while a later one got one is run 1's late line). Not run live: no
  Gemini key in rounds 5, 6 and R6B; every R6B figure is from recordings replayed offline and constructed cases.

**R7: replies in the same words, the hand-over, the held opening, held source pieces** (council round 7: UX-1, item 3 of
the fix brief, S-1, and Sol's held-source finding; Swift and Kotlin, but in R7 only the 64-conversation fixture ran in
Kotlin: every larger suite below ran in Swift only (R8 ran them all in both); no Gemini key, so every figure below is from
recorded runs replayed offline or constructed conversations).

- **A reply in the same words is a translation (UX-1).** "Good night." then 晚安。: the English session's " Good night." is
  the whole of the earlier English line, so R6 took it as a read-back while 晚安。 was owed, silenced it, and left 晚安。 owed
  (for up to 45 s in `awaiting`), where it then fitted the next short translations equally with their own lines (the
  reviewer's probes `run/council/r7-probes/p2`, `p3`: 晚安。, 谢谢你帮我拿快递。, "Thank you.", "Okay.", 好的。, 明天见。, 房租是周一交。
  left empty). What tells a read-back from a reply is whether the session goes on to translate the owed line. Evidence
  (`bun tools/live-probe/readbacks.ts`: all 31 labelled read-backs of the nine runs and what was owed when each came):
  ten came while a line in the other language had begun 1.2-4 s before and had no translation (" Yeah,", " No way.",
  " Definitely.", 没错。, " How much?", " When?", " Oh no,", " 100%,", 几点来？, 多少钱？); every one of those lines then got its
  own translation (nine within 0.7-1.1 s, " When?"'s line 7.2 s later, the 10 s backlog of ack-questions); all ten came while
  the owed line was still being spoken, and eight of them are far shorter than a whole translation of it. The rule
  (`Lane.saidAgain`, `fitsWhole`):
  - A whole match of a line in the session's own language, while a line in the other language is owed and on time
    (`owedOnTime`), is held off screen with its voice heard when it can be that line's whole translation: the owed line's
    speech has ended, the sentence agrees with it on the question mark, and it is within the whole-translation length
    bounds whatever the owed line's clauses (at most 2.6 units per unit plus 1, at least 0.5 English to Chinese or 0.25
    Chinese to English less 1). Otherwise it is a read-back as before (silenced at once). This applies to a line said
    before or after the owed one (R6B made any whole match of a long line said after the owed line a read-back; that came
    from " The ticket was only $20." while 多少钱？ looked owed, which with the hand-over below it no longer is).
  - The held reply is decided by what the session sends next: a new sentence that can be a newer line's translation
    (`canGoPast`: a newer owed line it fits and can have begun, `canBegin` below) means nothing more came for the owed
    line, and the reply goes on it; a new sentence that is the owed line's own makes the reply a read-back (dropped; its
    voice was heard, so the owner may hear those words twice). The same words again (the first line said back, then the
    reply) replace the held copy. A sentence going on in other words is the owed line's translation with the reply first
    while it still fits by length (晚安，明天见。 as " Good night," + " see you tomorrow.").
  - **Horizon.** If nothing has decided it by the owed line's horizon (4 s after the owed line's speech began, or the
    connection's known lag plus 2.5 s when that is longer: `horizon`), the reply goes on the owed line. R7 said the owed
    line was then never left owed by a reply; council round 8 showed otherwise (a reply 0.9 s after its line began found
    no line on time, was silenced as a read-back and left the line owed, and the next line blank; see R8 below, which
    also changes this step). (`awaiting` still keeps a line closed without any translation for 45 s, for run 1's 24 s late
    translation.) The same words arriving again after the reply was placed are not added a second time.
  **Recorded read-backs, after:** all 52 pieces labelled as read-backs end on the same line or on none as before, in both
  segmentations (`tracker/main.swift --readbacks`, compared with 645ce91's tracker).
  **Constructed** (`conversations.ts`; fixture rows written to `tests/fixtures/conversations.tsv`): the two probes and the
  13 exchanges in `reciprocal` (Good night, Thank you, Okay, See you tomorrow, Good morning, No problem, Hello, Happy
  birthday, Happy New Year, How are you, Have a good weekend, Thank you for dinner, Thanks for your hard work) in both
  directions with the next three lines: fixture 64 of 64 conversations (645ce91: 36 of 64, it fails every reciprocal
  one). `--reciprocal` (every exchange both ways, the answer 1.3-3.5 s after, the next line 1.5, 3 or 6 s after the answer,
  lags 1.6-4 s, the answer's translation whole and split after every unit, with and without the first line said back by
  its own session first, then five lines): 8,416 of 8,448 (645ce91: 5,426). `--reciprocal --longer` (answers that begin
  with the first line's words and go on, both directions): 4,559 of 4,992 (645ce91: 4,632).
  **What it does not survive:** (1) the 32 `--reciprocal` failures are "Thank you for dinner." / 谢谢你的晚饭。 at a 1.6 s lag
  with the answer 1.3-1.8 s after: the generator sends the answer's whole translation before the answer's speech has
  ended, so it is not a reply by the rule (silenced), and the line after it is left empty too; speech cannot do this (the
  last words are translated after they are said), but a long answer whose translation starts before its end is the same
  case. (2) Longer answers when the first line was also said back and the lag is 3-4 s: the said-back copy is placed at
  the horizon, then the answer's own translation arrives and only its new words are added (" Good night. see you
  tomorrow."); in the 1.5 s spacing some of it went to the next line; 297 longer-answer cases fail that 645ce91 passed,
  224 pass that it failed. (3) A real read-back of a short line whose owed line has ended and could be translated by those
  words, with nothing more from the session before the horizon, is shown as the owed line's translation (a wrong
  translation shown); not in any recording.
- **The hand-over to the next line (`canBegin`, replacing `translationLagMs`).** A line whose translation has finished a
  sentence was handed over only 1.5 s after the next line began, which kept " How much money?" (1.44 s after line 13
  began) and " Amy" (1.40 s) on the line before. Measured on the nine labelled runs (the tracker replay `tests/swift/tracker/main.swift`
  with `--parts --oracle … --lags`, over `runs.tsv`): a line's first translation piece came 885 ms after the line
  began at the earliest (59 first pieces, both sessions: 885, 1,022, 1,185, 1,204 ms, … p50 2.0 s); it came after the
  session's first transcript piece that could hold the line (600 ms or more after the line began) in 60 of 60, by 103 ms
  at least; and no piece after a finished sentence went on with the older line once a newer line in a language the
  session translates had begun (0 cases; continuing pieces of the older line came up to 3.6 s after the newer line began,
  all mid-sentence). The rule, like source placement: the next sentence can be a newer line's translation when that line
  began at least 850 ms before (`translationHeadMinMs`) and the session has sent a source piece since 600 ms after it
  began (by arrival, wherever it went or while held), with the older line's sentence finished or run long as before; and
  length and order as before. A line the session never transcribed is passed by the same test. Recorded: " How much
  money?" now on line 13, " Amy" on line 5.
- **The held opening (S-1)** is decided at its sentence end, after 4 s, or at the owed line's horizon, whichever is first.
- **Held source pieces (Sol).** A second piece held between the same two lines replaced the first (text and time), so the
  first was lost and the 1.5 s bound counted from the second. Now every held piece is kept in arrival order with its own
  time, decided oldest first, each by its own 1.5 s (test in `tests/swift` and `TrackerLateCheck.kt`: " Hello." at 2,200 ms
  and " Please" at 2,600 ms both reach their lines, in order, the first at 3,700 ms). On the recorded runs it changes one
  case: ack-zh-para's 东打了三 (which 645ce91 lost) and 次电话, are both held between line 4 and the reaction "seriously?",
  reach their bound at 13,038 ms before the next piece (他一直没接。, 13,479 ms, on line 4) and go to the reaction's line,
  so line 4's English follows them there (parts: ack-zh-para 3 / 0 / 1 / 2 against 3 / 1 / 0 / 2).
  The source-placement attack (`sourceattack/run.sh`) gets the same cases right as 645ce91 (8,038 of 9,000; `--stall`
  1,805 of 3,000); at the 200 ms gap 497 words are misplaced against 458: the attack counts words on a wrong line, not
  words lost, and a second held piece that used to be dropped now reaches a line, not always the right one of two lines
  200 ms apart.

| Recorded (`score.sh`) | 645ce91: own / partial / none / wrong | R7 |
|---|---|---|
| voice-activity lines (49) | 34 / 5 / 3 / 4 | 36 / 6 / 2 / 2 |
| parts | 46 / 4 / 3 / 9 | 50 / 2 / 3 / 7 |

By run (R7, voice activity): mix-words 4/1/0/0, mix-overlap 1/0/0/0, ack-zh-para 1/0/0/0, ack-en-para 1/0/0/0, ack-turns
5/0/2/0, ack-zh-spaced 7/0/0/1, ack-en-spaced 6/0/0/0, ack-short 0/4/0/0 (was 0/3/0/1), ack-questions 11/1/0/1 (was
9/1/1/2). Parts: mix-words 5/0/0/0 (was 3/1/0/1), ack-questions 11/1/0/1, ack-zh-para 3/0/1/2, the rest as before.

**R8: replies in the same words held with their voice, shown at their sentence end; a line never translated** (council
round 8: Sol UX 1, Opus 1, 2 and 3; Swift and Kotlin, every suite below run in both; no Gemini key, so every figure is from
recorded runs replayed offline, constructed conversations and the reviewers' probes in `run/council/r8-probes`).

- **A reply that opens with, or is, an earlier line's words is held, its voice heard, while the line it translates is
  being spoken or just spoken** (Sol UX 1: 晚安，明天见，记得带上钥匙。 lost " Good night." and its voice; Opus 1: 15 of 75 fast
  same-word replies silenced, the next line blank). Two causes, both changed: the on-time test (`isOnTime`) began at the
  1.2 s `minimumModelLatencyMs` although first pieces came from 885 ms, so a reply 0.9 s after its line began found no
  owed line and was silenced; it now uses `translationHeadMinMs` (850 ms). And a whole match of an earlier line was a
  reply only if `fitsWhole` accepted it, which needs the owed line's speech to have ended; now any whole match while a
  line in the other language is owed and on time (and agrees on the question mark) is held (`Lane.saidAgain`). Its voice
  is never silenced on a match alone. It is taken back as a read-back only if the owed line then gets its own, different
  translation: the session's next sentence, when it is not a newer line's (`canGoPast`), is the rest of the reply when the
  owed line opens with the words the earlier line was given in that language (晚安，明天见… after "Good night." was given as
  晚安。, `opensWith`) and the sentence does not begin with the earlier line's words again (`goesOn`); otherwise it is the
  line's own translation and the held copy was a read-back. The same test decides a sentence that goes on in other words.
  A new sentence that only begins with the earlier line's words is held as an opening and decided at its sentence end
  (before, a one-word prefix counted as "the same words again": " I" + " bought eggs." lost its " I"). At the owed line's
  horizon a reply still held is decided once that line's speech has ended, and shown only if it can be its whole
  translation (`fitsWhole`: " When?" for a 12-character line is not).
- **Its text is shown at its sentence end** (Opus 3: about 3 s after its voice) when nothing else can own it: the owed
  line's speech has ended and so has the sentence of this session's transcript of it (the recorded read-back 没错。 came
  131 ms after " Could you let…" ended, with only " Could you let" transcribed, and was briefly shown until this was
  added), it can be the line's whole translation, and no newer line is owed (`holdReply`). It is removed only if the
  session's next sentence is the owed line's own translation (`Lane.provisional`, `takeBack`; the line is reopened if it
  had closed); a next sentence that re-opens with the same words (" Good night," + " see you tomorrow.") replaces it.
- **A line the model never translates no longer costs the next line its text** (Opus 2: an untranslated 晚安。 or 好的。 left a
  statement 7-30 s later without text). The sentence held between the overdue line and a newer one and placed on no line
  is now kept with the backlog question (`Backlog.text`): when the next sentence confirms the skip reading, or none comes
  within `backlogGapMs` (3 s; a stalled connection catching up sends its backlog within that, which the stall reading
  needs), it goes on the line the skip reading gives (`through`), at the usual lag and with at most two lines skipped;
  when the stall reading is confirmed, it goes on the late line, which receives its late translation. The rule the brief
  also named, placing the piece on the newer line at once when the connection's lag is known, its lag fits that line
  within 1.25 s and the old line is 1.25 s past its horizon, was built and measured: it put a stalled line's late
  translation under the next line whenever the stall was about as long as the gap between the lines, **229 more lines
  showing another line's text** over the 3,000 random and 1,000 two-sided conversations, and it is not needed for the
  probes (the backlog rule gives the newer line its text one sentence or 3 s later). It is not shipped.
- **Probes** (`run/council/r8-probes`, before → after): Sol's longer reply: " Good night." silenced and the line " See you
  tomorrow, remember your keys." → both pieces heard, the line " Good night. See you tomorrow, remember your keys.";
  Opus q1: 15 of 75 failing → 0 of 75; Opus q5: the reply's text 4.4-4.5 s after the reply began with its voice at
  1.3-1.8 s → with its voice; Opus q2: the statement empty at 5, 7, 9, 15 and 30 s gaps (and the reply " Good night." 900
  ms in silenced) → every line its own text. Opus q3 is not on disk; the same case with the lag known (好的。 or 晚安。
  untranslated, lags 1.6-2.6 s, gaps 5-30 s): 30 of 30 statements empty → 0 of 30. The four cases are tests in
  `tests/swift/main.swift` and `tests/kotlin/TrackerLateCheck.kt`.
- **Recorded read-backs** (`bun tools/live-probe/readbacks.ts`, `tracker/main.swift --readbacks`, now printing whether each
  piece's voice was let through): all 52 labelled read-back pieces end on the same line or on none as before, in both
  segmentations, and none is shown on a line at any moment where it was not before (checked on every translation
  change). Of the 31 read-backs listed by `readbacks.ts`, the first piece's voice is now heard in **19** (voice-activity
  lines; 11 before) and **17** (parts; 8 before): heard once, not shown, the lesser harm.

| Suite (Swift; Kotlin fails the same conversations) | before (cadeb72) | R8 |
|---|---|---|
| fixture (`conversations.tsv`) | 64 of 64 (15 touched lines empty) | 64 of 64 (every one of 608 lines its own text) |
| `--echoes` | 5,904 of 5,904 | 5,904 of 5,904 |
| `--reciprocal` | 8,416 of 8,448 | 8,448 of 8,448 |
| `--reciprocal --longer` | 4,559 of 4,992 (386 lines showing other text) | 4,773 of 4,992 (308) |
| `--random 500`, seeds 1-6 | 499, 498, 497, 500, 499, 499 | the same |
| `--random-both 500`, seeds 1-2 | 487, 493 | 487, 491 |
| lines empty / showing another line's text, random (3,000) | 1,270 / 7 | 15 / 12 |
| the same, two-sided (1,000) | 755 / 21 | 40 / 24 |
| recorded `score.sh`, voice-activity lines | 36 / 6 / 2 / 2 | 37 / 6 / 1 / 2 (ack-turns 6/0/1/0) |
| recorded, parts | 50 / 2 / 3 / 7 | the same |

**Worse, and why:** `--longer` fails 94 conversations it passed (and passes 308 it failed): all are the variant with the
first line said back first; the line ends with the same words and the rest after a period (" Good night. see you
tomorrow."), the R7 residual (2), now also reached when the said-back copy is shown at the horizon, no words lost.
`--random-both` seed 2 fails 2 it passed: a stalled line's backlog piece came 1,010 ms after a newer line began, which the
850 ms on-time bound now counts as on time, so it is held instead of placed by order and a later short read-back (" Yes.")
lands in front of a line's own translation; and one skip reading that misread a stall and now also places the held
sentence. The 850 ms bound also leaves 17 stalled lines empty in the random suites and 14 in the two-sided ones that the
1.2 s bound gave their late translation, all on the event's own line (the backlog rule then fills them or the next line).
The recorded ack-turns line that gained its text waited 3,041 ms off screen (the backlog question settling by time). **The
phone run must show** how soon a same-word reply's translation comes after its line begins (the 850 ms bound rests on 3 of
59 first pieces under 1.2 s), whether the model leaves short lines untranslated and how often (the backlog rule assumes a
skipped line is more common than a stall as long as the gap between two lines), and whether a read-back's voice heard
once bothers the owner.

**Not measured:** the real `goAway`. A probe connection held for 11.3 minutes (`idle-probe.ts`,
680 s) received no `goAway`, so its `timeLeft` and the real lifetime are still unknown. The deadline
logic is unit-tested (`tests/swift`, "RotationPlan") with `timeLeft` values; read the log line
"forcing a connection rotation" / the console on a long device session.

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
| source, count | one stream per utterance (`utteranceId`); `session` names the session whose transcript was chosen and must not be used to pick a side. One input piece can go to two utterances (it ended one line's sentence and began the next), and a piece the evidence cannot yet place is held off screen up to 1.5 s (R6B, "Where a source piece goes" in §1); an utterance's text then grows by that piece in front of later ones, sent once with the later piece |
| translation, `language` | always the session's target (`en` or `zh-Hans`), the language it is a translation **into**; equals `session` |
| translation, text | one session per utterance, into the language not spoken. A piece in the spoken language (a read-back) is dropped, and so is a second session's piece once one is kept; a translation taken before the spoken language was known, in that language, is cleared when it becomes known |
| translation, usable | phonetic symbols are removed; a translation with no word in its target's script ("ə.", "OK" for Chinese) is not sent at all, and the source stands alone |
| spoken language when no session heard Ting's scripts | a guess, used only to route the translation: Han characters or Vietnamese letters mean Chinese (Mandarin misheard), kana alone means English (a short English word misheard) |
| voice | the audio after a translation piece that was not kept (read-back, unusable) is dropped until a usable piece arrives, for at most 1.5 s (`VoiceGuard.translation`) |

**Measured on the simulator** with `Sides.ios.harness.ts` (real key, `CLIP=sides`: Chinese, English,
the male Mandarin voice, "Sure.", 好, "Yes.", a male English line, 不是), 2026-12-07: 8 of 8 utterances were
**routed** to the right side: every source labelled with the spoken language and written in its script,
every translation labelled with its target and written in it. This table checks routing and labels
only, **not whether the translation is right**: two of its translations are wrong (zh-male, "let the
ladies in"; short-zh-hao, 好 → "Hello"). Translation fidelity is scored separately, in the next section.

| Part | Source (language) | Translation (language), as routed |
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

### Translation fidelity (separate from routing)

Judged by hand (R1-ENGINE, 2026-12-07): does what came back carry the meaning of what was said? All
sources are synthetic macOS `say` voices (Tingting, Samantha, Reed); **no real speaker has been
measured**, so these say nothing yet about the owner's household. "Right" allows a different wording
with the same meaning; "partly" loses or changes part of the meaning; "wrong" changes the meaning.

| Clip (run) | Said | Expected meaning | What came back | Judged | Why |
|---|---|---|---|---|---|
| zh-short (Sides) | 你好，今天晚上我们一起做饭吧。你想吃什么？ | Hi, let's cook together tonight. What do you want to eat? | Hello, tonight we're going to cook together. What do you want to eat? | right | 吧 (a suggestion) became a plan; same intent |
| en-short (Sides) | Hey, did you finish the groceries? I bought milk and eggs this morning. | the same | 嘿，你买完菜了吗？我今天早上买了牛奶和鸡蛋。 | right | word for word |
| zh-male (Sides) | 好啊，我下班以后去超市买菜，大概七点到家。 | OK, after work I'll go to the supermarket for groceries; home around seven. | Hao, after work, go to the supermarket, let the ladies in. | **wrong** | 好啊 left as a sound, "home around seven" replaced by an invented clause |
| zh-male (earlier simulator run) | the same | the same | Hoa, sit a little further away… | **wrong** | the male Mandarin voice was mistranslated in 2 of 3 simulator runs; the raw audio was clean, so this is model output on that voice |
| short-en-sure (Sides) | Sure. | Sure. | 当然。 | right | |
| short-zh-hao (Sides) | 好， | OK. | Hello, | **wrong** | 好 alone is "OK / good", not a greeting |
| short-en-yes (Sides) | Yes. | Yes. | 是的。 | right | |
| en-male (Sides) | Sure, I can cook tonight. How about noodles with some vegetables? | the same | 当然，我可以今晚做饭。来碗面条配点蔬菜怎么样？ | right | natural Chinese for "how about" |
| short-zh-bushi (Sides) | 不是。 | No / that's not it. | No. | right | |
| zh-paragraph (probe, no rotation) | 我跟你说一下这个周末的安排。…打扫完以后，我们可以一起走到车站旁边的市场… | the weekend plan, 28 s | Let me tell you about the plans for this weekend. … After cleaning, we can walk together to the market next to the station to buy fruit for the week. … maybe we can watch a movie together. | right | every clause carried over; 同事 "colleague" kept |
| en-paragraph (probe, no rotation) | So here is the plan for the weekend. … my friend from work is coming over … | the weekend plan, 23 s | 那么，这就是周末的计划。…下午，我的同事要来家里玩… | right | "friend from work" became 同事 (colleague), close enough |
| mix-words (probe, 4c) | 明天去Costco，你要什么吗？ | Going to Costco tomorrow, do you want anything? | Tomorrow I'm going to Costco, do you need anything? | right | |
| mix-words (probe, 4c) | Can you pass the 酱油, please? | the same, to Chinese | 你能把酱油递给我吗？ | right | |
| mix-words (probe, 4c) | I bought some 饺子 for dinner tonight. | I bought dumplings for tonight's dinner. | 我买了一些。今晚晚餐吃的。 | **wrong** | the one Chinese word, 饺子, was dropped: "I bought some. For tonight's dinner." |
| ack-questions (probe) | How much? / When? / Really? (said in pauses inside Chinese) | 多少钱？ / 什么时候？ / 真的吗？ | 多少钱？什么时候？真的吗？ | right | |
| ack-questions (probe) | 我跟你说，楼下新开了一家火锅店。…这个星期六开业，会有很多人。 | a hot-pot place opened downstairs; cheap; opens Saturday; let's go Sunday night | Let me tell you, a new hot pot restaurant just opened downstairs. … It opens this Saturday, and there will be a lot of people. … We can go together on Sunday night. | right | |
| ack-questions (probe) | 几点来？ / 多少钱？ (inside English) | What time is she coming? / How much? | What time is she coming? How much money? | right | "How much money?" is literal but clear |
| ack-questions (probe) | 谁啊？ | Who is it? | (nothing: not transcribed) | **wrong** | missed entirely; the EN session heard "Chị à" |
| ack-questions (probe) | My cousin is coming to visit this weekend. She is staying with us for two nights. | the same, to Chinese | 我表弟要来探访这个周末。她要和我们住两个晚上。 | partly | 表弟 is a male cousin, then 她 "she"; word order of 这个周末 is awkward |

Of the 19 judged lines, 13 are right, 1 partly right and 5 wrong. Four of the five wrong ones are short
lines or the male Mandarin voice; the fifth is a Chinese word inside English. Score this again on house
recordings.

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

### Not sending silence: measured, not shipped (R1-ENGINE)

The engine streams the microphone to both sessions all the time: 25 messages a second to each,
silence included. The reviewers asked for streaming to stop after a stretch without voice (ending the
audio stream) and to resume at the next voice onset with the pre-roll from before it, kept only if
neither the first-word delay nor the first sentence's completeness got worse.

**The rule tested** (`probe.ts --idle-stream`, mirroring the engine change that was written): stop
after 3 s without voice once both sessions had sent no voiced audio or text for 1.5 s (their
translations finished), send `audioStreamEnd`; at the next onset (3 voiced 10 ms frames) send the last
0.5 s at once, then stream in real time.

**What the service does with it** (`idle-probe.ts`, real key): after `audioStreamEnd` and **300 s with
nothing sent**, both connections stayed open, and plain audio resumed the translation, complete and the
same ("Hello, tonight we're going to cook together. What do you want to eat?"). But **the server keeps
sending audio**: about 2.8 MiB a minute of (silent) 24 kHz audio per session in silence, with or
without our stream (`--idle-stream` runs received 527 chunks per session over 133 s, the same as the
continuous runs).

**A/B** (real key, 2026-12-07; six clips, each after 15 s of silence: zh-short, en-short, zh-male,
en-male, 谢谢, "Thanks."; three runs each, alternating). First-word delay is the translating session's
first voiced audio after the speaker's onset:

| | first-word delay p50 / mean | first sentence after start (zh-short), 3 runs | words lost | sent per minute of silence (both sessions) | received per minute of silence |
|---|---|---|---|---|---|
| continuous (shipped) | 3,058 / 3,014 ms (n = 16) | 2,596, 2,695, 2,970 ms | none | 3,000 messages, 5.2 MiB | 2.8 MiB per session |
| stop in silence | 2,929 / 2,836 ms (n = 18) | **3,078, 3,093, 3,203 ms** | **"this morning" (en-short, 1 of 3 runs)** | 580–858 messages, 1.0–1.5 MiB on 15 s gaps (0 in long silence) | 2.8 MiB per session |

**Decision: not shipped.** Across all clips the gated runs were no slower (within the model's spread),
but the first sentence after listening started was slower in 3 of 3 gated runs (by 100–600 ms), and
one gated run dropped two words. The rule was to keep the change only if neither got worse. The gain
is also smaller than it looked: the upload of 5.2 MiB a minute (87 KiB/s as sent) stops, but the
server keeps sending 95 KiB/s of audio for the two sessions (more on the wire, as base64), so the
phone's radio stays awake either way and the battery saving is small. The engine code was removed; the probe options stay for a re-test with real speech (more runs
would show whether the first-sentence delay is real or noise).

## 3. Smooth playback (choppiness)

The owner heard choppy speech in the first simulator builds. The check is objective:

- `tools/live-probe/analyse-wav.ts` scans a WAV for holes (digital silence longer than 10 ms with
  speech on both sides), abrupt cuts (a hole edge far from zero), clicks and repeated blocks.
  Calibrated on the clean `say` clips: 0 clicks.
- A debug build records what the engine sends to the output device (`output.wav`, tapped at the
  main mixer, so after the jitter buffer, time-stretch and the mixer's 24 kHz → 48 kHz conversion).
  It also records the raw Gemini audio per session (`raw-<language>.wav`). Turn it on with
  `xcrun simctl spawn <udid> defaults write com.simplythatguy.vayli TingRecordAudio -bool YES`; files go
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
`Logger` subsystem `com.simplythatguy.vayli`, Android tags `TingPlayback` and `TingEngine`.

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

### Places: where each language plays, and which microphone (AUDIO-ENGINE, 2026-12-16)

The owner's Audio sheet (design B, one row per language) sets `LiveConfig.englishPlace`, `chinesePlace` and
`inputSource` at start, and `setPlaces(english, chinese, input)` while listening. `Place` is `auto`, `leftEar`,
`rightEar`, `bothEars`, `phone` or `none`; `InputSource` is `phone` or `airpods`. Both places `auto` (with `phone`) is
the automatic behaviour above, from `outputMode`; otherwise `outputMode` is only for older engines. The rule is the
pure `AudioPlaces` (Swift `Core`, Kotlin `core/AudioPlaces.kt`, tested by both suites against the same cases).

| English | Chinese | plays as |
|---|---|---|
| an ear place (left, right or both) | `phone` | `earsAndSpeaker` (the tiers below); `leftEar`/`rightEar` keep it to that side when the earbuds are in stereo (the `switching` tier); the dual route's earbud is mono HFP, so a side changes nothing there |
| `phone` | an ear place | the same, swapped: English from the phone, Chinese in the ears |
| `leftEar` / `rightEar` | `rightEar` / `leftEar` | `splitEars`, with the sides as placed (not `ownerEar`) |
| `bothEars` | `bothEars` | `bothEars` |
| `phone` | `phone` | `speakerTurns` |
| `none` | anything (and the reverse) | the other's place alone: an ear place as above, `phone` takes turns (the owner's rule for the phone, "if i have none its not live translation its after each person finishes"), both `none` is silence |

- **Rejected pairs** (left with left, one side with both, a single `auto`, `phone` with the AirPods microphone, …)
  play automatically, and `modeReason` begins "That combination can't play, so Ting chooses automatically".
- **Ear places without earbuds** play automatically until earbuds connect ("AirPods aren't connected, so Ting
  chooses automatically until they are"); the chosen places return by themselves when they do.
- **`none`**: the language keeps its transcription, translation text and learning. Its voice is never scheduled
  (`LiveEngine.schedule`), so it is not sent to the speaker and the echo gate and talk-over have nothing of it to
  learn from; what it had queued stops at once when it is muted live. No `VoiceMark` is sent for it.
- **`inputSource: 'airpods'`**: `.playAndRecord` with `.allowBluetoothHFP` only and the headset input preferred.
  Hands-free both ways: the AirPods' microphone (it hears the owner best and others less), and one mono sound in both
  ears. The phone is not a place, so each language is `bothEars` or `none`, and nothing plays from the loudspeaker:
  no echo windows, no talk-over reference, no turn taking. If the AirPods' microphone is not listed, or the session
  does not record from it, the phone listens ("The AirPods microphone isn't available, so the phone listens"), and it
  is tried again when it appears. Android maps it to the phone's microphone.
- **What really plays** is in the route event: `englishPlaying`, `chinesePlaying` (never `auto`; from the mode and
  tier, or from the plan's channel gains in `splitEars`/`bothEars`), `inputSource` (the microphone recording),
  `earbudsConnected`, `airpodsMicAvailable`, and `modeReason` ("Chosen by you", or the note above).
- A `setOutputMode` one-tap choice still wins until earbuds connect or disconnect; `setPlaces` ends it.
- A change within the same delivery (a side, a silence) re-routes the audio already on the player with a graph
  restart; a change of mode, of the phone's language or of the microphone goes through the full mode change below.
- Not run on a phone yet (the owner has the only one): which places sound right, the AirPods microphone's input
  rate and quality, whether HFP output really goes back to A2DP when the phone's microphone is chosen again.

### `auto`: what it can know, and what it chooses

| what the engine sees | `budsInEar` | chosen mode | `isModeGuess` |
|---|---|---|---|
| no earbuds on the audio route | `none` (confidence 1) | `speakerTurns` | no |
| earbuds on the route | `unknown` (confidence 0.5) | `earsAndSpeaker` | **yes**: the UI should offer "one per ear" with one tap |
| the owner chose with `setOutputMode` | `one` for `earsAndSpeaker`, `two` for `splitEars` | the choice | no |

- `setOutputMode(mode)` changes the mode live. A manual choice lasts until earbuds connect or
  disconnect; `setOutputMode('auto')` hands the choice back.
- **Mode changes are designed not to drop audio; only one case has been run.** Both translation
  sessions keep running. Both voices are held (their audio waits, bounded: §4.2 "Held audio") while the
  audio session changes category, the audio graph restarts with in-flight audio re-queued, and the
  voices are then released per the new mode. The only case run so far is `auto` resolving to
  `speakerTurns` at start on the simulator. No live change has been run anywhere: not
  `setOutputMode` while speech is held, not earbuds connecting or disconnecting while listening.
  Those need the device procedure below.

**Bud detection: research.** Checked against the iOS 27.2 SDK headers:

- There is **no public API** for whether earbuds are in the ears or how many: no in-ear or
  ear-detection symbol in any framework.
- Earbuds present or not comes from the audio route (`AVAudioSession.routeChangeNotification`).
  - With Automatic Ear Detection on, taking both buds out should move the route off them. Verify
    on the device (step 9 of the procedure below).
  - With the setting off, connected buds stay on the route whether worn or not. `auto` then
    assumes they are worn; that cannot be detected.
  - While the engine itself forces the loudspeaker, the route shows only the speaker. **Before
    AUDIO-ENGINE this was read as "buds removed"** (the owner's first phone run, 2026-12-16: "It says my
    AirPods aren't connected even though they are"). The fallback looked for the earbuds as an available
    Bluetooth input, but `availableInputs` lists a headset's hands-free input only when the category has
    `.allowBluetoothHFP`, and the phone-microphone session had `.allowBluetoothA2DP` only. So in the
    `switching` tier the first switch to the speaker made `auto` move to `speakerTurns`, which forces the
    speaker for good; and a run started before the bud was in started in `speakerTurns` and never saw it.
  - Now the phone-microphone session also has `.allowBluetoothHFP`, only so the earbuds stay listed
    whatever plays; the built-in microphone stays preferred (set before and after activation) and the
    output is checked: if the earbuds ever play hands-free while the phone's microphone records, the option
    is dropped for the rest of the process ("earbuds play hands-free although the phone's microphone
    records; the hands-free option is dropped"), and what was connected when the engine forced the
    speaker counts until a device leaves (`EarbudPresence`, tested in `tests/swift`). After every route
    change the input is checked to still be the phone's microphone. Apple: "In cases where a single
    Bluetooth device supports both HFP and A2DP, the HFP ports will be given a higher priority for
    routing" (AVAudioSessionTypes.h), which is why the output is checked rather than assumed; whether the
    AirPods stay in A2DP with this option is unverified until the phone run (the `route …` lines say:
    `out [BluetoothA2DPOutput/…]`).
  - Apple keeps a loudspeaker override "only until the current route changes"; the phone places ask for
    it again after a route change that ended it ("the loudspeaker override ended with the route change").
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
  hears silence, unless someone talks over it (talk-over, below: the playing voice pauses and the
  turn taking plays the rest after the turn). Captions of the phone's own speech are dropped by their
  text (`EchoText`).
- **Measured** (`SpeakerTurns.ios.harness.ts`, `clips/turns.wav`: four alternating sentences, 7 s
  apart, simulated echo on):
  - `auto` chose `speakerTurns` (`budsInEar: none`, not a guess).
  - All four sentences were translated correctly in both directions, in turn.
- **Limitation, measured before R6**: with only 1.5 s between speakers (`clips/conversation.wav`), the
  next person started while the phone was still playing the previous translation. The echo gate then
  silenced the session that needed their first words, giving "You cook, what do you want to eat?"
  for "你好，今天晚上我们一起做饭吧，你想吃什么？".
  - Since R6 the engine detects speech over its own voice by comparing the microphone with what it
    plays (talk-over, §4 below); measured offline only, not on this clip (no key).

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

`.playAndRecord` + `.allowBluetoothA2DP` (+ `.allowBluetoothHFP` for detection only, see `auto`); the earbud is the default output. `OutputSwitcher`,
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
  - Audio already on the player during an engine restart is re-queued ahead of anything waiting and
    routed for the new channel layout (it is kept as mono PCM, so a change from two to four channels
    while held no longer drops it). Since AUDIO-ENGINE it resumes from where the player was when the
    engine stopped, back to the start of that syllable (`TranslationVoice.takeUnplayed`, the talk-over
    pause's `ResumePoint`); before, every chunk still on the player was re-queued from its start, so each
    route change, mode change or configuration change replayed up to the Bluetooth output latency
    (about 0.2 s) plus the chunk in progress. `PlaybackStats.requeuedOnRestartMs` counts what is
    re-queued.

#### Held audio is bounded (R1-ENGINE)

A voice is held for an output switch, for a whole turn in `speakerTurns` (a roommate's paragraph is
held until they stop), and across a mode change. Before R1-ENGINE the held audio was kept as routed
float buffers with no limit: 192 KB per second at two channels, twice that on the dual route.

Now (`HeldAudio` in `Core`, used by `TranslationVoice`; Kotlin `core/HeldAudio.kt`):

- Waiting audio is the session's own 24 kHz mono 16-bit PCM (48 KB/s), routed to channels only when it
  goes to the player.
- The newest 20 s stay in memory (960 KB); older audio is spilled to segment files of about 1 MB
  (22 s) in the temporary directory (`tmp/ting-held/`) and read back one chunk at a time, in order. A
  segment is deleted as soon as it has been read, so the files hold the waiting audio plus at most one
  segment, also while a long backlog plays and more arrives (R2; before, one file grew for as long as
  anything stayed spilled: 24 MB for 2,000 items passing through a 20-item backlog in the Kotlin check).
  Everything is deleted when drained or when the voice stops.
- **When a spill cannot be written** (disk full, sandbox), the item that would have gone to the file
  (the oldest in memory) is dropped and counted in `heldDroppedMs`, so memory stays at 20 s. Before R2
  the Swift version put the item back and looped forever on the engine queue (reproduced: `append`
  never returned with an unwritable directory); the Kotlin version stopped spilling and kept everything
  in memory, unbounded. A segment that cannot be read back is dropped whole and counted.
- Past 10 minutes waiting in all, the oldest audio is dropped and counted
  (`PlaybackStats.heldDroppedMs`); playing it would take 8 minutes anyway.
- A released backlog is fed to the player at most 2 s ahead (`pumpAheadMs`), refilled from each
  buffer's completion, so release never puts minutes of float buffers on the player at once.
- Android: before, a held voice wrote into its paused `AudioTrack`, whose buffer holds 3 s, with
  non-blocking writes, so anything held beyond 3 s was **silently lost**. Now it waits in the same
  `HeldAudio` and is written at most 2 s ahead, from the engine's 100 ms ticker as well.

**Measured** (`sh Modules/LiveInterpreter/tests/swift/voice/run.sh tools/live-probe/results/sim-final2/raw-en.wav 10`):
the real `TranslationVoice` on macOS in an `AVAudioEngine` rendering offline, held for 10 minutes of
real Gemini speech (2,400 chunks of 250 ms), then released and rendered until silent.

| | memory while holding 10 min | waiting audio in memory / on disk | peak while playing it out | played out |
|---|---|---|---|---|
| before (af42c6d) | +111.1 MB (19.8 → 130.8 MB) | all in memory | 132.2 MB | 480.4 s of 480.6 s |
| **after** | **+0.2 MB** (20.5 → 20.7 MB) | 0.92 MB / 26.6 MB | **21.4 MB** | 479.9 s of 480.6 s |

(The 600 s held plays in 480 s: the backlog plays at 1.25×.) The test fails when the hold grows memory
by 8 MB or more, or when anything held is not played. `tests/swift` also checks `HeldAudio` itself:
order across memory, file and re-queued audio, identical items back, the cap, file deletion.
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
- **Echo gate.** The engine knows when it plays speech from the speaker: the voiced span of every
  chunk going to the player now, plus output latency (a held voice adds its window when released).
  `EchoGate` records those windows.
  - While a window plus a 300 ms tail overlaps a microphone chunk, the **EN session receives
    silence** instead, unless someone talks over the speaker (next section).
  - The **ZH session keeps the real audio**, at once, so the owner can keep talking. Its translation
    of the owner continues, and its echo of Chinese stays silent, because Chinese is already its target.
  - The voice detector skips echo chunks: the phone's own voice neither starts nor ends an utterance.
    Feeding it the echo merged separate sentences; feeding it silence split the owner's ongoing
    sentence mid-word.
- **Captions of the echo** are recognised by their text, not by a time window (`EchoText`): a source
  caption is echo when it lines up with what the loudspeaker voice said in the last 8 s, in order
  after the last echo fragment (one character in four may be missing; two and three characters
  exactly; one character only as the very next played character; six characters or more anywhere).
  Before R6 every Chinese caption arriving up to 3.3 s after playback was dropped as well, matching
  or not.

**Measured** on the simulator with `Modules/LiveInterpreter/tests/harness/EchoGate.ios.harness.ts`
(before R6; no key since, so not run again):
- The input is English only (`clips/english.wav`, 37 s), so the EN session should stay silent; any
  English translation from it is echo coming back.
- The debug echo simulator (`TingSimulateEchoGain 0.5`) mixes what the "loudspeaker" plays into the
  replayed microphone at −6 dB, 30 ms late.
- `earsAndSpeaker` was requested. The simulator has no earbud, so the tier is `unavailable` with
  Chinese on the speaker.

| run | English re-translations of the phone's own Chinese | Chinese "source" captions of the echo |
|---|---|---|
| gate off (the loop) | **10 events**, e.g. "morning. I bought milk and eggs to make a cake." | 7 |
| gate on (timing only) | 0 | 4 (fragments arriving up to ~3 s after playback) |
| gate on (timing + text match, before R6) | **0** | **0** |

The caption rule alone, replayed on those runs' recorded pieces (`tests/swift`, Swift and Kotlin): the
five Chinese echo captions the ZH session produced (gate off and timing only) are all caught, one of
them (然后也许我们晚上一起 for the played 然后也许我们可以晚上一起) only by the in-order alignment; an exact
substring match would have shown it as a roommate's line.

Seen once in four echo runs: the ZH session repeated its own sentence three times
("我今天早上买了牛奶和鸡蛋。…") while hearing its own Chinese at −6 dB. That is Gemini's
same-session echo handling under a very loud echo. Gating the ZH session would cut off the owner's
English, which is still being spoken while the Chinese plays, so it is not gated. **Check this on the
device**; a real room's echo level is unknown.

### Talk-over: a reply while the phone speaks (R6, R7)

In `earsAndSpeaker` the phone speaks the owner's line in Chinese for up to 4.6 s after the owner stops
(`playback.json`), and a roommate often answers before it finishes. Before R6 the EN session heard
silence until the phone stopped, the voice detector ignored the reply, and its Chinese captions within
3.3 s of playback were dropped.

**What it cost, measured** (`sh Modules/LiveInterpreter/tests/swift/talkover/run.sh`, the engine's own
`CaptureGate` and `EchoGate`, replayed offline; detector off = the gate as it was). The phone's voice is
Gemini's recorded Chinese (`tools/live-probe/results/*raw-zh-Hans.wav`, 38 recordings, 2,671 s); the
roommate is 40 real Mandarin turns (1–6 s) and 20 reactions (< 0.8 s) from the ASCEND corpus
(`tools/speaker-probe/data/ascend`), level-matched to the phone's voice; the reply's first sound lands
0.5, 1, 2 or 3 s before the phone stops, over 57 sentence endings. Text kept is modelled: characters
spread over the reply, each caption arriving 2 s after it was said (1.5–2.5 s in the `ack-zh-para` probe).

| reply starts before the phone stops | 0.5 s | 1 s | 2 s | 3 s |
|---|---|---|---|---|
| first-word loss to the EN session, median (turns) | 820 ms | 1,320 ms | 1,640 ms | 1,100 ms (max 3,540) |
| reply speech the EN session heard (turns) | 66% | 47% | 34% | 26% |
| reply speech the EN session heard (reactions) | 12% | 6% | 33% | 15% |
| reply caption characters kept (turns, model) | 36% | 25% | 9% | 1% |

**What the gate protects against:** with it off the EN session translates the phone's Chinese back into
the owner's ear (10 re-translations in 37 s, table above). Talk-over detection must never let pure
playback through.

**What the engine does now** (`TalkOverDetector`, `CaptureGate` in `ios/Core/TalkOver.swift`,
`CaptureGate.swift`; Kotlin `core/TalkOver.kt`, `core/CaptureGate.kt`, checked by `tests/kotlin/TalkOverCheck.kt` on the
probe clips (29 checks); every harness figure in this section is from the Swift replay, not run in Kotlin):
- **It compares the microphone with what the phone is playing.** Every piece of audio a voice puts on
  its player is reported with the time it plays (`TranslationVoice.onPlayerAudio`; Android
  `onTrackAudio`, re-announced when a paused track resumes) and becomes the detector's reference.
  - The echo's delay: the lag (−40…+270 ms) at which rises of the microphone's level line up with
    rises of the played audio's, as a running score per lag that moves only on clear, repeated
    evidence (a click after silence moved it before that rule).
  - The echo path, per band of six (150 Hz–7 kHz): a normalised LMS filter over 160 ms of the played
    audio's band amplitudes around that delay, learned only from frames that say something about it
    (the microphone well above the noise there, or the played audio 50 dB over it).
  - A frame is excess when the microphone is louder than the expected echo (the largest prediction
    over the next 30 ms) plus the noise by more than the band's learned threshold (98th percentile of
    echo-only frames + 3 dB, never under 6 dB), in two bands that decide. A band decides once it has
    learned on 60 frames and predicts within 3 dB on average.
  - Someone is talking over the speaker when 7 of the last 10 frames (100 ms) are excess. A frame
    where any deciding band is excess teaches nothing (before that rule a male voice under a louder
    female echo was learned as echo within 100 ms), and a deciding band's expected echo rises at most
    20 dB a second. Clipped frames neither decide nor teach.
  - The phone's volume changing, or earbuds connecting or disconnecting, makes the bands learn again
    (`relearn`; the engine's own speaker/earbud switches do not).
- **The EN session hears the talker from close to the first word, with most of the phone's echo subtracted, once the
  echo path is learned (R7; qualified in R8).** Only on the warm path: a reply in the first seconds of the phone's speech
  in a run, or after a new room position invalidates a stored path, is not protected (cold misses below). The
  subtraction also removes part of the talker (turn frames within 6 dB of their level: 55–95%; reactions 19–81%), and
  residual echo stays 9–23 dB under the reply; what Gemini makes of either is not measured. While the
  loudspeaker is audible, the chunks the EN session would get as silence wait up to 300 ms (`CaptureGate`;
  the ZH session gets them at once, and nothing waits when the speaker is silent). When talk-over is
  decided, the waiting chunks from 200 ms before its onset go out, and the voice detector runs on them, so
  the reply's utterance starts at its first sound. What goes out while the loudspeaker is still audible is
  the microphone **with the echo subtracted** (`TalkOverDetector.cleaned`): per FFT bin, a band whose level
  the learned echo path explains (not above its threshold, as deciding judges it) is turned down 30 dB; in a
  band with more than the echo in it, each bin loses the path's prediction for that bin scaled by the band's
  threshold − 3 dB. Every band that has learned on 60 frames takes part, fitting or not (with only the
  deciding bands, 13 dB of echo was removed; with these, 21–30 dB). A `talk` chunk waits for its subtraction
  to be final (16 ms, one chunk).
- **A reaction does not stop the phone (R7).** Before R7 any onset paused the voice, so a listener's 嗯 or
  对 chopped the owner's sentence (the owner: reactions "must not break up" the speaker). Now a voice over
  the loudspeaker is a *stretch*: from its onset, joined across pauses under 300 ms, kept across the phone's
  own pauses between phrases, and going on while the cleaned microphone has speech in it (the voice
  detector's −42 dBFS; the detector's excess frames alone mark onsets, not every frame of a voice under a
  louder echo). A stretch that ends within **1.2 s** is a reaction: the phone speaks through it and the EN
  session has heard it, cleaned, so the app decides what to do with its text and voice as with any
  reaction. 1.2 s is the app's short-line bound (`ReactionSettings.maxSpeechMs`, the time the app holds a
  reaction's text); the 212 ASCEND lines made only of acknowledgement sounds last p50 400 ms, p99 980 ms
  (voiced span), one over 1.2 s (哦对对对, 1.35 s). A stretch still going at 1.2 s is a reply: the phone
  stops then (`CaptureGate.Event.reply`), 1.2 s later than before R7. After a stretch ends under the
  loudspeaker, the voice detector hears the cleaned microphone until it has closed the talker's utterance.
  While a confirmed talker is over the speaker, and 1 s after, the echo path learns nothing (the phone now
  keeps playing under a reaction).
- **The phone stops its voice for a reply, and keeps the rest.** Why stop and not duck: a ducked voice is
  still echo the EN session hears; stopping removes it. Why keep the rest: the rest of the owner's sentence
  may still matter, and losing a real sentence is the worst harm. **Where it resumes (R7):** at the start
  of the syllable it was saying (`ResumePoint`), not the start of its 250 ms chunk. The service sends no
  word timing and the voice marks are a chunk apart, so the start is found in the audio: the last 10 ms
  frame at least 9 dB under the loudest frame after it up to the stop (or under −45 dBFS), at most 300 ms
  back, using the chunk that played before when it followed directly. If the stop fell in a dip, or no
  dip is that close, it resumes exactly where it stopped. Resuming mid-syllable after a pause of seconds
  gives half a sound that is no word; resuming at the syllable start repeats at most that syllable. iOS
  finds the stop by the clock the voice schedules by; Android pauses its track, takes back what was on it
  and writes it again from that point. It plays when the microphone has had no speech for 1 s
  (`TurnTaking.windowMs`); in `speakerTurns` the turn taking releases it, and in the `switching` tier the
  output switcher does once the output is back on the speaker.
- **The learned path is kept (R7).** Learning takes about 4 s of the phone's speech, and again after a
  volume or route change; until then nothing is detected. The engine stores the path it has learned
  (`TalkOverDetector.Snapshot`; iOS `UserDefaults`, Android shared preferences) per route (earbuds or not)
  and volume step, and starts a session, or a volume or route change, from the stored one. A stored path is
  not trusted: only the bands that decided when it was kept are restored, and each decides again once it has
  learned on 20 new frames and its running fit, started at 9 dB (not at the first frame's miss), has come
  within 3 dB. A first version seeded the fit with the first miss: quiet first frames vouched for bands they
  said little about, and a loud 800–2,500 Hz sound 1.3 s in, under-predicted by 18 dB, gave 1 onset on pure
  playback (room path, with a right and with a wrong stored path, at 20, 40 and 60 frames alike).

**Measured** with the same tool, detector on. Echo paths: `harness` is the debug echo simulator
exactly (gain, 30 ms late); `room` models a phone on a table (the speaker's band 300 Hz–6 kHz, a soft
clip, a 350 ms reverberation tail, 12 ms late, the reference stamped 25 ms early as if the output
latency were misjudged, room noise at −62 dBFS). Neither is an iPhone. Levels are the echo against the
reply: −12, −6 and 0 dB (the harness's 0.5 gain is −6 dB), and +6 and +12 dB as a stress. Each case
has the recording's 40 s before the sentence end as history (the detector lives for the whole run);
"warm" means it had learned the path when the reply began.

| | harness −12 / −6 / 0 dB | room −12 / −6 / 0 dB |
|---|---|---|
| onsets on pure playback (2,671 s each) | **0 / 0 / 0** | **0 / 0 / 0** |
| closest echo-only frame to deciding, worst recording | −2.4 / −1.4 / −1.2 dB | 0.0 / 0.0 / −0.1 dB (one frame; deciding needs 7 of 10) |
| learned after the phone first spoke, median | 4.5 / 4.2 / 3.9 s | 4.4 / 4.2 / 4.1 s |
| turns detected, detector warm (0.5 / 1 / 2 / 3 s) | 97 / 97 / 97 / 92% · 91 / 97 / 90 / 93% · 91 / 94 / 90 / 85% | 93 / 97 / 90 / 92% · 88 / 97 / 83 / 85% · 85 / 81 / 67 / 85% |
| detection delay, median | 96–496 ms | 106–376 ms |
| first-word loss, median (all cases, warm or cold) | 0 ms (40–80 ms at 0 dB) | 0 ms (90–120 ms at 0 dB) |
| reply speech the EN session heard (0.5 / 3 s) | 90 / 76% · 90 / 79% · 89 / 71% | 89 / 74% · 88 / 74% · 87 / 67% |
| reactions detected, warm | 64–94% · 53–81% · 40–85% | 71–100% · 50–79% · 40–71% |

Stress: at +6 dB no onset on pure playback on the harness path, 1 on the room path (of 2,671 s); at
+12 dB 0 and 1. At +6 dB warm detection is 57–93% for turns and 6–60% for reactions. Cold misses: a reply in the first ~4 s of the
phone's speech in a run is never detected (the path is not learned yet), as before R6.

**Measured after R7** (`run.sh replies -12` / `-6` / `0`, `false`, `erle`, `resume`; same harness, same 40 turns
and 20 reactions, the rule before R7 replayed beside it with `reactionMaxMs` 0 and the raw microphone). Detection
of onsets is unchanged; these are what follows an onset. Offline models, not an iPhone and not Gemini.

| summed over 0.5 / 1 / 2 / 3 s before the phone stops | harness −12 / −6 / 0 dB | room −12 / −6 / 0 dB |
|---|---|---|
| reactions heard by the EN session (warm) | 46 / 43 / 35 | 50 / 39 / 32 |
| … that stopped the phone, before R7 | 46 / 43 / 35 (all) | 50 / 39 / 32 (all) |
| … that stopped the phone, now | **0 / 0 / 1** | **0 / 1 / 1** |
| replies going on 1.7 s past their start while the phone plays: stopped it, before R7 | 28/30 · 29/32 · 30/32 | 26/30 · 25/31 · 26/32 |
| … now (stopped 1.2 s after their onset, p50 1.3–1.6 s after their first sound) | 24/30 · 25/32 · 25/32 | 24/30 · 23/31 · 20/32 |
| first-word loss of turns, p50 per placement, before R7 → now | 0 → 0–10 · 0 → 10–30 ms · 0–40 → 20–210 ms | 0 → 0–10 · 0 → 20–40 · 0–80 → 20–190 ms |
| turn frames reaching the EN session within 6 dB of their level, before R7 → now | 97–99 → 87–95% · 94–98 → 72–88% · 83–93 → 59–84% | 97–99 → 88–95% · 90–95 → 73–87% · 77–91 → 55–83% |
| reaction frames within 6 dB, before R7 → now | 87–96 → 69–70% · 80–88 → 46–57% · 63–87 → 26–43% | 92–100 → 70–81% · 67–85 → 42–58% · 44–77 → 19–42% |

Summed over both models and the three levels, **141 of 187 long replies stop the phone in the harness, so 46 of 187 do
not** (164 of 187 stopped it before R7). The earlier text and the coordinator's notes said 23, which is only the increase
(164 − 141).

- **The echo the EN session hears** (the loop): on pure playback the subtraction removes 22 / 26 / 30 dB of the
  echo's energy (harness −12 / −6 / 0) and 21 / 25 / 26 dB (room); 10 ms frames of echo at the voice detector's
  speech level fall from 38,042 / 42,222 / 44,909 to 894 / 690 / 3,085 (harness) and from 36,596 / 42,116 /
  46,286 to 763 / 1,085 / 1,822 (room), of about 165,000. Within a talk-over, echo reaching the EN session at
  speech level is p50 0–530 ms per case now (the phone speaks on, but subtracted) against 0–320 ms before R7
  (the raw echo of the pre-roll and the detection delay); the echo sits 9–23 dB under a reaction and 13–21 dB
  under a turn now, against 2–21 dB before (harness). Whether Gemini translates that residue is not measured.
- **What the subtraction costs**: it takes part of the talker's own sound where the echo is as loud (the table's
  frames within 6 dB). A reaction is under the phone's voice from start to end, so it loses most (19–81% kept).
  Losing a real sentence is the worse harm, so the margin is the gentler of those measured (threshold − 3 dB,
  bands the echo explains muted): +6 dB with neighbouring bins removed more echo (frames at speech level p50 20–30
  ms) but kept 56–61% of turn frames at −6 dB.
- **Pure playback** (2,671 s, `false`): **0 onsets** at −12, −6 and 0 dB on both models, closest echo-only frame
  as before R6–R7 (−2.4 / −1.4 / −1.2 dB harness, 0.0 / 0.0 / −0.1 dB room). Stress +6 / +12 dB: harness 0 / 0,
  room 1 / 1, as before. A first version paused learning after any stray excess frame, which moved the learned
  path and gave 2 onsets at −12 dB; learning now pauses only after an onset was decided.
- **Where the voice resumes** (`resume`, 4,213 stops inside speech in 32 recordings of the phone's Chinese):
  repeated p50 / p90 / max 60 / 220 / 310 ms (the start of the syllable; dips found 10–17 dB deep, p10/p50);
  800 stops fell in a dip and 466 had no dip within 300 ms, both resuming where they stopped. The rule before R7
  repeated 124 / 224 / 249 ms, from a chunk boundary that is usually mid-syllable.
- **The first seconds** (`run.sh cold -12` / `-6` / `0`; 40 turns starting 1, 2 and 3 s after the phone first
  speaks; "stored" learned on another recording with the same model and level, "wrong" on the other model 6 dB
  quieter; pure playback over all 38 recordings for each start):

  | caught 1 / 2 / 3 s in, of 40 | harness −12 / −6 / 0 dB | room −12 / −6 / 0 dB |
  |---|---|---|
  | from nothing (ready p50 3.9–4.5 s) | 0/0/2 · 0/0/0 · 0/0/7 | 0/0/2 · 0/0/3 · 0/0/5 |
  | stored path (ready p50 1.1–2.0 s) | 5/21/30 · 11/28/32 · 20/28/33 | 1/17/29 · 4/23/32 · 6/23/28 |
  | wrong stored path (ready p50 1.6–2.8 s) | 2/11/21 · 3/15/29 · 5/21/32 | 1/13/23 · 2/17/29 · 4/22/28 |
  | onsets on pure playback, each start | 0 | 0 |

  **Still unprotected:** the first second of the phone's speech even with a stored path (1–20 of 40 caught),
  the first ~4 s of the first session on a route and volume step (nothing stored), and the time a wrong stored
  path takes to be relearned. Two cold rules were considered and not built: a voice in the playback's own
  pauses (a pause of 300 ms or more is already outside the echo window, so the EN session hears it; a shorter
  one still holds the echo's reverberation), and a level above any echo the route allows (no measured ceiling
  for the iPhone's speaker at its microphone; a guessed one either never fires or fires on loud echo).
  Android keeps the path but, as before R7, has no volume observer: a volume change there is not relearned.
- **The stretch gap**: 500 ms instead of 300 ms caught 2 more long replies at −6 dB (15/17 against 13/17 at 2 s)
  and let 1 reaction stop the phone; 300 ms kept.

**Captions** (`run.sh captions`): the rule above, on the phone's real Chinese output of 39 recorded
runs, with its echo heard back as captions 2, 2.8 or 3.5 s later and a reply after the cut:
- echo pieces caught: 1,422 of 1,422 at each lag (47 of them single characters such as 我, 样);
- reply characters dropped as echo, ASCEND replies: 0 of 582;
- replies that reuse the phone's words, arriving before the echo of those words: multi-character ones
  kept in every case; a one-character reply equal to the phone's next unechoed character (是 after
  是的。是的。) is dropped (34 of 34 such cases at 2.8 s lag, 19 of 34 at 3.5 s). The phone's own echo
  after it is still caught. A reply repeating two or more of the phone's words verbatim before their
  echo arrives (about 2.7 s in the recorded runs) also loses those words' caption (`tests/swift`
  shows 去商店); its voice is translated, since the EN session hears it.

**Not measured:** a live run (no Gemini key): what Gemini makes of the subtracted audio (a reaction's, and a
reply's first 1.2 s, with the phone's echo 9–23 dB under them and spectral holes where it was louder), whether
it translates the residue of the phone's Chinese (the loop), the translated voice of the replies, and the loop
on the simulator with detection on (`TalkOver.ios.harness.ts` is ready: `CLIP=conversation`, gains 0.25 / 0.5 / 1, with and
without `TingDisableTalkOver`). The real iPhone 14 echo path: below.

#### On-device check: talk-over (iPhone 14, one AirPod)

One run on the phone sets the numbers. Debug build, console filtered to `com.simplythatguy.vayli`, `auto`
with one AirPod in (`earsAndSpeaker`), phone on the table between you, volume about 75 %.

1. **Learn.** You say three English sentences, a few seconds apart; let the phone speak each one in
   Chinese to the end, nobody talking over it. Open Settings › Latency and read `playback`:
   `talkOverReadyBands` should be 2 or more, `talkOverEchoDelayMs` a steady value (expected 10–100 ms),
   `talkOverFitDb` under 3, `talkOverClosestFalseDb` below 0, `talkOvers` 0. If `talkOverClippedFrames`
   grows, the speaker saturates the microphone: lower the volume and note at which step it stops.
2. **Pure playback.** Two more long English paragraphs, phone speaking to the end, silence around it.
   `talkOvers` must stay 0 and the AirPod must stay silent (no English back). A `talk-over N:` console
   line here is a false onset: write down its line (it carries the delay, gain, fit and threshold per band).
3. **Reply over the phone.** You say an English sentence; the roommate answers in Mandarin while the
   phone is still speaking, at four moments: right after the phone starts, in the middle, near its
   end, and a short 嗯 or 对 only. Expect for each reply:
   - `talk-over: speech over the loudspeaker since … ms ago, decided after … ms; the phone keeps speaking`
     (decided within about 0.4 s), then `talk-over N: a reply, … ms over the loudspeaker; paused zh-Hans
     (… ms kept, … ms of it heard already)` about 1.2 s later, and the phone's Chinese stopping then;
   - the answer's English in the AirPod with its first words, and its Chinese caption on screen;
   - `talk-over over: zh-Hans plays the … ms it kept` about 1 s after the roommate stops, and the rest
     of the Chinese from the phone, starting at the beginning of the syllable it stopped in.
   For the 嗯 or 对: `talk-over: a reaction (… ms over the loudspeaker …); the phone spoke through it`, and
   the phone's Chinese does not stop.
   Then stop listening and start again at the same volume: the console says `talk-over starts from the
   echo path learned before`, and a reply in the first seconds of the phone's speech is caught.
4. **The loop.** During step 3 listen for the phone's own Chinese coming back in English in the AirPod,
   and look for a line on screen that is the phone's Chinese shown as the roommate's. Either one means
   the check failed; note the console lines around it.
5. **Report** `getLatencySummary().playback` (all `talkOver*` fields), the console `talk-over` lines and
   what was heard at steps 2–4. To tune: if pure playback fires, raise `marginDb` (6) or `fireFrames` (7
   of 10) in `TalkOverDetector.Settings`; if replies are missed with a good fit, lower `marginDb`.

### `splitEars` (second priority)

`.playAndRecord` + `.allowBluetoothA2DP` (+ HFP listing, see `auto`). The EN voice goes to the owner's channel
(or the side its place names) and the ZH voice to the other channel of the A2DP stereo route; Mono Audio and HFP are reported as warnings. With no
stereo earbuds (phone speaker, or a route reporting one channel) both languages play everywhere and
the warning is `notHeadphones` or `monoOutput`. The iOS simulator's only output is "Speaker", so it
**cannot show the left/right split**.

### On-device test procedure: `auto` with one AirPods 4 bud (iPhone 14)

Only the owner's phone can prove this mode. Use a debug build with a valid key in Settings, Xcode
connected, and the console filtered to subsystem `com.simplythatguy.vayli`. Read the route fields either from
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
   sentence while the Chinese is still playing. Then run the talk-over check (§4, "On-device check:
   talk-over") with the roommate.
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
12. **Places and the AirPods microphone (AUDIO-ENGINE).** In the Audio sheet:
    - English in your bud, Chinese on the phone: the console shows `places asked: …` and the route event
      `englishPlaying: bothEars` (or your side), `chinesePlaying: phone`. Swap them: English from the
      phone, Chinese in the bud.
    - Chinese `none`: Chinese captions go on, nothing plays from the phone.
    - The AirPod microphone: `route after activate … in [BluetoothHFP…]`, `inputSource: airpods`,
      English in the bud, Chinese `none` or in the bud; then back to the phone microphone and check the
      `route changed` line shows `out [BluetoothA2DPOutput…]` again (not HFP).
    - Earbud detection in every state: with the bud in, while the phone speaks Chinese, the `route changed`
      lines must keep `earbuds true`. Start Ting with the bud in its case, then put it in: `earbuds true`
      and the places (or `auto`) move to the bud.
    - Lock the phone mid-conversation for a minute, unlock: `app active: connection alive, pong in N ms`
      or `replaced now`, never a wait of seconds.
13. **Report.** Send the coordinator:
    - the route events (all fields);
    - the Latency page values;
    - `getLatencySummary().playback`;
    - the console lines;
    - what was heard where at steps 3–10.

The Latency page does not yet show the mode, tier, bud fields or switch figures. The coordinator may
want the screen builders to add `activeMode`, `modeReason`, `isModeGuess` (with the one-tap
correction), `speakerTier` / `speakerTierDetail` and `playback.routeSwitches` / `routeSwitchMsMax`.

## 4b. Input audio: which microphone

**Ting listens with the phone's built-in microphone unless the owner chooses the AirPods microphone**
(`inputSource: 'airpods'`, AUDIO-ENGINE; the owner asked for "choosing where input comes from", and the Audio sheet
says what it costs: "Call mode: hears you best, others less; one sound in both ears"). With the phone's microphone:

- The session prefers `.builtInMic` (`setPreferredInput`), before and after activation and again after
  any route change that moved the input.
- `.allowBluetoothHFP` is set with `.allowBluetoothA2DP` only so a headset stays listed while the phone
  speaker plays (earbud detection, §4 `auto`); if a phone puts the earbuds' output in hands-free with it,
  it is dropped. In the dual-route tier Apple's dual route itself defines "the primary audio route is
  always the built-in microphone/speaker".
- Voice processing is never enabled.

Why the phone's microphone stays the default, and what the AirPods microphone costs:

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

Decision: not short, not inside, or after a question → `turn`; mid-clause → `embedded`; **the run asks for
or gives something → `turn`** (`LineForm`, below; an echo question such as "Really?" is left to behaviour); holder went on → `reaction`
when the line is a reaction by its own form (`LineForm.reacts` or `echo`), otherwise a **candidate**; holder did not go on (next words
late, `resumeMs` passed, or silence) → `turn`; else `pending`. `reaction`, candidate and `turn` are final;
`embedded` can still become a turn if the run grows, and a `reaction` becomes a candidate if the other
session's reading of the same run is one.

**Candidates (R3).** The engine has no meaning check, so it finalises a reaction only where the learning
core would with none: a line that is a reaction by its form (interjections and response words, a repetition,
a short line led by an interjection; `reacts` in `lineForm`, closed grammatical classes) or an echo question.
A short line with content of its own that is neither ("her phone died", 外卖到了, "hundred percent",
"definitely") is a candidate: it is sent to JS as `reaction` with its signals, the app's core decides it (its
meaning check, or a turn when there is none: rule S7 in `src/core/ack.ts`), and its held voice **waits for that
decision** (R3B-VOICE): the app calls `resolveReaction(reactionId, 'reaction' | 'turn')`, the engine drops the voice
for `reaction` and plays it at once for `turn`, and with no answer it plays the voice 1.2 s after the voice's first
chunk arrived (`VoiceGuard.appCapMs`, the same 1.2 s the app holds the line's text; checked on the engine's 100 ms
tick, so 1.2–1.3 s). Only an answer of `reaction` (or a reaction by form) drops it, and a line called a reaction
that grows into a turn is upgraded: the app then sends `turn`, and the run's audio that arrives from then on plays
and a late-burst drop for it ends; audio already dropped is gone (R4, `VoiceGuard.resolve`; tested in `tests/swift`
and `VoiceGuardCheck.kt`, failing on R3 first). Before R3 the engine made
every such line a reaction as soon as the speaker went on and dropped its translation, which the core with no
meaning check keeps as a turn; in R3 the voice was released at once, so "hundred percent" or "definitely" said over
the speaker was voiced even when the meaning check called it a reaction. On the core's fixture lines, 136 of the 291
lines that behaviour calls a reaction are candidates and 155 are reactions by form (`tests/fixtures/run-decisions.jsonl`).

#### A short line's own form (R1-ENGINE, R2-PREP)

Owner: "really, no way, theres infinite so its impossible to account for all, app should be intelligent to just
recognize any of them". A short line is a **turn** when it asks for or gives something, and stays a **reaction
candidate** when it only echoes or weighs what was just said. Decided by form first (grammar, never a list of
reactions), then by behaviour.

The form is `LineForm` (`ios/Core/LineForm.swift`, `android/.../core/LineForm.kt`), the same rule as the learning
core's `lineForm` (`src/core/ack.ts`; the classes are listed in docs/learning-core.md, "Acknowledgements"):

- **asks** (a turn): a question word with or without a mark (How much?, 多少钱, what time, 几点), a choice (A-not-A 贵不贵,
  还是, "tea or coffee?"), or a yes/no question with content of its own (is it far?, 你去吗？, 坏了吗？).
- **tells** (a turn): a number with a unit, a time, a place, a thing pointed at or owned, an aspect, a request,
  someone it is about (the blue one, 在冰箱里, 这个).
- **echo** (a candidate): a yes/no question with no content of its own: auxiliaries and pronouns alone (Is it?, Did
  he?), truth and response words (Right?, 是吗？, 对不对？, 真的假的？, 不会吧？), a stance adverb (Really?, Seriously?), an
  interjection before at most one word (Oh really?, No way?).

Decision order in `FloorTracker.classify`: not short, not inside, or after a question → `turn`; mid-clause →
`embedded`; **asks or tells → `turn`** at once, whatever the speaker does next; otherwise behaviour: the speaker went on
→ `reaction` (an echo question's voice is dropped like any reaction's); the speaker stopped (silence, or `resumeMs`
passed) → `turn` (they may be waiting for an answer). `ReactionEvent.asksQuestion` is `LineForm.asks`.

**The engine and the core agree line for line.** Both read `src/core/__tests__/fixtures/line-form.json` (505 lines:
every acknowledgement test line and the run texts used here), written by the core's `line-form.test.ts`:
`sh tests/swift/run.sh` checks the Swift port (505 of 505) and `sh tests/kotlin/run.sh` the Kotlin port (505 of 505,
compiled with the Kotlin compiler from the Gradle cache). **Behaviour decisions too (R3):**
`Modules/LiveInterpreter/tests/fixtures/run-decisions.jsonl` holds, for each of those lines said short inside
the holder's speech (once the holder went on, once they stopped), the core's `reacts`, `echo`, `turn` and its
`decideByBehaviour` result with no meaning check and with one coming; `run-decisions.test.ts` (bun) checks the file
is what the core decides, and the Swift and Kotlin checks feed each row to `FloorTracker` and require a
`reaction` exactly where the core says `ack` with no check, a candidate where only a check could make it one, and
a `turn` otherwise: 1008 of 1008 rows in both (2 of 1010 rows are not one run of their own script for the engine,
such as 666, and are skipped).

Before R2-PREP every short line ending in a question mark was a turn, so "Really?" and 真的吗？ were voiced over the
speaker, and the engine did not read the *tells* classes or question words without a mark (the core did), so such a
run could be shown as words of the turn while its voice was dropped.

**Replayed** (`tests/swift/replay`, the recorded probe runs of the `ack-*` and `mix-words` clips, before and after
R2-PREP): six of eight runs identical. `ack-questions`: "Really?" said in a pause with the speaker going on 600 ms later
is now a `reaction` and its Chinese voice (真的吗, 1,000 ms) is dropped; 多少 (no mark yet) is a `turn` one transcript
batch earlier. `ack-short`: "What" (no mark yet) is a `turn` one batch earlier. How much?, When?, 几点来?, 多少钱? stay
turns.

Measured earlier (R1-ENGINE, `ack-questions`, the probe with the real key, then replayed):

| Line | Before (af42c6d) | R1-ENGINE | R2-PREP |
|---|---|---|---|
| How much? | reaction | **turn** (ZH voices 多少钱？) | turn |
| When? | reaction, voice dropped | **turn** (什么时候？) | turn |
| Really? | reaction, voice dropped | turn (真的吗？) | **reaction** (speaker went on), voice dropped |
| 谁啊？ | not transcribed (the EN session heard "Chị à", Vietnamese; the ZH session dropped it) | the same: nothing to decide | the same |
| 几点来？ | reaction | **turn** | turn |
| 多少钱？ | reaction | **turn** | turn |

The core tests (`tests/swift/main.swift`) cover both languages: What time? / How much? / how much is it / the blue one
inside Chinese and 多少钱？ / 多少钱 / 谁啊？ / 几点来？ / 在冰箱里 inside English are turns at once and stay turns when
the speaker goes on; Really? / Seriously? / Is it? / 是吗 / 真的吗？ / 是不是？ wait, become reactions when the speaker
goes on and turns when the speaker stops; "No way." is still a reaction; 明天去Costco? stays embedded.

### What the engine does with the voice (`VoiceGuard`)

- **Hold:** voiced translated audio of the voice that would translate a `pending` run (target language =
  the holder's) is kept in memory instead of played, unless that voice was already speaking (the end of
  an earlier translation is never cut). `reaction` → the held audio is dropped. `turn` or `embedded` → it is
  played at once, through the same jitter buffer. A candidate → it stays held until the app's answer
  (`resolveReaction`): `reaction` drops it, `turn` plays it at once; the first answer for a run stands, except that `turn` after
  `reaction` upgrades it (the run's later audio plays, its late-burst drop ends), and an
  answer of `turn` also plays a voice the engine still holds as `pending` (the app placed the line as a turn at its
  text cap). A run that is no reaction by its own form (`LineForm` neither `reacts` nor `echo`) is never held more
  than 1.2 s after its first voice, pending or candidate; any other pending run at most 3.5 s. A run whose form
  makes it a turn is never held (it is `turn` at once).
  Tested (`tests/swift`, "VoiceGuard with candidates", and the same timelines in Kotlin,
  `tests/kotlin/VoiceGuardCheck.kt`): "her phone died" inside Chinese is still held when the speaker goes on, played
  when the app says turn, and played at 1.2 s after its first voice when the app is silent; "hundred percent" is
  dropped when the app says reaction; "yeah" is held, then dropped by the engine; "what time?" is never held.
- **Late reaction:** a run can be decided before its translation arrives (the speaker went on
  quickly). The next burst from that voice within 4 s, while the holder's language still holds the turn, is that
  translation: a reaction's (≤ 1.5 s) is dropped; a candidate's is held for the app's answer as above (dropped at
  once if the app already said reaction, played if it said turn).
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

#### The candidate's voice and the app's answer (R3B-VOICE), replayed

The same recorded runs through the Swift `VoiceGuard` with a model of the app (`replay/run.sh … --app`): `silent`
(never answers), `nocheck` (answers `turn` when the engine reports the candidate, as the core does with no meaning
check, rule S7), `check:624` / `check:819` (the meaning check sent at the run's first report answers after its
measured p50 / p90 with what the clip says the line is). Replay clock, ticks of 100 ms.

| Run | Clip says | Engine | `silent` | `nocheck` | `check:624` and `check:819` |
|---|---|---|---|---|---|
| `ack-zh-spaced` "Definitely." | reaction | candidate, decided before its voice arrived | 当然 held, played after **1270 ms** (cap) | played at once (0 ms) | **dropped** (late burst, 0 ms) |
| `ack-en-spaced` 没错。 | reaction | pending 278 ms, then candidate | "That's right." held, played after **1278 ms** (cap) | played after 278 ms (the engine's own wait, as in R3) | **dropped** after 278 ms |
| `ack-zh-para` "100%," | reaction (clip text "hundred percent") | candidate | nothing was voiced | the same | the same |
| `ack-zh-spaced` yeah, No way. | reaction | reaction by form | dropped (514, 679 ms) under every model | | |
| `ack-short` "Okay, sure." | turn | pending, then turn by silence | played after 519 ms under every model (the engine's silence rule, not the app) | | |
| every answer after a question (`ack-turns`, `ack-short`, `ack-zh-spaced`, `ack-en-spaced`: No., 不在。, 好啊, 早上8点。, Eight in the morning., 好的。, Sure, I will…, 可以，我明天…) | turn | turn at once | never held (0 ms) under every model | | |

Before this change (R3, the same replay): "Definitely." played at once and 没错 after 278 ms whatever the app decided.
On these recordings no real short turn is a candidate, so the app's answer changes no real turn's wait here; the
two candidates are both reactions, dropped once the meaning check answers and voiced at the cap when the app is
silent. The real-turn waits for candidates are measured on the blind sets in calm-transcript.md 11.11 ("Placed once",
voice columns): 0 ms with no check, at most 60 ms (check at p50) and 255 ms (p90) when the app answers, 1200 ms
with the app silent. Unmeasured: the real engine on the simulator (no key this round) and real voices.

When the translated voice arrives after the short line's own text, measured on these runs (the line's own
translation, its first voiced chunk): 是的 +564 ms, That's right. +727 ms, Okay. +778 ms, No. +1078 ms.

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

## 4i. Who is speaking: speaker identity in the engine (iOS)

The engine feeds `app-speakerid` (docs/speaker-id.md) and acts on its decisions. Android has no
speaker identity yet (speaker-id §9): there, none of this runs and every event's speaker fields stay
absent.

### What the engine sends (`TingSpeakerSegment`, in-process)

- The microphone ring (`MicRingBuffer`, 2 minutes, 16 kHz Int16) is now kept on every run, not only
  with `enableClipSaving` (3.8 MB). `saveClip` still needs `enableClipSaving`.
- **Early calls:** when an utterance has run 1.5 s and is still open, its first 1.5 s
  (`startSample ..< startSample + 24000`), `isFinal: false`; again at 2.5 s, its first 2.5 s.
  - Why a second one (beyond speaker-id §7): the module caps a decision's confidence by length below
    2 s of speech (`confidentSeconds`), and the 1.5 s call holds 0.7–1.3 s of speech, so it can never
    reach the 0.8 a mute needs. Measured in the first simulator run: every early decision was 0.38–0.55.
- **Final call:** at the voice detector's end of the utterance, the whole of it, `isFinal: true`.
- Posted from the engine queue, never the audio thread. Keys: `pcm` (Int16 LE `Data`), `startMs`,
  `endMs` (monotonic ms), `utteranceId`, `language` (`en` / `zh` once a source text shows it),
  `isFinal`, `overlap`, `budsInEar` (`AudioRouteInfo.budsInEar` one or two with `budsConfidence` ≥ 0.8).
- **The phone's own voice never teaches a voiceprint:** every microphone range the echo gates or the
  own-playback gate covered (4e) is zeroed in the segment.
- **`overlap`** is set when the utterance holds a reaction run, or a short run still pending (4d: a
  `ReactionBook` entry for the utterance decided `reaction` or `pending`).
  - Not `turn` entries: every change of language between people opens one, and so does one person
    switching language mid-utterance. Flagging them (the first version) marked 13 of 16 decisions
    `unknown/overlap` on the two-voice clip, both the owner's and the roommate's.
  - Not `embedded` words (明天去Costco): they are the speaker's own.
  - On the early calls this is rarely known yet: runs are decided from transcripts that arrive
    0.8–1.6 s late.

### What the engine receives (`TingSpeakerDecision`) and passes on

Each decision is handled on the engine queue and:

1. is sent to JavaScript as a **`SpeakerEvent`** on `addOnSpeakerListener` (and
   `LiveEngine.subscribeSpeakers?` in `src/live`):

   | field | meaning |
   |---|---|
   | `utteranceId` | the engine's utterance id, as on `TranscriptEvent` |
   | `speakerId?` | the voice matched (`confirmed` or `provisional`); absent when `unknown` |
   | `likelySpeakerId?` | a strong but unconfirmable resemblance; diagnostics only, never show it |
   | `ownerId?` | the voice currently believed to be the owner |
   | `status` | `confirmed`, `provisional` or `unknown` |
   | `reason` | the module's reason (`matched`, `newVoice`, `tooShort`, `overlap`, `mixed`, `ambiguous`, …) |
   | `confidence` | the match's confidence, 0…1 |
   | `ownerProbability`, `ownerConfidence` | how likely this voice is the owner; how sure the module is of `ownerId` |
   | `speechSeconds` | seconds of speech the decision rests on |
   | `isOwner` | the owner said it (module rule: owner confidence ≥ 0.8 and a match to the owner's confirmed voice; R2 removed the earlier 0.7 match bar, and how sure the match is stays in `confidence`; speaker-id §3) |
   | `isFinal`, `revisesEarlier` | the early (`false`) or final decision; a final that changed the early one |
   | `startMs`, `endMs` | the segment's monotonic range |
   | `mutedVoice?` | `en` or `zh-Hans`: the translated voice the engine is **not** playing for this utterance (below). If the spoken language became known only after the decision, the event is sent once more with `mutedVoice` set when the voice is first dropped |
   | `timestampMs` | when the engine received it |

   Per utterance expect an early event (if it lasted over 1.5 s) and a final one; the final one wins.

2. is copied onto **every later `TranscriptEvent` and `ReactionEvent` of that utterance**, as
   `speakerId?`, `speakerStatus?`, `speakerConfidence?`, `isOwner?` (the latest decision's
   `speakerId`, `status`, `confidence`, `isOwner`). The first events of an utterance usually go out
   before any decision (source text arrives 0.8–1.6 s in, the early decision about 1.5 s in), so the
   app should join by `utteranceId` with the `SpeakerEvent`s rather than wait for these fields
   (speaker-id §8 and `src/speakers/turnSpeakers.ts` do exactly that).

### Not voicing a translation back to its speaker (E2)

The review found the owner's own Chinese voiced back into their ear in English, and a roommate's
English read back to them in Chinese. `SpeakerGate` (`Core`, the same rule as `voicePolicy` in
`src/speakers/attribution.ts`):

- A decision counts only when it is sure: `status == "confirmed"`, `confidence ≥ 0.8`, and
  `ownerConfidence ≥ 0.8` (the owner is surely known).
- The owner (`speakerId == ownerId` and `isOwner`) spoke Chinese → the English voice (`ownerLanguage`)
  is not played for that utterance.
- Anyone else spoke English → the Chinese voice (`otherLanguage`) is not played for that utterance.
- Everything else, including any unsure, provisional or unknown decision, a voice never heard
  before, and every moment the owner is not yet surely known: both voices play exactly as before.
- **Captions are never touched**: source and translation text events go out as before; only audio is
  dropped. `PlaybackStats.speakerMutedMs` counts the dropped audio.

**Timing.** Each translated chunk belongs to the utterance whose translation text it follows (the
same attribution as `VoiceMark`). When a voice's first chunk for an utterance arrives before that
utterance has any decision, and that voice could still be muted (the owner is known, and the spoken
language does not rule it out), the chunk is **held** (on top of the reaction guard of 4d), until:

- a decision arrives: sure and muting → the held audio and the rest of that utterance on that voice
  are dropped; unsure → it plays at once, **unless** the unsure decision already points to this
  voice's mute (`confirmed`, naming the owner for the English voice or someone else for the Chinese
  voice): then it stays held for the next call;
- or 500 ms after the latest call was posted (1.5 s, 2.5 s, or the final call of a shorter
  utterance) → it plays.

So the longest a translation can wait is about 3 s after its speaker started (the 2.5 s call plus
500 ms), and only when the voice already looks like the one that will be muted. A translation that
turns out not to be muted is delayed by at most that; one whose voice is not a candidate is not
delayed at all.

Nothing is held while the owner is unknown, so before the owner is found there is no cost at all.
The longest hold is in `PlaybackStats.speakerHoldMsMax`. If the voice moves on to another utterance
while holding, the held audio is settled first, so another speaker's translation is never dropped by
someone else's decision. A sure *final* decision that arrives after the utterance's audio started
playing mutes the rest of it, never what already played.

### Measured on the simulator (`Speakers.ios.harness.ts`, real key, 2026-12-07)

The clip (`tools/live-probe/speaker-clips.ts`): three real bilingual speakers from ASCEND (owner =
speaker 24, roommate = 20, unknown = 16), 70 s: the owner's Chinese ×2, the roommate's English ×2,
the owner's English, the roommate's Chinese, then the unknown voice in Chinese and English. Two runs
through both live sessions:

- **Control:** voices forgotten, so the owner is unknown.
- **Taught:** 11 other utterances of each voice fed to the module first (both confirmed, `spk-1` and
  `spk-2`), then "this is me" on `spk-1`.

Translated voice heard per utterance (from `VoiceMark`s), final run:

| Part | Control: voice heard | Taught: final decision | Taught: voice heard | Captions |
|---|---|---|---|---|
| owner, Chinese | English 3,510 ms | `spk-1` confirmed, 1.00, `isOwner`, `mutedVoice: en` | **English 0 ms** | source and English text shown |
| owner, Chinese | English 3,660 ms | `spk-1` confirmed, 1.00, `isOwner`, `mutedVoice: en` | **English 0 ms** | shown |
| roommate, English | Chinese 5,080 ms | `spk-2` confirmed, 1.00, `mutedVoice: zh-Hans` | **Chinese 2,600 ms** (the 2.5 s call was 0.78, below 0.8: it played until the final call muted the rest) | shown |
| roommate, English | Chinese 3,740 ms | `spk-2` confirmed, 1.00, `mutedVoice: zh-Hans` | **Chinese 80 ms** | shown |
| owner, English | Chinese 3,940 ms | `spk-1` confirmed, `isOwner` | Chinese 3,330 ms (plays: correct) | shown |
| roommate, Chinese | English 3,850 ms | `spk-2` confirmed, 0.83 | English 4,740 ms (plays: correct) | shown |
| unknown, Chinese | English 6,300 ms | `unknown` (overlap) | English 7,110 ms (plays) | shown |
| unknown, English | Chinese 3,420 ms | `spk-3` provisional, new voice | Chinese 3,620 ms (plays) | shown |

- Control: nothing muted or held (`speakerMutedMs` 0, `speakerHoldMsMax` 0). Every voice was a new or
  provisional voice there, and nothing was muted.
- Taught: 16.8 s of translated voice not played. All of it came from the four utterances that went back to
  their own speaker. Nothing that belonged to the other person or to the unknown voice was dropped.
- Earlier runs of the same harness found two bugs, both fixed before this run:
  - `turn` runs flagged as overlap (13 of 16 decisions `unknown/overlap`).
  - Silent chunks counted as muted (52 s "muted"), with the risk of dropping a newer speaker's first
    chunk. Now only speech is dropped, and never once a newer utterance began 1.2 s before.

**Cost next to two live sessions** (same runs, Debug build on the simulator; the Mac's CPU, not an A15):

| | control | taught |
|---|---|---|
| segments posted / embeddings / dropped | 24 / 27 / 0 | 24 / 27 / 0 |
| embedding p50 / p95 | 32.4 / 55.0 ms | 33.0 / 56.4 ms |
| speaker worker CPU over the 80 s run | 855 ms (1.07% of one core) | 858 ms (1.08%) |
| app footprint at start → end of the run (whole app: both sessions, audio, model) | 37.2 → 45.9 MB | 43.2 → 58.6 MB |
| engine's own addition | the microphone ring kept on every run: 3.84 MB (2 min × 16 kHz × 2 B) | the same |
| lag p50 / p95 (first translated voice after speech start) | 2,836 / 3,255 ms | 2,646 / 2,871 ms |
| longest hold of a translation for its decision | 0 ms | 513 ms |

The holds only affect voices that were candidates for a mute, and lag did not rise (it fell, within
the model's spread). The footprint grows over a run in both cases, so the module's own share cannot
be separated from it here; speaker-id §1 measured +0.2 MB at model load and +1.2 MB after 218
embeddings. **On the iPhone 14 all of this must be measured again**: CPU share, the 2.5 s call's
timing, and how often the owner's own Chinese still reaches their ear.

**Reactions by speaker (speaker-id §7.7, R2).** Every decision also tells `FloorTracker` the
utterance's sure voice (`confirmed`, confidence ≥ 0.8), or that it is unsure. Where two utterances have
sure, different voices, text in the same script is two runs, so a roommate reacting in English inside
the owner's English, or the owner's 对对对 inside a roommate's Chinese, is judged by the same signals as
a reaction in the other script (and is never "embedded": it is another person). An unsure voice adds no
boundary: its words stay with the turn they arrived in, never swallowed. Runs are rebuilt from the
pieces at every call, so a voice decided at the end of its utterance still splits. Limits: a voice is
known per utterance and only from 0.6 s of speech, so this catches a reaction said in a pause of its
own; one said over the speaker is inside the speaker's utterance (flagged `overlap`, decided
`unknown`), and "yeah" alone is under 0.6 s (`tooShort`). A same-language reaction is decided for the
screen (`ReactionEvent`) only: the voice that would translate it is the one translating the
turn-holder, in the same stream, so it is never held or dropped for it. **A same-language reaction's
translation cannot be muted separately: it is heard, in the holder's translation stream.** Tested in `tests/swift`
("FloorTracker by voice") and the Kotlin check; not yet seen with real voices.

**How often the owner's own Chinese is still voiced back (R2, `tools/speaker-probe`, `run.sh simulate
ascend households=60`, `results/final-ascend-r2.txt`).** Of the owner's 3,206 final decided segments:

| When the segment was decided | Segments | `isOwner` | Muted if Chinese (also needs match ≥ 0.8) |
|---|---|---|---|
| before the owner was known (owner confidence < 0.8) | 2,221 (69.3%) | no | no |
| after, matched to the owner's voice | 985 (30.7%) | yes (was 697 before R2) | 612 (19.1% of all; 62% of these) |

- `isOwner` was set on only 21.7% of the owner's segments. Most of the gap (69.3%) is the owner not yet
  being known, which is a limit, not a defect: the owner is found after a median 84.5 s of their speech,
  and never in 13 of 60 households. The defect was a second bar in the module: a segment matched to the
  owner's confirmed voice after the owner was known still needed match confidence ≥ 0.7, which hid 288
  of the owner's own segments (9.0%). No roommate segment was ever matched to the owner's voice once the
  owner was known (0 of 1,325), so the bar bought nothing; it is removed (speaker-id §3.7), and the mute
  rule keeps its own 0.8 match bar.
- What remains: until the owner is known their Chinese is voiced back in English; after that, 38% of
  their segments match below 0.8 and are still voiced back. "This is me" (owner confidence 1) removes
  the first part at once.

## 5. Native module API (`app-liveinterpreter`)

Spec: `Modules/LiveInterpreter/src/LiveInterpreter.nitro.ts`; types are in `src/types/`.

| member | what it does |
|---|---|
| `new LiveInterpreter()` | creates the engine |
| `state: LiveState` | `idle`, `connecting`, `listening`, `reconnecting`, `error` or `paused` (another app has the audio, 4f) |
| `start(config)` | opens both sessions, then the mic. Resolves when listening or in error; runtime failures arrive as state events |
| `startFromFile(path, config)` | the same pipeline fed from a 16-bit WAV in real time (the testing input) |
| `stop()` | stops audio and closes both sessions |
| `holdMicrophone(hold)` | lends the microphone to tone practice for a few seconds and keeps both sessions open; `false` listens again with no reconnect (docs/platform.md §10.7); `false` on Android |
| `requestMicrophonePermission()` | shows the system prompt if needed |
| `requestHeadMotionAccess()` | asks for Motion access, used only to confirm a worn AirPod and its ear (iOS); `false` on Android |
| `setOutputMode(mode)` | changes the output mode live; a manual choice overrides `auto` (and the places) until earbuds connect or disconnect |
| `setPlaces(englishPlace, chinesePlace, inputSource)` | where each language plays and which microphone listens, live (§4 "Places"); both `auto` with `phone` hands back to `outputMode`; ends a `setOutputMode` choice |
| `deleteClip(utteranceId)` | deletes the clip `saveClip` wrote for the utterance (its logged line was removed, such as a line decided a reaction); runs on the engine's queue after any earlier `saveClip`, so a clip still being written is deleted after it is written; resolves when none is left (R3B-VOICE) |
| `resolveReaction(reactionId, 'reaction' \| 'turn')` | the app's decision about a run the engine cannot finalise (a candidate, sent as `reaction` with voice `held`): drops or plays its held translated voice; applied at once on the engine's queue; the first answer for a run stands, except that `turn` after `reaction` upgrades it (later audio of the run plays; audio already dropped stays dropped); with none the voice plays 1.2 s after it arrived (4d, R3B-VOICE) |
| `saveClip(utteranceId)` | path to a 16 kHz mono WAV of the utterance's microphone audio (200 ms before to 300 ms after; last ~2 minutes buffered; needs `enableClipSaving`). Saved in storage the system never clears and that is not backed up: iOS `Application Support/TingRecordedClips/` (excluded from backup), Android `noBackupFilesDir/recorded-clips/` (R1-ENGINE; before, Caches / `cacheDir`, which iOS and Android may empty while saved phrases still point at the clip) |
| `getLatencySummary()` | p50/p95 per stage (capture, model, playout, lag) over the last 50 utterances, plus `playback` health |
| `getRoute()` | output kind and name, stereo, Mono Audio, output latency, warning, active mode, echo-cancelled input, `speakerTier`, `speakerTierDetail`, `routeSwitchMs`, `budsInEar`, `budsConfidence`, `requestedMode`, `isModeGuess`, `modeReason`, `budSide`, `isHeadMotionActive`, `earbudsConnected`, `airpodsMicAvailable`, `englishPlaying`, `chinesePlaying`, `inputSource` (§4 "Places") |
| `addOnStateListener` | `{state, issue, detail, timestampMs}`. `issue` is `none`, `noKey`, `microphonePermission`, `network`, `keyRejected`, `audioRoute`, `audioDevice` or `server` |
| `addOnTranscriptListener` | `{utteranceId, role: source/translation, session, language, text (full text so far), isFinal, timestampMs, speechStartMs, segments?}`; `segments` on source events: the text by script (4c) |
| `addOnLevelListener` | about 15 Hz: `{inputLevel, isSpeechDetected, isOwnerEarPlaying, isOtherEarPlaying}` |
| `addOnVoiceListener` | `VoiceMark` per voiced chunk of translated audio: when it reaches the ear, against the translation text it carries (4h) |
| `addOnMeterListener` | about 30 Hz while listening: `MeterEvent {bands[5], level, isVoice, isPhoneSpeaking, timestampMs}` for the listen control (4g); a still reading is sent once |
| `addOnTimingListener` | per translated utterance: speech start, first chunk sent, first translation received, first translation heard, `lagMs` |
| `addOnRouteListener` | `AudioRouteInfo` on start, on route changes and on fallbacks |
| `addOnReactionListener` | `ReactionEvent` per short run said by the side not holding the turn: S1–S5 signals, decision (`pending`, `reaction`, `turn`, `embedded`; a `reaction` whose voice is `held` once the speaker went on, or `none`, is a candidate the app answers with `resolveReaction`, 4d), voice (`none`, `held`, `dropped`, `released`), `heldMs` (4d) |
| `addOnSpeakerListener` | `SpeakerEvent` per speaker decision (early and final) with `mutedVoice` (4i); iOS only |

`LiveConfig`: `apiKey`, `ownerEar` (used by `splitEars`), `ownerLanguage` (`en`), `otherLanguage` (`zh-Hans`), `ownerGain`,
`otherGain`, `outputMode`, optional `englishPlace`, `chinesePlace` (absent: `auto`) and `inputSource` (absent: `phone`), `enableClipSaving`, `chunkMs`, and optional `reaction` (`ReactionConfig`:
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

**Added by R1-ENGINE (all additive; existing callers still type-check):**

| where | addition |
|---|---|
| `ReactionEvent` | `asksQuestion?: boolean`: the run itself is a question, so it is a `turn` (4d, "Questions") |
| new type | `SpeakerEvent` (4i); `LiveInterpreter.addOnSpeakerListener`; `src/live`: `LiveEngine.subscribeSpeakers?(listener)` and the `SpeakerEvent` re-export (not a `LiveEvent` member, so exhaustive switches over `LiveEvent` are unaffected) |
| `TranscriptEvent`, `ReactionEvent` | `speakerId?`, `speakerStatus?`, `speakerConfidence?`, `isOwner?`: the utterance's latest speaker decision (4i) |
| `PlaybackStats` | `rotations?` (connection rotations, §1), `heldDroppedMs?` (held audio past the 10-minute cap, §4.2), `speakerMutedMs?` and `speakerHoldMsMax?` (4i); talk-over (§4): `talkOvers?`, `talkOverPausedMs?`, and the detector's numbers for tuning on a phone `talkOverReadyBands?`, `talkOverEchoDelayMs?`, `talkOverEchoGainDb?`, `talkOverFitDb?`, `talkOverClosestFalseDb?`, `talkOverDetectMs?`, `talkOverClippedFrames?` |
| behaviour (not shape) | the microphone ring is kept on every run (speaker identity), not only with `enableClipSaving` |
| behaviour (not shape) | `saveClip` paths are under Application Support / `noBackupFilesDir`, not Caches (§5 table) |
| debug key (iOS) | `TingForceRotationAfterMs` (force a rotation) |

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
  `requestMicrophonePermission`. The native engine also has `deleteClip` and `resolveReaction` (optional on the
  interface; the demo has neither). The live session calls `resolveReaction` with the feed's decision about every
  short run (`LiveFeed`'s `onReactionDecided`, once per run) and `deleteClip` when the feed takes a logged line out of
  the log (`onUnlogged`).
- `NativeLiveEngine` wraps the module and also has `startFromFile`.
- `DemoLiveEngine` replays a scripted bilingual conversation. The texts and translations are real
  Gemini output from the probe, and the timing is the measured timeline: captions about 1.3 s in,
  translation text about 1.6 s, voice heard about 2.2 s, finals 1.5 s and 2.5 s after the speaker stops.
  - It emits every event type except `reaction`, with levels at 15 Hz and a meter at 30 Hz through
    `subscribeMeter` (4g). Source events carry one segment (the line's language).
  - Options: `{ timeScale, loop }`.
  - `saveClip` rejects, because the demo has no recorded audio.
  - `createLiveEngine` returns it when no key is set (the "demo" state).
- `DEFAULT_LIVE_CONFIG`: `auto`, places `auto`/`auto` with the `phone` microphone, left ear (used by
  `splitEars`), `en`/`zh-Hans`, gains 1, clip saving on, 40 ms.
- `LiveEngine.setOutputMode?(mode)` and `setPlaces?(english, chinese, input)` are optional on the interface: both
  engines implement them, and existing fakes still type-check. The demo engine has AirPods (and their microphone)
  connected and reports the places as the native rule plays them (`tools/live-probe/tests/demoEngine.test.ts`).

## 7. Platform notes

**iOS** (`Modules/LiveInterpreter/ios`):

- One `AVAudioEngine`. The input node feeds an `AVAudioSinkNode`; the real-time thread only copies
  into `FloatRing`. A worker thread (`CaptureWorker`) low-passes and resamples to 16 kHz
  (`StreamResampler`, which keeps its state across buffers). See "Capture" below.
- Each language has one `AVAudioPlayerNode` → `AVAudioUnitTimePitch` (bypassed at 1×) → main mixer.
- Route changes, interruptions, media-services resets and `AVAudioEngineConfigurationChange`
  rebuild the graph. Mono Audio is observed through `UIAccessibility`.
- `Info.plist` has `NSMicrophoneUsageDescription` and `UIBackgroundModes: audio`, so listening
  continues with the screen locked.

### Capture: the audio thread, and stopping (R1-ENGINE)

Before: the microphone callback took an `os_unfair_lock` to write into the ring, and the worker's
`read()` allocated an array and copied sample by sample under the same lock; a stopped worker could
still deliver audio into the next capture (its `running` flag was a plain variable read on another
thread, and audio it had already queued on the engine queue was delivered regardless).

Now (`Core/FloatRing.swift`, `Core/CaptureWorker.swift`):

- **The audio thread never waits or allocates.** Its one system call is the non-blocking semaphore
  signal that wakes the capture worker (`CaptureWorker.notify`); a signal never blocks, and replacing it
  with a polling worker would add up to a poll interval of latency to every chunk. `FloatRing` is single-producer,
  single-consumer, allocated once. The audio thread only ever *tries* the lock; if the worker is
  copying out at that instant, the samples go to a small preallocated staging area only the audio
  thread touches and are moved in on its next callback. The worker also only try-locks (spinning with
  `sched_yield`), so the lock never has a waiter and the audio thread's unlock never wakes anyone. The
  worker copies out with one or two `memcpy`s into its own preallocated buffer. Why a try-lock rather
  than atomics: the module deploys to iOS 16, and Swift's `Atomic` needs iOS 18.
- **A stopped capture can never deliver into the next one.** Every attach of the microphone (start,
  and each restart after a route or format change) begins a capture generation (`CaptureGenerations`,
  engine queue only); stopping ends it. Each delivery carries its generation and is refused on the
  engine queue unless it is current, so the refusal is ordered with the stop itself. The stop flag is
  lock-protected.
- Android: the microphone thread posts each read to the engine's handler; reads posted before a stop
  could run after it, or after the next start. The engine now drops reads from an ended capture
  generation the same way (`captureGeneration` in `LiveEngine.kt`). `AudioRecord` runs on an ordinary
  thread there, not a real-time callback, so no ring is involved.

**Measured** (`sh Modules/LiveInterpreter/tests/swift/capture/run.sh 4`, the real `FloatRing`,
`CaptureWorker` and `CaptureGenerations`): an "audio thread" writes 512-frame buffers every 2.6 ms
(4× the hardware rate) while the engine queue stops and restarts capture every 15–40 ms at 48, 44.1
and 24 kHz (113–118 cycles in 4 s), the queue stalls 4 ms on every 7th delivery, and every core is
busy. A second phase writes every 1 ms while the reader is descheduled for 150–400 ms at a time, so
each read drains a full 2 s ring. The same test was compiled against the code before R1-ENGINE:

| | stale deliveries reaching the engine | longest write, cycling | longest write, slow reader | captures that delivered nothing |
|---|---|---|---|---|
| before (af42c6d), 2 runs | **19, 26** (17 in a third) | 19–23 µs | **155 µs** (waited for the reader) | 0 |
| **after** | **0** | 26.6 µs (preemption under load, no lock wait) | **1.2 µs** | 0 |

The test fails on any stale delivery, any write over 1 ms, any write over 100 µs while the reader is
slow, or any capture that delivered nothing.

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
| `bun tools/live-probe/repeat-replay.ts` | every recorded rotation (both sessions) through the rotation repeat filter, the R5 rule (old output only, the replacement's input ignored) and the current one (R7: confirmed only before the replacement's first input plus 100 ms), held items released at their deadline in time order: repeated voice heard and new voice cut in ms, the repeated text heard, when the replacement's first input came against its last repeated and first new piece, how many new pieces were held and the longest any item waited (§1) |
| `bun tools/live-probe/readbacks.ts` | every hand-labelled read-back of the nine recorded runs, the line it says back, and the lines in the other language owed when it came, with whether and when each then got its own translation (§1, R7) |
| `sh Modules/LiveInterpreter/tests/swift/tracker/run.sh <run> <clip> --oracle <tsv> --summary [--parts] --readbacks` / `--lags` | where every labelled read-back ended up; per translation piece, its lag from its line's start, from the session's own source and from the session's first transcript piece that could hold the line, and the newest line begun before it (§1, R7 measurements) |
| `sh Modules/LiveInterpreter/tests/swift/tracker/score.sh [--verbose] [--parts]` (`TRACKER=<file>` for another `UtteranceTracker.swift`, `CORE=<dir>` for another `Core`) | the nine recorded conversations through the tracker, lines made by the engine's `VoiceActivity` over each clip's audio (`--parts`: the clip's parts), scored against the hand labels in `tests/swift/tracker/oracle/` (one row per translation piece: the line it translates): lines with their own translation, part of it, none, or another line's (§1, R6 table) |
| `sh Modules/LiveInterpreter/tests/swift/sourcelag/run.sh [--verbose]` | the lag from speech to its source text on every recorded probe run whose audio can be rebuilt (`runs.tsv`, `texts.tsv`): a line's first words after it began, its last words after it ended, pieces after its end that did not hold them, and speech rate, per spoken language and session (§1, R6B) |
| `sh Modules/LiveInterpreter/tests/swift/sourceattack/run.sh [--verbose] [--stall]` (`CORE=<dir>` for another `Core`) | source placement attacked with two lines in a row at five gaps, both languages, reactions, an unheard first line, lower-case continuations, every tick phase and three delays (`--stall`: a 1.4 s delay): cases with every word on its line, words misplaced (§1, R6B) |
| `bun Modules/LiveInterpreter/tests/conversations.ts [--random <n> <seed> <file>] [--random-both <n> <seed> <file>] [--echoes <file>] [--reciprocal <file> [--longer]]` | writes `tests/fixtures/conversations.tsv`, the constructed conversations that `tests/swift` and `tests/kotlin/TrackerLateCheck.kt` replay (§1, R5 and R6); `--random` writes random ones with one event, `--random-both` random ones in both languages with an event on each side, echoing answers and read-backs, `--echoes` every echoing question-and-answer pair at every timing and split, `--reciprocal` every answer in the same words (both directions, every timing, split and lag, with and without the first line said back, five lines after; `--longer`: answers that go on) |
| `sh Modules/LiveInterpreter/tests/swift/conversations/run.sh <file.tsv> [--all]` (`TRACKER=`, `CORE=` as above) | replays any conversations file through the Swift tracker: how many pass, and the failures |
| `bun tools/live-probe/length-pairs.ts` | how long translations are against their source in the probe runs, per direction, whole and by sentence, and the first sentence against its line (the tracker's length bounds, §1) |
| `sh Modules/LiveInterpreter/tests/swift/tracker/run.sh results/<run>.json clips/<clip>.json [--oracle <tsv>]` (`TRACKER=<file>` builds it with another `UtteranceTracker.swift`) | a recorded run with its clip's speech times through the Swift `UtteranceTracker`: where every translation piece was placed and each line's final source and translation (§1, R4) |
| `bun test tools/live-probe/tests` | PCM framing, resampling, levels, stereo routing and mixing, protocol shapes, playback policy, stats, the demo engine timeline (with segments), and the probe's copy of the rotation repeat filter |
| `bun test Modules/LiveInterpreter/tests/run-decisions.test.ts` | `tests/fixtures/run-decisions.jsonl` is what the core's `lineForm` and `decideByBehaviour` decide (rewrite with `UPDATE_RUN_DECISIONS=1`) |
| `sh Modules/LiveInterpreter/tests/kotlin/run.sh` (needs `JAVA_HOME`, openjdk 17) | the Android core's `LineForm` and run decisions against the core's fixtures, `HeldAudio`, the rotation rules, the floor tracker's voice boundary, the voice guard's candidates and the reaction → turn upgrade (`VoiceGuardCheck.kt`), and the utterance tracker on run 1's late translation, the stall and skip cases, held source pieces and the constructed conversations, and the places rule (`AudioPlacesCheck.kt`, the same cases as the Swift core), on the JVM. Each run compiles into a new empty directory and stops with exit 1, naming the files, when a compile fails (before R7 it ran the previous build's classes) |
| `bun tools/live-probe/mixed-clips.ts` | makes the mixed-language and reaction clips (`mix-*`, `ack-*`, `platform-*`) and a `.json` beside each with where every part was placed |
| `bun tools/live-probe/timeline.ts results/<run>.json clips/<clip>.json` | what each session returned over time for one probe run of one composed clip (probe with `--gap-ms 1000`) |
| `sh Modules/LiveInterpreter/tests/swift/replay/run.sh results/<run>.json clips/<clip>.json [--chunks] [--no-hold] [--no-repeats] [--app silent\|nocheck\|check:<ms>]` | replays a recorded run through the Swift `VoiceGuard`: every reaction decision, held, dropped and released audio, with the reason for each dropped chunk; `--app` models the app's answer for candidates (4d) and prints each run's end state |
| `sh Modules/LiveInterpreter/tests/swift/run.sh` | the Swift core compiled with `swiftc` on macOS: resampler (chunk-edge continuity, anti-aliasing), chunker, routing, jitter buffer, stats, backoff, ring buffer, WAV, VAD, protocol, utterance tracker, output plan, echo gate, script detection, the rotation repeat filter, the run decisions against the core's fixture, the voice guard's candidates and the reaction → turn upgrade, a late translation (run 1, a stall, a skip), the meter (band split, scaling, attack and release, floor adaptation, voice gate and hangover, muting, pacing, recorded clips), the places rule and its plans (`AudioPlaces`, `OutputPlan` swap, side and mute), earbud presence under the engine's own speaker override (`EarbudPresence`) |
| `sh Modules/LiveInterpreter/tests/swift/capture/run.sh [seconds]` | capture stress: many start/stop and route-change cycles, a slow engine queue and a slow reader; fails on a stale delivery or a waiting audio thread (§7, "Capture") |
| `sh Modules/LiveInterpreter/tests/swift/voice/run.sh <24 kHz wav> [minutes]` | the real `TranslationVoice` held for minutes (macOS, offline rendering): memory while holding and playing out, and that every held chunk plays (§4.2, "Held audio") |
| `GEMINI_API_KEY=… bun tools/live-probe/probe.ts --rotate-at-ms 14000 --rotation cut\|drain\|pause\|idle [--rotate-deadline-ms N] …` | forces a connection rotation mid-stream with each policy (§1, "Connection rotation") |
| `GEMINI_API_KEY=… bun tools/live-probe/probe.ts --idle-stream --gap-ms 15000 …` | stops streaming in long silence and resumes with a 0.5 s pre-roll (the rule tested and not shipped, §2); every run reports messages and bytes per minute of silence |
| `GEMINI_API_KEY=… bun tools/live-probe/idle-probe.ts [--idle-s 300] [--total-s 680] [--no-end] clip.wav` | a long session with minutes of no audio: whether the connection survives, how translation resumes, and any `goAway` |
| `bun tools/live-probe/speaker-clips.ts [owner=24] [roommate=20] [unknown=16]` | two-voice test clip from real ASCEND speakers (`clips/speakers.wav`, `.json` with the teaching utterances and the parts); needs `bun tools/speaker-probe/fetch-ascend.ts` first |
| `CLIP=speakers GEMINI_API_KEY=… bun tools/live-probe/harness-server.ts` with `bun run nitro-ui test --platform ios --device <udid> Speakers` | E2 on the simulator: a control run (owner unknown) and a taught run (owner and roommate learned, "this is me"); every utterance's decision, mute and voiced time, the speaker worker's cost (4i) |
| `sh Modules/LiveInterpreter/tests/swift/typecheck.sh` | typechecks every iOS engine file except `HybridLiveInterpreter.swift` against the iOS simulator SDK (needs Xcode), with the Nitro types stubbed in `tests/swift/stubs/NitroStubs.swift` (before AUDIO-ENGINE it built for macOS against hand stubs of the AVAudioSession files, and failed since 6465dbf) |
| `sh Modules/LiveInterpreter/tests/swift/meter/run.sh clip.wav [--gain-db G] [--noise-db N] [--rows] [--json out]` | the meter feed for a clip as the engine would send it (4g) |
| `sh tools/live-probe/short-clips.sh` then `GEMINI_API_KEY=… bun tools/live-probe/probe.ts --gap-ms 2500 tools/live-probe/clips/short-*.wav` | one-word utterances both ways: what each session returns (§1, "Very short utterances"); the script also builds `clips/sides.wav` |
| `GEMINI_API_KEY=… CLIP=sides bun tools/live-probe/harness-server.ts` with `bun run nitro-ui test --platform ios --device <udid> Sides` | the side and language of every transcript event through both real sessions, and the voice marks (§1 contract, 4h) |
| `bun tools/live-probe/meter-follow.ts result.json clip.wav [--rows A B]` | how a logged meter feed follows the clip: correlation, voice in speech, dots in pauses |
| `CLIP=conversation bun tools/live-probe/harness-server.ts` and `bun run nitro-ui test --platform ios --device <udid> Meter` | the meter from the real engine on the simulator, and its main-thread cost next to streaming captions (4g) |
| `GEMINI_API_KEY=… CLIP=long bun tools/live-probe/harness-server.ts` with `bun run nitro-ui test --platform ios --device <udid> LiveInterpreter` | the module inside the app on the simulator: loads, `noKey` error, then `startFromFile` through both live sessions with results posted back. The server serves the key and clip path on 127.0.0.1 only |
| the same with `CLIP=english` and `EchoGate`; set `TingSimulateEchoGain` (and `TingDisableEchoGate` for the control) | echo handling in `earsAndSpeaker` (§4) |
| the same with `CLIP=conversation` and `TalkOver`; `TingSimulateEchoGain` 0.25 / 0.5 / 1, and `TingDisableTalkOver` for the gate before R6 | replies that start while the phone speaks (§4, talk-over); not run yet (no key) |
| `sh Modules/LiveInterpreter/tests/swift/talkover/run.sh [false\|replies\|captions]` | talk-over offline with the engine's own `CaptureGate`, `TalkOverDetector`, `EchoGate` and `EchoText`: onsets on pure playback (38 recordings), replies from ASCEND over the phone's voice today and now, the caption rule on the recorded output text (§4) |
| the same with `CLIP=turns` and `SpeakerTurns` | `auto` without earbuds → `speakerTurns` |
| the same with `CLIP=platform-echo` and `OwnPlayback` | words played by the Platform player while a session runs come back as nothing (4e); control with `TingDisableEchoGate` |
| the same with `CLIP=ack-…` and `Reactions` (`GUARD_OFF=1` for the control) | reaction decisions, held/dropped/released voice and read-back drops on the real engine (4d) |
| the same with `CLIP=long` and `Interruption`, while Safari plays `http://127.0.0.1:9877/clips/zh-paragraph.wav` | `paused` / `otherAudio`, then `listening` (4f; needs a driver) |

## 9. Known limits

- `earsAndSpeaker` on a real phone (tier chosen, switch time, speaker loudness, echo with a real
  room), the left/right split, AirPods latency and screen-locked listening are untested on a device.
  The simulator cannot show them; §4 has the procedure.
- Talk-over (§4) is measured offline only, on two modelled echo paths; the iPhone 14's own
  speaker-to-microphone echo is unknown until the on-device check in §4 runs. Not caught: a reply in
  the first ~4 s of the phone's speech in a run (the path is not learned yet), and many replies under
  an echo louder than the reply (+6 dB: 57–93% of turns detected). A one-character reply equal to the
  phone's next word, or a reply repeating the phone's words before their echo arrives, loses that
  caption (its voice is still translated).
- The Android engine compiles (`bun run android --build-only`: BUILD SUCCESSFUL, last run in R3B-VOICE with
  `resolveReaction` and `deleteClip`) but has not been run; there was no emulator or device session.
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
- Connection rotation (§1): the real `goAway` and its `timeLeft` have not been seen (an 11.3-minute
  probe connection got none); the policy was measured with forced rotations. The R2 repeat filter and
  drain rule were checked on recorded rotations only (no live key in R2). A long session on the
  phone is the first real test: look for "forcing a connection rotation" (debug) or a rise in
  `PlaybackStats.rotations`, the `session` log's "repeated … pieces" line, and listen for a repeated or
  missing phrase around it. The R5 repeat filter was replayed on the recorded rotations and constructed splits
  only (§1 table); no live run.
  Where a translation goes (§1, R5) was checked on run 1's recorded timeline, 23 constructed conversations, 2,900
  random constructed ones and nine recorded conversations labelled by hand, never live (no Gemini key in R5). What
  it cannot tell by timing: a skipped line whose next line's translation comes within 4 s of its speech, and a lag
  that rises and stays between 4 s and one line spacing more (both read wrongly unless length or a question mark
  decides). On a device, the log line "translation placed on no line" shows how often the evidence did not decide,
  and "read-back … voice silenced" how often a session said a line back.
- Speaker identity (4i) is iOS only and was measured on real recorded voices through the simulator,
  not with a phone on a table: how often the owner's own Chinese still reaches their ear and how often
  a roommate's translation is wrongly muted must be counted on house recordings (speaker-id §10).
- Android's versions of the R1-ENGINE changes (capture generations, held audio with a file and a pump,
  rotation, questions, clip folder) have never run on a device or emulator. The pure parts (`LineForm`,
  `HeldAudio`, `RotationRepeat`, `RotationPlan.owesOutput`, the floor tracker's voice boundary and run
  decisions, the utterance tracker's late translation) are compiled and checked on the JVM by
  `tests/kotlin/run.sh`; the rest is not tested.
- The owner's own words passed through inside a running translation ("Oh no," in English inside the
  Chinese→English stream) are still heard; they cannot be cut without cutting the translation.

## 10. History: the speaker identity plan

Before R1 this section held the plan for speaker identity without enrollment, written when nothing of it
was built. It is built: the module is `Modules/SpeakerId` (docs/speaker-id.md: model, measurements, the
owner inferred passively, corrections), and the engine's side is §4i (segments out, decisions in, not
voicing a translation back to its speaker, reactions told apart by voice). The plan's text is in the git
history of this file.
