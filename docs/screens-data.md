# History and Settings screens

Source: `src/screens/history/` and `src/screens/settings/`. Spec: `docs/DESIGN-SYSTEM.md` sections 7, 13, 14.7 and 14.8, built against revision `4bddd84`. Both areas use only kit components and tokens. Every time shown uses `formatClock` (12-hour clock).

## Routes

| Route | Screen | Mockup |
| --- | --- | --- |
| `History` | `history/HistoryScreen.tsx` (days list, search mode, empty state) | `history-01-days`, `history-03-search`, `history-04-empty` |
| `Conversation` | `history/ConversationScreen.tsx`, params `{ conversationId, focusUtteranceId? }` | `history-02-conversation` |
| `Settings` | `settings/SettingsScreen.tsx` | `settings-01-main` |
| `SettingsKey` | `settings/KeyScreen.tsx` | `settings-02-key` |
| `SettingsOutput` | `settings/OutputScreen.tsx` | none (task: output mode with three choices) |
| `SettingsSpeakers` | `settings/SpeakersScreen.tsx` | `settings-03-speakers` |
| `SettingsWords` | `settings/WordsScreen.tsx` | `settings-04-hsk` |
| `SettingsReadingAid` | `settings/ReadingAidScreen.tsx` | `settings-07-reading-aid` |
| `SettingsData` | `settings/DataScreen.tsx` | `settings-05-data`, `settings-08-delete-confirm` |
| `SettingsLatency` | `settings/LatencyScreen.tsx` | `settings-06-latency` |
| `SettingsAbout` | `settings/AboutScreen.tsx` | none (licence attribution) |

`history/routes.ts` and `settings/routes.ts` export the lists `{ name, component }`. Every screen draws its own header row, so the shell registers them with `headerShown: false`.

## Where the data comes from

- `history/deps.ts` gathers what both areas use: `core`, `settings`, `engine`, `speech` from `src/app/services.ts`, the History store, and `ClipFiles`. Screens call `useDeps()`.
- **Conversations** are derived. The core logs utterances, not conversations, so a conversation is a run of utterances on one local day with no gap longer than 10 minutes (`CONVERSATION_GAP_MS`, `history/model.ts`). Its id is `<day>/<first utterance id>`, so the id stays the same while the conversation grows.
- **History store** (`history/store.ts`, MMKV id `ting-history`) keeps the owner's conversation titles and forgotten voices. It reads days on demand and caches past days. Call `historyStore().refresh()` after the live screen logs a line. History also refreshes itself 1.5 s after the engine reports a final line.
- **Deleting erases.** `remove(id)` calls `core.log.remove(ids)` and "Delete all conversations" calls `core.log.clear()`: the lines, their indexes and everything that came only from them leave the core's storage (docs/learning-core.md). Both return the lines' clip paths, which the screen hands to `ClipFiles.remove`. Nothing is hidden instead of deleted any more.
- **Settings** are read and written through the `settings` store in `src/app/settings.ts`, one field per subscription. Every change takes effect at once and persists. There are no Save buttons.

## Performance

- The History list is a native `List`. It loads days one at a time as the owner scrolls (24 rows ahead) and never reads the whole log to open.
- A conversation's transcript is a `List` of utterances. Opening it splits every line once (`core.viewConversation`). A row reads its words' meanings (`core.wordInLine`) and its spotlight's gloss (`core.turnGloss`) the first time the List binds it, and keeps its turn by utterance id. Each row carries its own version and the List rebinds only rows whose version moved. When a word changes state, the rows that show that word are rebuilt, with no call to the core: on a 300-row conversation, a word in no line rebuilds no row, and a word in 30 lines rebuilds those 30 (`history/__tests__/calmMarks.test.ts`). A new line rebuilds the marks of every row. The reading aid, the quick view or a speaker's name redraws every row from the marks it has. A rename changes only the title.
- Search uses the core's word index (`log.byWord`) for Chinese. Latin letters are also read as pinyin without tones: `core.heardWordsBySound(query)` names the heard words, and their lines come first with the word underlined. English is a scan of the log, newest day first, run within a 6 ms budget per frame.
- Settings › Data and the Speakers count read the whole log once, after the first frame. This is quick for months of history; see the risks below for years.

## Dev states (for screenshots)

Push any of these routes with `{ devState: '<name>' }` in a `__DEV__` build. `history/fixtures.ts` swaps every dependency for a real learning core on memory storage, loaded with the mockup conversations, plus a real settings store and History store, and a stub engine with fixed latency and route.

| State | Screens |
| --- | --- |
| `populated` | all |
| `empty` | History |
| `search`, `searchNoResults` | History |
| `noKey`, `keyChecking`, `keyRejected`, `keyOffline`, `keyNoClipboard` | SettingsKey |
| `deleteConfirm`, `clipsDeleted` | SettingsData |
| `latencyEmpty` | SettingsLatency |
| `routeMono`, `routeSpeakerRefused`, `routeSpeakerSwitching`, `routeAutoGuess`, `noHeadphones` | SettingsOutput |

