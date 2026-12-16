# App shell

How Ting starts, where the shared app services live, and how live captions reach the screen. Source: `src/App.tsx`, `src/app/`, `src/screens/live/`, `src/screens/first-run/`.

## Services (`src/app/services.ts`)

Every screen imports these from one module:

| Export | What it is |
| --- | --- |
| `core` | The learning core (`createLearningCore`) on MMKV store `ting-learning`. Gemini calls read the key from settings on every call. |
| `engine` | One `SwitchingLiveEngine`: the native engine when an API key is set, the demo conversation otherwise. A new key swaps the engine underneath; subscribers stay subscribed and a running engine restarts with the same settings. |
| `settings` | `get()`, `set(patch)`, `subscribe(fn)`, `useSettings()`, `useSetting(key)`. Also exported as the hooks `useSettings` and `useSetting`. |
| `speech` | `play(target, { slow })`, `stop()`, `getPlaying()`, `subscribe(fn)`, on the platform module's sound player (one sound at a time; it shares the live engine's audio session while live translation runs, docs/platform.md). |
| `live` | The live session behind the Live screen (feed, engine state, ear activity, level, reply suggestion). |
| `liveConfig()`, `speakerName(id)`, `requestMicrophonePermission()` | Engine config from settings; display name of a speaker id; microphone permission through the native engine even while the demo runs. |

### Settings

| Field | Type | Default |
| --- | --- | --- |
| `apiKey` | `string` (`''` = none, demo runs) | `''` |
| `ownerEar` | `'left' \| 'right'` | `'left'` |
| `outputMode` | the engine's names: `'auto' \| 'earsAndSpeaker' \| 'splitEars' \| 'bothEars' \| 'speakerTurns'` (`OUTPUT_MODES`); a stored `'split'` reads as `'splitEars'` | `'auto'` |
| `readingAid` | `'soundItOut' \| 'pinyin' \| 'both'` (Settings › Spelling; a stored `'none'` reads as the default) | `'soundItOut'` |
| `speakerNames` | `Record<speakerId, name>` | `{}` |
| `hskSeedLevel` | `0`–`6` (0 seeds nothing) | `0` |
| `saveClips` | `boolean` | `true` |
| `firstRunDone` | `boolean` | `false` |
| `twoAirPodsSeen` | `boolean`: set once a route shows two AirPods in use (`src/app/services.ts`). Settings does not read it: it shows "Your ear" and "Output" from its own flag (`src/screens/settings/budsSeen.ts`, MMKV store `ting-seen`) or while Output is set by hand | `false` |
| `view` | quick view `{ sound, marks, said }` (Spelling, Word marks, What was said), shared by Live and History | `{ false, true, true }` |

Everything except the key is one JSON value in MMKV store `ting-settings`; a damaged field falls back to its own default. A new output mode applies in place through `engine.setOutputMode` (no restart, no dropped speech); a new ear or clip choice restarts a running engine. `auto` lets the engine pick by the AirPods in the ears (none → turn by turn from the phone, earbuds → English in the AirPod and Chinese from the phone speaker; iOS cannot say whether one or two buds are in, so that is a guess Live offers to correct).

### The API key and `secureStore`

The key never sits in the settings JSON. It goes through the `SecureStore` interface (`src/app/secureStore.ts`: `get`, `set`, `remove`), implemented by the platform module's Keychain store (Keystore-encrypted preferences on Android): `createPlatformSecureStore` in `services.ts`. It migrates a key from the old unencrypted MMKV store (`ting-secure`) and falls back to that store only where the Keychain does not answer (an unsigned simulator build). See docs/platform.md.

## Navigation (`src/App.tsx`, `src/app/navigation.ts`)

