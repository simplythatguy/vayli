# App shell

How Ting starts, where the shared app services live, and how live captions reach the screen. Source: `src/App.tsx`, `src/app/`, `src/screens/live/`, `src/screens/first-run/`.

## Services (`src/app/services.ts`)

Every screen imports these from one module:

| Export | What it is |
| --- | --- |
| `core` | The learning core (`createLearningCore`) on MMKV store `ting-learning`. Gemini calls read the key from settings on every call. |
| `engine` | One `SwitchingLiveEngine`: the native engine when an API key is set, the demo conversation otherwise. A new key swaps the engine underneath; subscribers stay subscribed and a running engine restarts with the same settings. |
| `settings` | `get()`, `set(patch)`, `subscribe(fn)`, `useSettings()`, `useSetting(key)`. Also exported as the hooks `useSettings` and `useSetting`. |
| `speech` | `play(target, { slow })`, `stop()`, `getPlaying()`, `subscribe(fn)`. A stub that only tracks playing state until the native player lands. |
| `live` | The live session behind the Live screen (feed, engine state, ear activity, level, reply suggestion). |
| `liveConfig()`, `speakerName(id)`, `requestMicrophonePermission()` | Engine config from settings; display name of a speaker id; microphone permission through the native engine even while the demo runs. |

### Settings

