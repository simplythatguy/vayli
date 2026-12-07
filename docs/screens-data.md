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
- **History store** (`history/store.ts`, MMKV id `ting-history`) keeps the owner's conversation titles and deletions. It reads days on demand and caches past days. Call `historyStore().refresh()` after the live screen logs a line. History also refreshes itself 1.5 s after the engine reports a final line.
- **Settings** are read and written through the `settings` store in `src/app/settings.ts`, one field per subscription. Every change takes effect at once and persists. There are no Save buttons.

## Performance

- The History list is a native `List`. It loads days one at a time as the owner scrolls (24 rows ahead) and never reads the whole log to open.
- A conversation's transcript is a `List` of utterances. Each row builds its word runs (`core.view`) when the List binds it, and caches them by utterance id. When a word changes state, only the turns that show that word are rebuilt. A rename changes only the title.
- Search uses the core's word index (`log.byWord`) for Chinese. English is a scan of the log, newest day first, run within a 6 ms budget per frame.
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
| `routeMono`, `routeSpeakerRefused`, `noHeadphones` | SettingsOutput |

The Conversation fixture for the 9:40 PM conversation is `{ devState: 'populated', conversationId: '<today YYYY-MM-DD>/fx12' }`, or tap the row from `History` with `populated`.

## Components built here (the kit has none for them)

- `ConfirmSheet` (`history/ConfirmSheet.tsx`): the settings-08 confirm sheet, built on the kit `Sheet`, `TextButton` and destructive `Pill`. Both areas use it.
- `ConversationRow`, `DayHeader`, `SearchHitRow`, `EmphasisText` (`history/rows.tsx`). `EmphasisText` draws a sentence as runs cut at word edges and match edges. A matched run is `ink` with a 2 pt underline. Every run reserves the 2 pt, so baselines stay level.
- `CenteredHeader`, `CentredStatement` (`history/rows.tsx`): the section 7 centred title and the single centred statement.
- The search field in the header: magnifier, `TextInput`, a 2 pt hairline and Cancel.
- `Page`, `Group`, `Note`, `FixedValue` (`settings/common.tsx`).

## Hooks for other units

- **Word sheet**: `src/screens/live/WordSheet.tsx` did not exist when this area was built. History calls it through `history/wordSheet.tsx`. When the real sheet lands, call `registerWordSheet(WordSheet)` once at startup. The props are `{ visible, word, line, onClose }`. Until then a minimal stand-in shows the word, its reading, its meaning and Save.
- **Clipboard**: NitroUI 0.4.0 has no clipboard API. The platform module calls `setClipboardReader(() => Promise<string | null>)` (`settings/clipboard.ts`). Until it does, "Paste key" focuses the field, the owner pastes with the system menu, and the key is checked as soon as it lands in the field.
- **Clip files**: JavaScript cannot size or delete files. The platform module calls `setClipFiles({ sizeOf, remove })` (`history/deps.ts`). Until it does, clip sizes read as a count ("3 clips"), and deleting clips clears the log's references (`log.update(id, { audioPath: '' })`) but leaves the files on disk.

## Core gaps (requests to the learning-core owner)

1. **No delete in `ConversationLog`.** A deleted conversation is hidden: its utterance ids, or a "deleted everything before" mark for "Delete all conversations", are recorded in the History store and filtered from every History query. The text is still in the core's MMKV store, and other screens that read the log directly (word sheet sources, Learn) still see it. Needed: `log.remove(ids)` and `log.clear(before)`, which also drop the word and day indexes.
2. **No record of which Known words came from the HSK seed.** Lowering the level un-marks words that are Known and have never been heard. A word the owner long-pressed in a transcript has been heard, so it keeps its mark.
3. **Pinyin search** (14.7: "matches Chinese, pinyin without tones, and English") needs a toneless-pinyin index. Search covers Chinese (indexed) and English (scanned) only.

## Deviations from the design system

| Spec | Built | Why |
| --- | --- | --- |
| 14.8 main group 2: "Both ears in English" switch | An "Output" row opens `SettingsOutput` with three modes: One AirPod each, Both ears hear both, AirPods and phone speaker. Each shows what it plays, or the engine's reason when the route can't do it now | The task names three output modes (the owner asked for the speaker mode). The settings store has `outputMode`, and the switch would cover only one mode |
| 14.8 Gemini key: first 8 and last 3 shown, with an eye toggle | The masked value only, with no eye toggle | The task says "show only that a key is set" |
| 14.8 Gemini key: "Paste key" reads the clipboard | Reads it when a reader is registered; otherwise focuses the field | No clipboard API (see above) |
| 14.8 Latency: "behind the speaker, last 10 minutes"; three stage rows | "behind the speaker, last 42 lines", then the slowest 5 % (p95), the three stages (p50), and "Gaps in the audio" (per minute) | The engine's summary covers the last 50 utterances, not a time window. The task asks for p95 and playback gaps |
| 14.8 Data and privacy | Adds a "Save audio clips" switch row. Without a native file API the clip value is a count | Task. |
| 14.8 Speakers: long press offers "Merge with…" and "Forget" | Not built | Needs an engine or core API to merge or forget a learned voice; none exists |
| 14.7 Conversation: a long press on a line plays its clip and offers "Save phrase" | Not built. A long press on a word marks it Known, as on Live | The kit's word long-press covers the line. A second long-press target per line would conflict |
| 14.7 Search: pinyin without tones | Not built | Core gap 3 |
| — | About page added (`SettingsAbout`) | The CC-CEDICT licence requires the attribution |
| — | Reading aid: a live sample line (谢谢你做的饺子, every word shown as New) above the four options | The task asks for a sample that changes with the choice |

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