- One native stack (`nitro-ui-navigation`), `headerShown: false`; screens draw the kit's header row.
- Each area exports its routes as the default export of `src/screens/<area>/routes.ts`: `{ name, component, options? }[]`. Route names: `Live`, `FirstRun`, `Learn`, `ReviewSession`, `Phrases`, `Search`, `History`, `Conversation`, `Settings`, `Settings<Page>`.
- Live is the root. First run is its own navigator until `firstRunDone`; finishing it (`firstRunFinished()` in `src/app/firstRun.ts`) swaps to the app's navigator with Live as its root. Not `navigation.reset`: on the simulator a reset of the one-route stack left FirstRun on screen while the JS state said `["Live"]`.
- The word sheet is registered for History at startup (`registerWordSheet(HistoryWordSheet)`), so the app has one word sheet.
- `openSettings(navigation, 'Key')` opens `SettingsKey` when registered, else `Settings` with `{ page: 'Key' }`. `openRoute(navigation, name)` pushes a registered route and ignores a missing one, so a stub area never crashes Live.
- The app follows the phone's appearance (`followSystemAppearance` in `src/theme/scheme.ts`); `Appearance.setColorScheme('auto')` at module load clears any scheme an earlier build forced in the same process.
- **Moving between screens: the `nitro-ui-navigation` patch.** UIKit's push slides sideways and NitroUI has no option for anything else, so `patches/nitro-ui-navigation@0.4.0.patch` (registered in `package.json` `patchedDependencies`, applied by every `bun install`, so a fresh checkout builds with it) changes the iOS stack:
  - `ResolveTransition.swift` (new): the screen on top goes out of focus in place (`leave`), then the next resolves in place (`screenContent`); push, back button and swipe alike. Its numbers mirror the motion tokens and `src/ui/__tests__/motion-timing.test.ts` checks them.
  - `NavigationControllerDelegate.swift`: returns that transition for every push and pop; turns off UIKit's edge and iOS 26 full-width back swipes (they slide) and adds a left-edge swipe that drives the transition with the finger (let go early and the screen comes back).
  - Development switches, read from the launch environment: `TING_PLATFORM_PUSH=1` gives UIKit's own push back (before/after recordings); `TING_SWIPE_SELFTEST=1` plays a short swipe let go and then a full swipe after the first push, without a finger, for a simulator nobody can touch.
  - To change it: `bun patch nitro-ui-navigation`, edit `node_modules/nitro-ui-navigation/Sources/…`, `bun patch --commit 'node_modules/nitro-ui-navigation'`, then remove the copied folder `node_modules/nitro-ui-navigation` and `bun install` again so it is a link to the patched store copy (the copy `bun patch` leaves behind does not resolve its own dependencies, and typecheck fails on it).
  - **Android** (`patches/nitro-ui-renderer@0.4.0.patch`, `NitroFragment.kt`, `ResolveStep`): the fragment stack used the system cross-fade, so both screens showed at once. Every animated screen change now runs the same two steps: the screen going away goes out of focus in place (`leave`, blur 10 dp, 220 ms), and the next one waits unseen, then resolves in place (`screenContent`, blur 8 dp, 420 ms). Blur needs Android 12; earlier versions keep the opacity steps. The wait is part of the entering animator, not a start delay: AndroidX Fragment 1.8 sets an entering view's alpha back to 1 after the animator is created, which showed the next screen at once on top of the leaving one. Checked on the API 36 emulator with a screen recording of Live → Settings (`docs/design/built/android/motion-push-resolve-dark-strip.png`); the same motion-timing test checks these numbers.
  - **Android Back** closes an open sheet or menu before it reaches the screen (`src/ui/overlayBack.ts`; `Sheet` and `Menu` register while open, and `src/App.tsx` gives the focused screen `onAndroidBackPress` only while one is). Before, Back with the ⋯ menu open left the app. Checked on the emulator: menu, Live's sentence sheet and Search's word sheet each close on Back and the screen stays.
  - `DEV_TOUR` in `src/app/devLaunch.ts` (`src/app/tour.ts`) walks Live → Learn, Search, Phrases, History → a conversation, Settings → Output and back, one change every 3 s, for a screen recording.
- **Portrait only needs a native setting this unit does not own:** in `ios/NitroUI/Info.plist`, `UISupportedInterfaceOrientations` = `UIInterfaceOrientationPortrait` only (and the iPad key if the app ships there); on Android, `android:screenOrientation="portrait"` on the main activity.

## Live captions: engine → core → screen

```
engine TranscriptEvent (partial/final, per utterance id)
  → LiveFeed (src/app/liveFeed.ts): one turn per utterance
      side: by voice when speaker recognition is sure (see Speaker recognition), else by language
            (Chinese said → roommate, English said → owner)
      what was said and each translation → core LiveLine (updateSaid / updateTranslation) → chunks by role
  → FeedChange { insert | update | remove, index, line }
  → StagedFeed (src/app/stage.ts): when each chunk and word shows
  → Feed (src/screens/live/Feed.tsx): List data source insertItem / updateItem
```