| Field | Type | Default |
| --- | --- | --- |
| `apiKey` | `string` (`''` = none, demo runs) | `''` |
| `ownerEar` | `'left' \| 'right'` | `'left'` |
| `outputMode` | the engine's names: `'auto' \| 'earsAndSpeaker' \| 'splitEars' \| 'bothEars' \| 'speakerTurns'` (`OUTPUT_MODES`); a stored `'split'` reads as `'splitEars'` | `'auto'` |
| `readingAid` | `'soundItOut' \| 'pinyin' \| 'both' \| 'none'` (the kit's type) | `'soundItOut'` |
| `speakerNames` | `Record<speakerId, name>` | `{}` |
| `hskSeedLevel` | `0`–`6` (0 seeds nothing) | `0` |
| `saveClips` | `boolean` | `true` |
| `firstRunDone` | `boolean` | `false` |

Everything except the key is one JSON value in MMKV store `ting-settings`; a damaged field falls back to its own default. A new output mode applies in place through `engine.setOutputMode` (no restart, no dropped speech); a new ear or clip choice restarts a running engine. `auto` lets the engine pick by the AirPods in the ears (none → turn by turn from the phone, earbuds → English in the AirPod and Chinese from the phone speaker; iOS cannot say whether one or two buds are in, so that is a guess Live offers to correct).

### The API key and `secureStore`

The key never sits in the settings JSON. It goes through the `SecureStore` interface (`src/app/secureStore.ts`: `get`, `set`, `remove`). **The interim implementation is a separate, unencrypted MMKV store (`ting-secure`).** A Keychain-backed native implementation (encrypted shared preferences on Android) replaces `createMmkvSecureStore` in `services.ts` without any other change. Until then the key is protected only by the app sandbox.

## Navigation (`src/App.tsx`, `src/app/navigation.ts`)

- One native stack (`nitro-ui-navigation`), `headerShown: false`; screens draw the kit's header row.
- Each area exports its routes as the default export of `src/screens/<area>/routes.ts`: `{ name, component, options? }[]`. Route names: `Live`, `FirstRun`, `Learn`, `ReviewSession`, `Phrases`, `Search`, `History`, `Conversation`, `Settings`, `Settings<Page>`.
- Live is the root. First run is its own navigator until `firstRunDone`; finishing it (`firstRunFinished()` in `src/app/firstRun.ts`) swaps to the app's navigator with Live as its root. Not `navigation.reset`: on the simulator a reset of the one-route stack left FirstRun on screen while the JS state said `["Live"]`.
- The word sheet is registered for History at startup (`registerWordSheet(HistoryWordSheet)`), so the app has one word sheet.
- `openSettings(navigation, 'Key')` opens `SettingsKey` when registered, else `Settings` with `{ page: 'Key' }`. `openRoute(navigation, name)` pushes a registered route and ignores a missing one, so a stub area never crashes Live.
- Dark appearance is forced with `Appearance.setColorScheme('dark')` at module load and again when the app mounts (text fields then draw white text).
- **Portrait only needs a native setting this unit does not own:** in `ios/NitroUI/Info.plist`, `UISupportedInterfaceOrientations` = `UIInterfaceOrientationPortrait` only (and the iPad key if the app ships there); on Android, `android:screenOrientation="portrait"` on the main activity.

## Live captions: engine → core → screen

```
engine TranscriptEvent (partial/final, per utterance id)
  → LiveFeed (src/app/liveFeed.ts): one turn per utterance
      side: Chinese source → roommate; English source → owner
      Chinese text → core LiveLine.update() → WordView[] → toLineWords() → LineWord[]
      English → settled head + quiet tail (last 3 words while not final)
  → FeedChange { insert | update | remove, index, line }
  → Feed (src/screens/live/Feed.tsx): List data source insertItem / updateItem
```

- An owner turn shows the owner's English first, then the Chinese the roommate heard (the translation), as in the mockups.
- Words starting within the last `STABLE_LOOKBACK` (4) characters of a Chinese line that is not final are partial.
- A caption update touches only its own turn; every other turn keeps its `TranscriptLineData` object, and unchanged words keep their `LineWord` object. The List's per-type comparator then skips every other row.
- A word state change (long-press, Save, Mark known, heard enough times) is republished by the core only for live lines that show the word; the feed rebuilds only those turns.
- Each final utterance is logged once (`core.finalizeUtterance`, guarded per turn and by the core per id). The translation is added with `core.log.update` when it settles. **The demo conversation is never logged**, so scripted lines never count as heard.
- With clip saving on, the native engine's `saveClip(id)` path is stored on the utterance.
- The engine reports language, not speaker identity, so every roommate turn is speaker `S1` ("Speaker 1" until renamed) for now.

### Following the newest line

The List keeps the newest row aligned to its bottom edge with `anchorItem` (alignment 1). When the owner drags back (the scroll offset falls), following stops and "Latest" appears 8 above the bar until tapped.

### Live state (`src/app/liveStatus.ts`, `src/app/liveSession.ts`)

`liveView(snapshot)` maps the engine's real state, issue and route to the control, ear row and notice; it is pure and tested. The session pushes the input level straight to the listen control's bars (`subscribeLevels`, no React render), keeps per-ear activity in its own store (only the ear row re-renders), and plays a warning haptic on reconnecting, microphone blocked, an error, or a new route problem.

Reply suggestion: after a roommate's final line, `core.suggestReplies` runs at once and the first reply shows after 1.5 s of silence. It is removed when speech is detected or a new utterance starts.

## Calm transcript (from the learning core)

- `src/app/liveFeed.ts`: one `core.createLiveLine(turnId)` per turn (`{ said: 'en' }` for the owner's English turns). What was said goes in with `line.updateSaid` (with the source event's `segments`), each session's translation separately with `line.updateTranslation('en' | 'zh', …)` (a mixed turn has both; neither overwrites the other), each with the engine's `timestampMs` as `at`. Reaction events go to `learning.acks.reaction(event, line)` (an `inline` decision changes nothing on screen); voice marks (`{type: 'voice'}`, estimates ignored) become each chunk's `leadVoiceAt` on the stager's clock; the log keeps `line.translationText(...)`, the translation with read-back text dropped. Chunks come from the core by role (10.17): each chunk's Chinese line (the lead for the owner, the secondary for a roommate) gives the words; its English line gives settled and still-arriving text; a line the core marks `waiting` is held (`reserve`); `chunk.ack` becomes the acknowledgement line. A chunk is closed for the screen once both of its lines are `done`; a closed chunk's object is cached, so it never re-renders. `feed.addAck` places fixture acknowledgements the same way.
- `src/app/stage.ts` (`StagedFeed`): between the live feed and Live's List, it decides when each piece shows (settled reveal, `docs/MOTION.md` "How text arrives"): a chunk opens with its lead line, whose settled words go through the `Cadence` queue; the said line once the chunk has closed; the next chunk after that. Turns already there when it starts, and turns it has finished presenting, pass through unchanged; every other turn is presented word by word, also one that first appears already over. There is one stager per session for the life of the session (`stagerFor` in `Feed`), so remounting the feed (a system text-size change) keeps its schedule instead of passing the turn in progress through at once. A lead word is released once the core marks it final (`leadSettled`, from `ChunkLine.settled`) and, with the engine's voice marks flowing, no sooner than its voice (`leadVoiceAt`). `tools/reveal-check/simulate.ts` runs the feed, the core and the stager on a fake clock and reports the delays; `tools/reveal-check/measure.ts` checks a screen recording for shifts, changed text and partly shown words.
- Pauses: `src/app/liveSession.ts` measures silences inside a turn from the level events and calls `feed.pause(gapMs)` → `line.pause(gapMs, { at })` (at a resume when 250 ms or longer, and once at 450 ms while it lasts).
- Refinement: `core.refineLines()` runs in the background 4 s after a finished turn, at most every 20 s (a free key allows about 15 requests a minute on Flash-Lite; refinement sends 12 lines a request).
- Speaker line: the roommate's first turn of a conversation, with the time (`Lin · 9:40 PM`), and again after 5 quiet minutes; the name at every change once two roommates have spoken; never "You".
- `src/app/liveSession.ts`: `activity` (`silent`: nobody has spoken for 1.5 s; `conversation`: speech within 2 minutes and not paused). The gloss of a turn with a spotlight arrives at the first such pause.
- Placement (`src/screens/live/placement.ts`, 12.4): the room under the newest row is computed from the newest chunk (its said line wrapped exactly as the line wraps, the sound line, the gloss), so the newest chunk's top rests 272 above the bottom and its said line never moves. A chunk opening steps the column up once (`chunkAdvance`). "Latest" reads "N new" while scrolled back.
- Quick view: `settings.view` (`sound`, `marks`, `said`; defaults off / on / on), toggled from the ⋯ menu's top row; History should read the same setting.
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

**Appearance at launch.** A reported appearance is followed only if it still holds 250 ms later (`followSystemAppearance`, `APPEARANCE_SETTLE_MS`): at launch the system reported light for a moment and the window cross-faded to white and cut back to black before Live (`after3-launch-dark` before the rule).

## Leaving the foreground

NitroUI 0.4.0 gives JavaScript no app-lifecycle event. `flushLearning()` writes the core's pending changes wherever the app can tell it may be leaving or going quiet: before opening another app (`openExternal`: Settings, Bluetooth, the key page), when Live loses focus, when the engine stops or fails, and when first run ends. A native "will resign active" event should call it too (platform module).

## Tests

`bun test src/app`: the demo engine's scripted conversation through the feed (each final logged once, also when finals repeat; a word state change reaches only its line; no caption update changes another line's data identity; unchanged words keep their identity), the settings store, the live-state mapping, the key check, the switching engine and the word-sheet model.