The Conversation fixture for the 9:40 PM conversation is `{ devState: 'populated', conversationId: '<today YYYY-MM-DD>/fx12' }`, or tap the row from `History` with `populated`.

## Components built here (the kit has none for them)

- `ConfirmSheet` (`history/ConfirmSheet.tsx`): the settings-08 confirm sheet, built on the kit `Sheet`, `TextButton` and destructive `Pill`. Both areas use it.
- `ConversationRow`, `DayHeader`, `SearchHitRow`, `EmphasisText` (`history/rows.tsx`). `EmphasisText` draws a sentence as runs cut at word edges and match edges. A matched run is `ink` with a 2 pt underline. Every run reserves the 2 pt, so baselines stay level.
- `CenteredHeader`, `CentredStatement` (`history/rows.tsx`): the section 7 centred title and the single centred statement.
- The search field in the header: magnifier, `TextInput`, a 2 pt hairline and Cancel.
- `Page`, `Group`, `Note` (`settings/common.tsx`).

## Hooks for other units

- **Word sheet**: `src/screens/live/WordSheet.tsx` did not exist when this area was built. History calls it through `history/wordSheet.tsx`. When the real sheet lands, call `registerWordSheet(WordSheet)` once at startup. The props are `{ visible, word, line, onClose }`. Until then a minimal stand-in shows the word, its reading, its meaning and Save.
- **Clipboard**: NitroUI 0.4.0 has no clipboard API. The platform module calls `setClipboardReader(() => Promise<string | null>)` (`settings/clipboard.ts`). Until it does, "Paste key" focuses the field, the owner pastes with the system menu, and the key is checked as soon as it lands in the field.
- **Clip files**: JavaScript cannot size or delete files. The platform module calls `setClipFiles({ sizeOf, remove })` (`history/deps.ts`). Until it does, clip sizes read as a count ("3 clips"), and deleting clips clears the log's references (`log.update(id, { audioPath: '' })`) but leaves the files on disk.

## Core gaps

All three closed and adopted: real deletion (`log.remove`, `log.clear`), HSK un-seeding (`unseedFromHsk`, which knows which Known words came from the seed), and search by sound (`heardWordsBySound`).

## Deviations from the design system

| Spec | Built | Why |
| --- | --- | --- |
| 14.8 main group 2 "Your ear; Both ears in English" | "Your ear; Output" in that group, shown by the same two-AirPods rule | Output (Automatic + manual modes) covers what the switch did |
| 14.8 main: no About row | About stays last in group 4 | The CC-CEDICT licence needs its attribution reachable |
| 14.8 main group 2: "Both ears in English" switch (earlier) | An "Output" row opens `SettingsOutput`: Automatic (the default), then AirPods and phone speaker, One AirPod each, Both ears hear both, Phone speaker taking turns. Automatic shows what the engine picked and its reason (`modeReason`, including that the bud count is a guess). AirPods and phone speaker shows the engine's own `speakerTierDetail` when it is refused or switches one output at a time | The owner asked for the automatic mode and the speaker modes; the engine's names are the settings values |
| 14.8 Gemini key: first 8 and last 3 shown, with an eye toggle | The masked value only, with no eye toggle | The task says "show only that a key is set" |
| 14.8 Gemini key: "Paste key" reads the clipboard | Reads it when a reader is registered; otherwise focuses the field | No clipboard API (see above) |
| 14.8 Latency: "behind the speaker, last 10 minutes"; three stage rows | "behind the speaker, last 42 lines", then the slowest 5 % (p95), the three stages (p50), and "Gaps in the audio" (per minute) | The engine's summary covers the last 50 utterances, not a time window. The task asks for p95 and playback gaps |
| 14.8 Data and privacy | Adds a "Save audio clips" switch row. Without a native file API the clip value is a count | Task. |
| 14.8 Speakers: long press offers "Merge with…" and "Forget" | Built in the app's data: merging gives every voice of one person the other's name, and voices that share a name are one row (Live, History and Learn show the one name); Forget removes the name and hides the row until that voice is heard again (History store `forgotten`). Lines stay | The engine has no call to merge or forget a voiceprint (passive speaker identity is not built natively yet). When it has one, call it from the same two menu actions |
| 14.7 Conversation | Calm transcript as on Live; the sentence sheet from the English replaces the earlier line long press | Matches the updated 14.7 |
| — | About page added (`SettingsAbout`) | The CC-CEDICT licence requires the attribution |
| — | Reading aid: a live sample line (谢谢你做的饺子, every word shown as New) above the four options | The task asks for a sample that changes with the choice |

## Motion