- In every chunk the translation leads and what was said is the secondary line, in both directions (owner, 2026-12-07): a roommate's Chinese shows its English first; the owner's English shows the Chinese said for them first. The core decides the roles (`docs/learning-core.md`, 10.17).
- Words starting within the last `STABLE_LOOKBACK` (4) characters of what a roommate said are partial while it is not final. ZH's Chinese for the owner's English is partial from its first word that ends past `LineSnapshot.stableEnd`, the place up to which no text still to come can re-split it (round 6, calm-transcript 10.4).
- A caption update touches only its own turn; every other turn keeps its `TranscriptLineData` object, and unchanged words keep their `LineWord` object. The List's per-type comparator then skips every other row.
- A word state change (long-press, Save, Mark known, heard enough times) is republished by the core only for live lines that show the word; the feed rebuilds only those turns.
- Each final utterance is logged once (`core.finalizeUtterance`, guarded per turn and by the core per id). The translation is added with `core.log.update` when it settles. **The demo conversation is never logged**, so scripted lines never count as heard.
- With clip saving on, the native engine's `saveClip(id)` path is stored on the utterance. A logged line removed because it was decided a reaction has its clip deleted by the engine (`deleteClip(id)`).
- Without speaker recognition (Android, Bun, a build without the module) the engine's language is all there is, so every roommate turn is speaker `S1` ("Speaker 1" until renamed).

### Following the newest line

The List keeps the newest row aligned to its bottom edge with `anchorItem` (alignment 1). When the owner drags back (the scroll offset falls), following stops and "Latest" appears 8 above the bar until tapped.

### Live state (`src/app/liveStatus.ts`, `src/app/liveSession.ts`)

`liveView(snapshot)` maps the engine's real state, issue and route to the control, ear row and notice; it is pure and tested. The session is the only path from the engine to the feed: it forwards `transcript`, `reaction` and `voice` events to `LiveFeed.handle` (until round 1 of review it dropped `reaction` and `voice`, so reactions stayed inside the speaker's text and the lead line never kept time with the voice; `src/app/__tests__/liveSession.test.ts` drives a fake engine through `createLiveSession` to cover it, and the switch is exhaustive so a new event kind fails typecheck). The session pushes the engine's meter feed straight to the listen control's bars (`subscribeMeter`, no React render), keeps per-ear activity in its own store (only the ear row re-renders), and plays a warning haptic on reconnecting, microphone blocked, an error, or a new route problem.

**AirPods worn, remembered per pair** (`src/app/buds.ts`, MMKV store `ting-buds`). iOS cannot tell one bud from two, so `auto` guesses and the ear row offers "both are in". The session remembers the answer per pair (the earbud part of `route.outputName`): the correction is "two"; a guess kept through two finished turns without a correction is "one". The next time that pair connects with a guess, the session plays the remembered mode (`engine.setOutputMode`) and counts no guess. A pair remembered as one AirPod is offered "both are in" once more on each new connection, quietly, until the first turn has finished (`LiveSnapshot.budsOffer`; the owner may have found the other bud): a tap plays one AirPod each and remembers "two"; otherwise the row goes and the memory stays "one". The first time AirPods are on the route, Motion access (`requestHeadMotionAccess`, head tracking: which ear a bud is in) is asked for once, ever, at the next moment nobody is speaking. Tested through `createLiveSession` in `src/app/__tests__/liveSession.test.ts`.

Reply suggestion: after a roommate's final line, `core.suggestReplies` runs at once and the first reply shows after 1.5 s of silence. It is removed when speech is detected or a new utterance starts.

## Speaker recognition (`src/app/voices.ts`)

The app's side of `docs/speaker-id.md` §8. `services.voices` wraps the native `SpeakerId` (`new SpeakerId()`, `prepare()` off the critical path); on Android and under Bun it is inactive and everything below falls back to the language rule.

