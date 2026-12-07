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
| `outputMode` | `'split' \| 'bothEars' \| 'earsAndSpeaker'` | `'split'` |
| `readingAid` | `'soundItOut' \| 'pinyin' \| 'both' \| 'none'` (the kit's type) | `'soundItOut'` |
| `speakerNames` | `Record<speakerId, name>` | `{}` |
| `hskSeedLevel` | `0`–`6` (0 seeds nothing) | `0` |
| `saveClips` | `boolean` | `true` |
| `firstRunDone` | `boolean` | `false` |

Everything except the key is one JSON value in MMKV store `ting-settings`; a damaged field falls back to its own default. A change to the ear, output mode or clip saving restarts a running engine. `outputMode` maps to the engine's `OutputMode` (`split` → `splitEars`).

### The API key and `secureStore`

The key never sits in the settings JSON. It goes through the `SecureStore` interface (`src/app/secureStore.ts`: `get`, `set`, `remove`). **The interim implementation is a separate, unencrypted MMKV store (`ting-secure`).** A Keychain-backed native implementation (encrypted shared preferences on Android) replaces `createMmkvSecureStore` in `services.ts` without any other change. Until then the key is protected only by the app sandbox.

## Navigation (`src/App.tsx`, `src/app/navigation.ts`)

- One native stack (`nitro-ui-navigation`), `headerShown: false`; screens draw the kit's header row.
- Each area exports its routes as the default export of `src/screens/<area>/routes.ts`: `{ name, component, options? }[]`. Route names: `Live`, `FirstRun`, `Learn`, `ReviewSession`, `Phrases`, `Search`, `History`, `Conversation`, `Settings`, `Settings<Page>`.
- Live is the root. `FirstRun` is the initial route until `firstRunDone`; finishing it resets the stack to Live.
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

## Word sheet (`src/screens/live/WordSheet.tsx`)

For any screen:

```tsx
const sheet = useWordSheet()
sheet.open({ text: '饺子' })                                  // from Search: no source section
sheet.open({ text: word.text, word, source: { line, speaker } }) // from a transcript line
return <View layout={{ flex: 1 }}>{screen}{sheet.element}</View>  // last, in a full-screen container
```

`SoundPair` (`src/screens/live/SoundPair.tsx`) is the play / play-slowly pair (13.19), exported for every screen that plays a word or phrase.

## First run (`src/screens/first-run/FirstRunScreen.tsx`)

Key → microphone → ear, then Live listening. "Paste key" checks the key with one real request (`GET v1beta/models?pageSize=1`, `x-goog-api-key` header, 8 s timeout, no tokens): `valid` saves it, `rejected` shows "Google rejected this key. Paste a new one.", `offline` saves it and moves on. NitroUI 0.4.0 has no clipboard API, so with an empty field the pill focuses the field for the system Paste menu.

## Development fixtures

Set `DEV_LAUNCH` in `src/app/devLaunch.ts` and reload:

- `{ route: 'Live', params: { fixture: '<name>' } }`, names in `src/screens/live/fixtures.ts`: `live-01-listening-empty` … `live-13-reading-aid-both`, `sheet-01-word`, `sheet-02-word-saved`.
- `{ route: 'FirstRun', params: { step: 'key' | 'checking' | 'rejected' | 'offline' | 'mic' | 'ear' } }`.

Fixtures never listen and never write to the conversation log. Ignored in release builds.

## Tests

`bun test src/app`: the demo engine's scripted conversation through the feed (each final logged once, also when finals repeat; a word state change reaches only its line; no caption update changes another line's data identity; unchanged words keep their identity), the settings store, the live-state mapping, the key check, the switching engine and the word-sheet model.