- History's list and every Settings page come into focus as the screen lands (`Reveal` `screenContent`); centred statements resolve with `message`.
- No zoom (owner, 2026-12-07): the shared-element zoom from a History row into its conversation was removed. The conversation opens with the native stack push, which slides the whole screen; NitroUI 0.4.0's stack has no other transition (see the report).
- Logged lines set `endedAt`, so History's words never replay their arrival.
- Soft scroll edges (the kit's `SoftEdges`): Settings pages (top and bottom), History's list, its search and a conversation (top only: NitroUI's `List` reports no content height, so the bottom edge cannot know when rows lie below).

## A conversation (calm transcript)

`ConversationScreen` draws each line with the kit's `TranscriptTurn`, the same as Live. `calmMarks.ts` reads the marks from the learning core: the spotlight decided when the line was logged, with the gloss Live showed (`core.turnGloss`); practising words dotted on their first appearance (`core.viewConversation`); and each word's meaning in its sentence for the hold peek (`core.wordInLine`), the same meaning the word sheet shows. History adds its own name rule: a roommate's name on their first turn and on every change once two roommates have spoken, never "You". Word states are today's (the log keeps text, not the marks it was shown with). The reading stage is `core.understanding().stage`, read when the conversation opens. Tap a word for the word sheet (`screens/live/WordSheet`); tap the English for the sentence in the sheet's phrase layout with its clip and Save phrase. This replaces the line long press, which would race the kit's hold-to-peek: holding a word is its peek, so there is no hold on a line, and the tap on the English is the one way to a line's clip and Save phrase.

What the sentence sheet's sound pair plays (`clip-playback.test.tsx`):
- A line spoken in Chinese, a roommate's or the owner's, plays its own recording (the utterance's `audioPath`, passed to the sheet as `source.clip` and played as `SpeechTarget.audioPath`). A word's sheet plays the word, never the whole line's recording.
- Slow plays the same recording at 0.65× (`SLOW_RATE`) through the native time-pitch unit, so the voice keeps its pitch (`Modules/Platform/ios/PlaybackGraph.swift`). The recording is the point of the sheet (who said it and how), so slow does not switch to the device voice.
- A line whose clips were deleted (Settings › Data, Delete clips) has no `audioPath` and plays what any sentence plays (`src/core/speech.ts`): a natural-voice clip when one is cached or Gemini returns one within 0.7 s, otherwise the device voice (always the device voice with no key or offline).
- A recording whose file is gone from the phone (the path is logged but the file cannot be opened) falls back to the device voice, normal or slow (`src/platform/appSpeech.ts`).
- The owner's English line shows its Chinese translation, which the owner's English recording does not say, so it plays the Chinese in the device voice, not the recording.

## Settings: what shows when

- **Your ear and Output** show once two AirPods have been in use (`settings/budsSeen.ts`, learned from the engine's route events from startup, kept in MMKV `ting-seen`), or while the owner has picked an output by hand. With one AirPod or none, Automatic has nothing to decide (`settings-01`).
- **Output** lists Automatic and the four manual modes, each with a one-line detail; the engine's own sentence (`modeReason`, or `speakerTierDetail` when the speaker mode is refused or switching) is shown in full under the list, so it is never cut off.
- **Reading aid** has three options; a stored `none` reads as Sound it out.

## Verification

- `bun test src/screens/history src/screens/settings`: 58 tests in 8 files.
  - Grouping by day and row formatting.
  - The History store: rename, delete, delete all, persistence, stats and clip clearing.
  - The word-search view model: index path, multi-word queries, English scan, deleted lines, limit, emphasis runs.
  - The settings store round trip for every field.
  - Output-mode availability from route info.
  - Latency figures, key status and the key request, masking.
  - Speakers, HSK seeding up and down, and the NOTICE.md attribution.
  - `screens-render.test.tsx` mounts every screen in every dev state under React's own reconciler, with NitroUI's native parts stubbed (the kit's hot-path test harness), and checks the text each mockup shows.
- `bun run typecheck`: no errors in these two areas.
- Not run: the native app, the simulator, any layout, colour or frame-time check. The coordinator owns the simulator.

## Most likely wrong on a device

1. **History row time column.** "9:40 PM" must wrap to two lines inside 44 pt, as in history-01, and its first line must sit level with the 22 pt title.
2. **Search emphasis runs.** One `Text` per run in a wrapping row. Check that runs touch with no gaps, that the underline sits 2 pt under the matched glyphs, and that a long sentence wraps between words.
3. **The ⋯ menu in Conversation** is placed below the header by computing `bottom` from the screen height (`getFrame`). The kit `Menu` anchors above a bottom trigger. Check it opens under the ⋯ button.
4. **In-place rename** (conversation title, speaker names) uses a `TextInput` at UIKit's default 17 pt, not the 28 pt title. Editing ends when the keyboard hides, because `TextInput` has no submit event in 0.4.0.
5. **`List` paging in History.** `onScroll` drives loading from a height estimate. Check that a long history keeps loading as you fling.
6. **Reading aid trailing values.** `RespelledSyllables` sits inside a `ListRow` trailing slot. Check the pitch line clears the row's top and the "Both" row fits on one line.
7. **The confirm sheet** must sit above the snackbar and the page. Check the coral Delete and Cancel as equal halves.
8. **Whole-log scans** (Data and privacy, the Speakers count, the Settings main values) run on the main thread after the first frame. They are fine for months of history. Years of history may need the core to keep counts.