- **Decisions** come from the engine (`engine.subscribeSpeakers`, docs/live-engine.md §4i; `SwitchingLiveEngine` carries the subscription across key swaps). The session converts each `SpeakerEvent` (`decisionOf`) and hands it to `voices.addDecision` → `TurnSpeakers`. The module's change events (rename, merge, forget, owner) reload the voiceprints.
- **A turn's side** is decided when it opens (`TurnSpeakers.openTurn`): by voice when the decision is confirmed and sure and the owner is surely known, else by language. Until the turn's first chunk is on screen (`StagedFeed` reports it: `onPresented` → `LiveFeed.markPresented`; a turn already there when the stager starts counts as shown) a sure decision that arrives later corrects the side (`TurnSpeakers.reside`, `LiveLine.setSide`), so the lead follows. Once shown, the side and the lead never change: the text stays where it is and only the name line takes the correction (a roommate's voice on a turn drawn on the owner's side shows the roommate's name). Side and spoken language are now independent in `LiveFeed` (`turn.spoken`): a roommate's English leads in English with ZH's Chinese under it, the owner's Chinese leads in Chinese with EN's English under it (`createLiveLine(id, { said, side })`); neither gets a spotlight; both are logged with the speaker and the language actually said.
- **The name line.** With voices active every Live turn keeps its name line's room at its top (`TranscriptLineData.speakerSlot`) and the turn gap below each turn is that much shorter, so the gap still reads 56 and a name that arrives or changes later resolves into the room (`Swap`: out, then in) while nothing moves. The name shows on a change of voice, on a roommate speaking English (it is not obvious who spoke), and with the time on a conversation's first turn (the time at once, the name when known). Never on the owner's turns or a provisional voice.
- **"This is me"**: while the owner is not surely known, one turn offers it, quietly (`inkQuiet`, after the name, or alone), and only a turn that is on screen (`markPresented`; the offer moves a moment later, not inside the stager's own update): the most recent turn that shows a voice's number ("Speaker 3"; never beside a name someone gave, "Lin", `TurnSpeaker.named`), or the first turn in which a voice the module is unsure of (provisional, or below the sure match) spoke Chinese, which may be the owner practising (`LiveFeed.offerTurn`). It calls `setOwner` for that voice (`LiveSession.claimTurn`; for an unsure voice the id the module heard, `TurnSpeaker.unsureId`, which is never shown). Tapping the name renames the voice itself (`LiveSession.renameVoice`).
- **Settings › Speakers** lists the confirmed voiceprints (owner first as "You"): tap to rename, long press for Merge with…, This is me (while no owner), Not me (on an owner Ting inferred), Forget. **Data and privacy**: "Voices" and "Forget voices" (`forgetAll`); "Delete all conversations" forgets the voices too; the boundary adds "Voices Ting learns are kept on this iPhone as numbers and never sent."
- History and the word sheet name lines from `settings.speakerNames`; each confirmed voice's display name is mirrored there from the voiceprints (`mirrorVoiceNames` in `services.ts`).
- **Fixtures**: Live `voices-para` and `voices-back-stream` (the streamed paragraph and back-and-forth with decisions that arrive, change and are revised mid-stream, `streamDecisions`), `voices-unknown`, `voices-provisional`, `voices-confirmed`, `voices-owner` (Lin's Chinese, the owner's English, Lin's English, the owner's Chinese, Speaker 2); Settings `devState` `voicesUnknown` … `voicesOwner`. `fixtureVoiceBook` is an in-memory book with the module's behaviour.
- **A weak owner match is unsure.** Since bab54d7 the engine sets `isOwner` on every segment matched to the owner's voice, however weak; the app reads how sure from `confidence`: a turn's side and its log line need a confirmed match of 0.7 (`MATCH_SURE`) and a surely known owner, muting needs 0.8 (`MUTE_SURE`, `voicePolicy`). Tested in `voices.test.ts` and `speakers.test.ts`.
- **Short lines of their own** (round 3): a reaction said as its own utterance, in a pause of its own or in the holder's language told apart by a sure change of voice (bab54d7, speaker-id §7.7). A new utterance that is short (S2: at most 4 words or 4 Han characters), whose form neither asks nor tells (S6), from someone other than the newest turn's speaker (another language; with speaker recognition also the same language unless both voices are known and equal), arriving within 2.5 s of that turn's last text (S3, the engine's bound on the arrival clock) and not after a question (S5) is **held off the feed** (`LiveFeed.hold`), but only while it is short in speech (round 4): the session passes the engine's voice activity to the feed (`feed.hear`: the meter's `isVoice`, or the level events' `isSpeechDetected` on an engine without a meter), and a line whose voice has gone on longer than 1.2 s (`ack.maxSpeechMs`) is placed at once, with its first piece or at the first reading past that (`src/app/speechTrack.ts`). With no voice activity for the line it is held as in round 3. It is decided by the engine's reaction event passed through the core's rules (`learning.acks.reaction(event, holderLine, { own: true })`: S6, S7 and the meaning check, so an event the core would keep as a turn is a turn) and, when a key is set, by the meaning check's answer, which is asked at the engine's first report of the line (`pending`). With no check to judge it, a line that is no reaction by its form is a turn at that first report (S7); a check answering `content` makes it a turn at once; and when the voice activity shows a new utterance beginning within 1 s of the line's end (the holder going on, S4) the feed passes the line to the core as a `reaction` before the engine's own transcript-based S4 arrives. A turn is placed as the newest turn; a reaction becomes the acknowledgement in the holder's line (`line.addAck`, after the chunk it followed, or after the newest chunk of the holder's next turn when that is already on screen, so it never pushes shown text) and is recorded on that line in the log (`Utterance.acks`). After 1.2 s undecided (`REACTION_HOLD_MS`) it is placed as a turn. Each line is placed once: a turn on screen stays a turn whatever comes later. A reaction keeps that disposition for every later event of its utterance (a late translation, a revision; kept for the last 64 reactions, older ones ignored by id), is never logged and counts no word as heard; one placed or logged before it was decided (not held, not yet on screen) leaves the feed and the log (`core.log.remove`, which takes back its heard counts). It becomes a turn again only by growing (more words, or words that ask or tell) or by the check answering `content`: then its acknowledgement goes if it was not shown yet (if shown, it stays as it is) and the turn opens as the newest. Its translated voice follows the same decision: the feed tells the engine once per run (`onReactionDecided` → `engine.resolveReaction(reactionId, 'reaction' | 'turn')`), and once more, `turn`, when a run it called a reaction grows into a turn (round 4; a turn is never told `reaction`) when the line becomes an acknowledgement or a turn (placed, kept in what was said, or its hold ran out), and for a run inside the holder's own text when the core's decision no longer waits for a meaning check; the engine holds a candidate's voice until then, at most 1.2 s (live-engine §4d). A logged line taken out of the log because it was decided a reaction also loses its saved clip (`onUnlogged` → `engine.deleteClip(id)`, on the engine's queue after its `saveClip`). Tested through `createLiveSession` in `liveSession.test.ts` (the log, the cap, the core's S7 rule, the meaning check's two answers, growth, what the engine is told about each run's voice, the deleted clip), and measured with lines arriving in pieces in `holdMeasure.test.ts` (recorded runs, replies, the blind sets; `calm-transcript.md` 11.11, "Measured", text and voice). When the meaning check cannot answer, the Latency page says why in one row (Reaction check: No key, Quota used up, Offline, Rate limited, Key refused; `AckDetector.meaningState`).
- **The log** always ends with the speaker the voice decision is sure of (`LiveFeed.loggedSpeaker`): the voice's id, or the owner's for the owner's voice, whatever side the turn is drawn on; a decision or "This is me" after the line was logged updates it (`core.log.update(id, { speaker })`). Without a sure decision: the owner for the owner's side, else `S1`.
- **Not done:** the learning core has no production event yet for the owner's own Chinese ("You said it", calm transcript 11.6).
- Tests: `src/app/__tests__/voices.test.ts` (through `createLiveSession` with a fake engine's speaker events), including the late decision on a turn already shown and on one not shown yet, and where "This is me" sits.

## Calm transcript (from the learning core)

- `src/app/liveFeed.ts`: one `core.createLiveLine(turnId)` per turn (`{ said: 'en' }` for the owner's English turns). What was said goes in with `line.updateSaid` (with the source event's `segments`), each session's translation separately with `line.updateTranslation('en' | 'zh', …)` (a mixed turn has both; neither overwrites the other), each with the engine's `timestampMs` as `at`. Reaction events for a run of the other language inside the turn's own text go to `learning.acks.reaction(event, line)` (an `inline` decision changes nothing on screen); a run that is its utterance's whole speech is a short line of its own (above); voice marks (`{type: 'voice'}`, estimates ignored) become each chunk's `leadVoiceAt` on the stager's clock; the log keeps `line.translationText(...)`, the translation with read-back text dropped. Chunks come from the core by role (10.17): each chunk's Chinese line (the lead for the owner, the secondary for a roommate) gives the words; its English line gives settled and still-arriving text; a line the core marks `waiting` is held (`reserve`); `chunk.ack` becomes the acknowledgement line. A chunk is closed for the screen once both of its lines are `done`; a closed chunk's object is cached, so it never re-renders. `feed.addAck` places fixture acknowledgements the same way.
- `src/app/stage.ts` (`StagedFeed`): between the live feed and Live's List, it decides when each piece shows (settled reveal, `docs/MOTION.md` "How text arrives"): a chunk opens with its lead line, whose settled words go through the `Cadence` queue; the said line once the chunk has closed; the next chunk after that. Turns already there when it starts, and turns it has finished presenting, pass through unchanged; every other turn is presented word by word, also one that first appears already over. There is one stager per session for the life of the session (`stagerFor` in `Feed`), so remounting the feed (a system text-size change) keeps its schedule instead of passing the turn in progress through at once. A lead word is released once the core marks it final (`leadSettled`, from `ChunkLine.settled`) and, with the engine's voice marks flowing, no sooner than its voice (`leadVoiceAt`). `tools/reveal-check/simulate.ts` runs the feed, the core and the stager on a fake clock and reports the delays; `tools/reveal-check/measure.ts` checks a screen recording for shifts, changed text and partly shown words.
- Pauses: `src/app/liveSession.ts` measures silences inside a turn from the level events and calls `feed.pause(gapMs)` → `line.pause(gapMs, { at })` (at a resume when 250 ms or longer, and once at 450 ms while it lasts).
- Refinement: `core.refineLines()` runs in the background 4 s after a finished turn, at most every 20 s (a free key allows about 15 requests a minute on Flash-Lite; refinement sends 12 lines a request).
- Speaker line: the roommate's first turn of a conversation, with the time (`Lin · 9:40 PM`), and again after 5 quiet minutes; the name at every change of voice (with speaker recognition) or once two roommates have spoken (without); never "You".
- `src/app/liveSession.ts`: `activity` (`silent`: nobody has spoken for 1.5 s; `conversation`: speech within 2 minutes and not paused). The gloss of a turn with a spotlight arrives at the first such pause.
- Placement (`src/screens/live/placement.ts`, 12.4): the room under the newest row is computed from the newest chunk (its said line wrapped exactly as the line wraps, the sound line, the gloss), so the newest chunk's top rests 272 above the bottom and its said line never moves. A chunk opening steps the column up once (`chunkAdvance`). "Latest" reads "N new" while scrolled back.
- Quick view: `settings.view` (`sound`, `marks`, `said`; defaults off / on / on), toggled from the ⋯ menu's top row on Live and in a History conversation, which read the same setting. The toggles read Spelling, Marks and Said (the first matches Settings › Spelling).
- Deprecated: `src/app/calm.ts` (`createCalmStandIn`) and `services.calm` remain only for History; History should move to `core.viewConversation` and then delete them.

## Word sheet (`src/screens/live/WordSheet.tsx`)

For any screen:

```tsx
const sheet = useWordSheet()
sheet.open({ text: '饺子' })                                  // from Search: no source section
sheet.open({ text: word.text, word, source: { line, speaker } }) // from a transcript line
return <View layout={{ flex: 1 }}>{screen}{sheet.element}</View>  // last, in a full-screen container
```

Saved state is the core's (`isSaved`); the body scrolls when taller than the sheet, with the actions row pinned. Opened from a word on Live, the tapped turn is kept in view above the sheet; tapping a turn's English opens the whole sentence (Save phrase). `SoundPair` (`src/screens/live/SoundPair.tsx`) connects the kit's sound pair to the speech service (`useSpeechPair`), for every screen that plays a word or phrase.

## First run (`src/screens/first-run/FirstRunScreen.tsx`)

Key → microphone → (ear, only when the output mode is `splitEars`), then Live listening. The key field is centred (`TextField textAlign="center"`; its hairline turns red on a rejected key). There is one key checker in the app: `src/app/geminiKey.ts` (`checkGeminiKey`, `classifyKeyStatus`, `KEY_CHECK_COPY`); Settings should import it instead of its own. "Paste key" checks the key with one real request (`GET v1beta/models?pageSize=1`, `x-goog-api-key` header, 8 s timeout, no tokens): `valid` saves it, `rejected` shows "Google rejected this key. Paste a new one.", `offline` saves it and moves on. NitroUI 0.4.0 has no clipboard API, so with an empty field the pill focuses the field for the system Paste menu.

## Development fixtures

Set `DEV_LAUNCH` in `src/app/devLaunch.ts` and reload:

- `{ route: 'Live', params: { fixture: '<name>' } }`, names in `src/screens/live/fixtures.ts`: `live-01` … `live-20` as in the mockups (`live-14-pause`, `live-15-hold-word`, `live-16-table`, `live-17-intermediate`, `live-18-back-and-forth`, `live-19-short`, `live-20-returned`), plus `sheet-01-word`, `sheet-02-word-saved` and those below. Fixtures run on their own memory learning core with the mockups' word states and preset spotlights, never the owner's data.
- `{ route: 'FirstRun', params: { step: 'key' | 'checking' | 'rejected' | 'offline' | 'mic' | 'ear' } }`.

Fixtures never listen and never write to the conversation log. Ignored in release builds.

`DEV_SURFACE` (same file, `'material'`): compare surfaces (`docs/design/built/glass/README.md`). New fixtures: `live-29-ack-roommate`, `live-32-view-toggles`, `live-33-sound-on`, `live-34-marks-off`, `live-35-said-off`, and the timed paragraph `live-para`, `live-para-14-ack`, `live-para-menu` (Lin's 16 chunks streamed on the design's timing model). The older route states are now `route-turn-by-turn`, `route-airpod-and-speaker`, `route-buds-guess`.

**Release recordings** (`src/app/devLaunch.ts`, all `undefined` when committed): `RECORD_FIXTURE` opens Live on a fixture with the frame meter; `RECORD_LAUNCH` opens a route like `DEV_LAUNCH`; `RECORD_REPLAY` (`'http://127.0.0.1:9877'`) plays a recorded clip through the real engine with a real key, both handed over by `GEMINI_API_KEY=… CLIP=<clip> bun tools/live-probe/harness-server.ts` on loopback (the key stays in memory; `SwitchingLiveEngine.useReplay` calls `startFromFile`). Recordings: `docs/design/built/motion/after3-*`, `after4-*`. While `RECORD_FIXTURE` is set the app's own clock shows in the top corner until the meter's numbers replace it: the screen recorder can drop a stretch of frames and keep its timeline continuous, which looks like text arriving at once, and a jump in the clock between two frames shows that it was the recorder.

**Appearance at launch.** A reported appearance is followed only if it still holds 250 ms later (`followSystemAppearance`, `APPEARANCE_SETTLE_MS`). It was added for the white flash at dark launch, which it did not fix: that flash was NitroUI's white root view (below). Whether the system reports a passing appearance at launch was not measured again.

**The first frame (R2-PREP).** Light appearance launched through a dip to black (3–4 frames, Release on the simulator): the launch screen was white, but the scheme started as `dark` and was only read in `App`'s first layout effect, after the first commit. Reading it earlier was not reliable: NitroUI's `Appearance.getColorScheme()` reads the scene's first window, and NitroUI's own window (`SplashScreenWindow`) reads as light until it is visible, which is after the first render. Rendering the tree only after the window is visible instead made the new native views flash white in dark appearance. What is built:

- `ios/NitroUI/SceneDelegate.swift`: before NitroUI makes its window, the scene delegate makes a hidden window whose appearance mirrors the scene's (the scene's traits are right from the start). It is the scene's first window, so it is what `getColorScheme()` reads. NitroUI's app window also takes the scene's appearance, and its background is the launch screen's `Page` colour resolved for the scene (it had none). Both follow every appearance change (`registerForTraitChanges` on iOS 17+, the scene delegate's trait callback on iOS 16). Nothing else in NitroUI or our modules uses the first window (`DevTools` and `MotionKit` skip hidden windows; the keyboard reads the key window).
- `src/App.tsx`: the scheme is read once before the first render, so the first commit is drawn in the phone's scheme; the layout-effect read stays.

**The white flash at dark launch (R2-SHELL).** NitroUI's `registerApp` painted the root view controller's view a fixed opaque white (`controller.view.setBackgroundColor(0xffffffff)`, `nitro-ui-renderer/src/registerApp.ts`), under the navigation stack, in both appearances. Until the first screen covered it, the launch showed that white. Found with a per-frame trace of every full-screen window and view during a dark launch: the view under the stack (`UITransitionView › UIDropShadowView › UIView`) had a background of luminance 254 with dark traits; every other layer (the window, the screen views, React's containers) was black. `patches/nitro-ui-renderer@0.4.0.patch` removes the fill, so the root shows the window's background: on iOS the launch screen's `Page` colour, set by the scene delegate; on Android the theme's `windowBackground` (`@color/page`, per appearance). The same `registerApp` runs on Android, so the patch removes the same white root there.

Measured with `ios/tools/launch-luminance` (`record.sh` records a cold launch with `xcrun simctl io recordVideo` and `simctl launch` (not a tap on the icon); it writes the mean luminance per frame at 60 fps, 0–255, for the whole frame and for a band that is plain page background on the first screen (x 5–95 %, y 62–88 %); `analyze.py` scores every frame from the launch screen onwards). Release build on simulator "Ting iPhone 14" (iOS 27.2), first-run screen:

| | Before (two runs) | After |
|---|---|---|
| Dark | band peaks 42.0 and 228.0 (whole frame 42.4 and 227.8) against a settled 0.6 | 10 of 10: band never above 0.6 (its settled value); whole frame never above the settled screen's 16.8 |
| Light | not re-measured | 10 of 10 with the launch screen in the recording: band never below 251.4 (white after H.264); whole frame never below the settled screen's 234.9. An 11th run cut from the home screen straight to the app in the recording (no launch screen captured); none of its frames is darker either |

**Re-run on round 3's Release build (R3-VISUAL, 2026-12-08)**, simulator "Ting Motion" (iOS 27.2), three cold launches per appearance with `record.sh`, the app opening on Live (demo conversation, "Add your key"), scored by `analyze.py`. The per-frame output (`<appearance>-<n>.lum`: frame, whole-frame mean, background-band mean) and one recording per appearance are in `docs/design/built/motion/launch-r3/`.

| | Launch screen first seen | Band settled / worst | Whole frame from the launch screen on | Frames off the background |
|---|---|---|---|---|
| Dark 1, 2, 3 | frame 91, 88, 88 | 5.3 / max 5.3 | 0.5–11.0, 0.6–11.5, 0.5–11.5 (rising to the settled Live screen) | 0, 0, 0 |
| Light 1, 2, 3 | frame 91, 91, 91 | 246.7 / min 246.7 | 240.6–251.3, 240.6–251.2, 240.6–251.2 (falling to the settled Live screen) | 0, 0, 0 |

3 of 3 clean in each appearance: no frame of the band is brighter (dark) or darker (light) than the settled page. Not covered: a launch into first run on this build (the simulator had finished first run), and a physical phone.

Debug builds also show black between the launch screen and the app: that is NitroUI's development loader (`ReloadAnimation.swift` paints black), not the app.

## Leaving the foreground

NitroUI 0.4.0 gives JavaScript no app-lifecycle event. `flushLearning()` writes the core's pending changes wherever the app can tell it may be leaving or going quiet: before opening another app (`openExternal`: Settings, Bluetooth, the key page), when Live loses focus, when the engine stops or fails, and when first run ends. A native "will resign active" event should call it too (platform module).

## Tests

`bun run test` runs the whole suite in one process (`bun test`). `mock.module` is global to that process, so the screen tests' shared native stubs (`src/screens/learn/__tests__/nativeHarness.ts`) use the native modules' own host names (`MotionView`, `MotionReveal`, …, as `Modules/MotionKit/src/bun.ts` exports them): with other names, the kit's hot-path test failed 7 tests whenever a screen test ran before it. `bun test src/app`: the demo engine's scripted conversation through the feed (each final logged once, also when finals repeat; a word state change reaches only its line; no caption update changes another line's data identity; unchanged words keep their identity), the settings store, the live-state mapping, the key check, the switching engine, speaker recognition through `createLiveSession`, the AirPods memory, the settled reveal and the word-sheet model.
