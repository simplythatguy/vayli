# Learn, Phrases and Search screens

The learning side of Ting: Learn (today's queue), the review session (listening and speaking cards, tone feedback, the session end), Phrases, and Search. Built against `docs/DESIGN-SYSTEM.md` at commit `4bddd84` (sections 7, 13.19–13.22, 14.3, 14.5, 14.6, 14.11) and the mockups of that commit. Integrated on 2026-12-07 with the core's new calls and `docs/MOTION.md` (see [Motion](#motion)).

Code: `src/screens/learn/`, `src/screens/phrases/`, `src/screens/search/`. Each exports its routes from `routes.ts`: `Learn`, `ReviewSession`, `Phrases`, `Search`.

## Contents

1. [Screens and states](#screens-and-states)
2. [How the session works](#how-the-session-works)
3. [What the native tone recorder must provide](#what-the-native-tone-recorder-must-provide)
4. [Asks of the learning core](#asks-of-the-learning-core)
5. [Deviations from the design system](#deviations-from-the-design-system)
6. [Components built here](#components-built-here)
7. [Tests](#tests)
8. [What to check first on a device](#what-to-check-first-on-a-device)

## Screens and states

Every state can be forced in a development build with a `fixture` route parameter. Fixtures run on an in-memory learning core holding one evening's conversation (`src/screens/learn/fixtures.ts`), so they never touch the owner's data. Release builds ignore the parameter.

| Mockup | Component | Force it with |
|---|---|---|
| `learn-01-queue` | `LearnScreen` (queue) | `navigate('Learn', { fixture: 'queue' })` |
| `learn-02-empty` | `LearnScreen` (nothing due) | `{ fixture: 'empty' }`; with nothing to practise: `{ fixture: 'emptyNothingToPractise' }` |
| `learn-03-listen-card` | `ListenCard` (front) | `navigate('ReviewSession', { fixture: 'listen' })` |
| `learn-04-listen-revealed` | `ListenCard` (revealed) + `GradeBar` | `{ fixture: 'listenRevealed' }` |
| `learn-05-speak-card` | `SpeakCard` (ready) | `{ fixture: 'speak' }` |
| `learn-06-speak-recording` | `SpeakCard` (recording, fake traces arriving) | `{ fixture: 'speakRecording' }` |
| `learn-07-speak-result` | `SpeakCard` (result) | `{ fixture: 'speakResult' }` |
| (no mockup) | `SpeakCard` result with one syllable "unclear" and one clearly different | `{ fixture: 'speakResultUnclear' }` |
| (no mockup) | `SpeakCard` result with the wrong number of syllables | `{ fixture: 'speakResultCount' }` |
| (no mockup) | `SpeakCard` listen-and-self-grade, used when no tone recorder exists | `{ fixture: 'speakSelfGrade' }` |
| `learn-08-done` | `SessionEnd` | `{ fixture: 'done' }` |
| `phrases-01-list` | `PhrasesScreen` | `navigate('Phrases', { fixture: 'list' })` |
| `phrases-02-empty` | `PhrasesScreen` (empty) | `{ fixture: 'empty' }` |
| phrase sheet (14.6) | `ItemSheet` with "Practise" | `{ fixture: 'sheet' }` |
| `search-01-recent` | `SearchScreen` | `navigate('Search', { fixture: 'recent' })` |
| `search-02-english` | `SearchScreen` | `{ fixture: 'english' }` |
| `search-03-chinese` | `SearchScreen` | `{ fixture: 'chinese' }` |
| `search-04-sound` | `SearchScreen` | `{ fixture: 'sound' }` |
| `search-05-sentence` | `SearchScreen` (translated row first) | `{ fixture: 'sentence' }` |
| `search-06-no-result` | `SearchScreen` (centred "No match") | `{ fixture: 'noResult' }` |
| `search-07-offline` | `SearchScreen` (connection notice) | `{ fixture: 'offline' }` |
| `search-08-word-sheet` | `ItemSheet` → the shared `WordSheet` over results | `{ fixture: 'wordSheet' }` |
| `search-09-phrase-saved` | `ItemSheet` (translated sentence, saved) | `{ fixture: 'phraseSaved' }` |

Search also has a "needs your Gemini key" notice (no key set, a sentence typed) that has no mockup; it uses the offline notice's layout.

### Where the data comes from

- **Learn queue:** `core.dueCards()` in the scheduler's order. The wall shows each text once; "Review N" counts cards (a word has a listen and a speak card). The line under the wall counts words and phrases and adds "from this week" only when every due card was created in the last 7 days.
- **Nothing due:** `core.nextReview()`. Its count is cards, so the line says "Next review on Tuesday, 9 cards" (never "words" for a card count).
- **Listening card:** the newest logged Chinese line containing the card's text, preferring a roommate's line (`shared/context.ts`). Its clip plays once when the card appears; "Lin, Tuesday" is that line's speaker and day.
- **Speaking card:** the same line, and the line just before it from a different speaker within two minutes: that is what the roommate asked ("Lin asked" for a question, "Lin said" otherwise). The reply's syllables, spoken tones and respellings come from `core.view(text)` (`reply.ts`).
- **Phrases:** `core.savedPhrases()`, most recently saved first: every phrase on this screen is saved (14.6). Rows show the phrase, its reading and its meaning; the literal meaning and where it was heard are in the phrase sheet. Delete is `core.deletePhrase`.
- **Listening card, revealed:** the kit's `TranscriptTurn`: plain sentence, the card's word as the spotlight, its gloss line.
- **Sheet saved state:** `core.isSaved(text)`; saving a phrase is `core.savePhrase(text, meaning?)`, passing the translation's meaning for a translated sentence (no second Gemini request).
- **Search:** `createSearch({ learning: core, … })` from `src/core/search.ts`, one instance per core (`search/searchService.ts`), recent searches in their own MMKV store (`ting-search`). `searchModel.ts` drives it. An English sentence's word-by-word rows are the core's `in-sentence` results; the translate row follows `offerTranslation`.

## How the session works

`src/screens/learn/session.ts`, pure and tested against the real scheduler:

- The session is the core's due cards in the scheduler's order. One change: a card never directly follows the other card of the same text (the scheduler lists both new cards of a text together); the second moves back one place.
- Every grade calls `core.review` at once. Leaving mid-session keeps every grade given.
- When the queue runs out, cards that came due again during the session (Again is due a minute later) are appended, so a session ends with nothing due.
- A listening card is graded with the four-cell bar. A speaking card is graded from its tone result when the owner taps Next, from the syllables Ting could judge (`gradeFromFeedback`, docs/platform.md §10.4): none clearly different is Good, at least half of the judged ones right is Hard, less is Again; an unclear syllable counts neither way; nothing judged is Hard; nothing heard is Again. Easy is never given automatically. Without a recorder the speaking card uses the grade bar.
- "Practise speaking" (nothing due) builds a session of speaking items from `core.topPhrases(8)`. Practice never calls the scheduler.
- The session end lists the words whose state was not Known when they entered the session and is Known now, each once. Its next review is `core.nextReview()`.

## What the native tone recorder must provide

**Built and wired (R2-PREP):** Platform's `TonePractice` (docs/platform.md §10), registered in `src/App.tsx` with `installToneRecorder({ pauseLive: () => live.lendMicrophone() })`; the card's result model, copy and grade are in docs/platform.md §10.4. Fixtures always use the fake recorder, never the microphone. The contract below is kept as written for the native side. `src/screens/learn/tone.ts` defines the interface; `getToneRecorder()` returns:

1. the native recorder once startup code calls `setToneRecorder(recorder)`;
2. otherwise, in development builds only, `createFakeToneRecorder()` (plausible, deterministic results: it mixes up the tone pairs learners mix up and streams one syllable every 320 ms);
3. otherwise `null`, and the speaking card is listen-and-self-grade. A release build never shows a made-up tone result.

The native side (a Nitro module, Swift on iOS, Kotlin on Android) must implement:

```ts
type Tone = 1 | 2 | 3 | 4 | 5            // 5 = neutral
interface ExpectedSyllable { text: string; pinyin: string; tone: Tone }   // "你", "nǐ", 3 (spoken tone, after tone changes)
type Contour = readonly number[]         // pitch heights over one syllable, start to end; 0 = the owner's lowest, 1 = highest
interface SyllableTrace { index: number; contour: Contour }
interface SyllableResult { detected: Tone | null; contour: Contour; confidence: number }   // null: nothing usable heard
interface AttemptResult { syllables: SyllableResult[]; score: number }                    // one result per expected syllable, 0–1 score

interface ToneRecorder {
  readonly kind: 'native'
  recordAttempt(expected: ExpectedSyllable[], onTrace?: (trace: SyllableTrace) => void): {
    finish(): Promise<AttemptResult>   // stop recording, analyse, resolve; reject if recording failed
    cancel(): void                     // stop and discard (the card left the screen)
  }
}
```

Requirements:

- **Audio:** the built-in microphone, 16 kHz mono, while live translation is paused or not running. The recorder must not start while the live engine holds the microphone; reject `finish()` instead.
- **Segmentation:** split the recording into exactly `expected.length` syllables. Forced alignment against the expected pinyin is best; energy and voicing onsets are acceptable for 1–6 syllables.
- **Pitch:** track F0 (YIN or pYIN), convert to semitones relative to the owner's median voiced pitch for the attempt, and normalise each syllable to 0–1 over the owner's range. Unvoiced frames are skipped. Return about 8–16 points per syllable.
- **Classification:** per syllable, the tone the contour shows: 1 high level, 2 rising, 3 low dipping (a low flat syllable counts as 3 in connected speech), 4 falling, 5 short and weak. `null` when a syllable had no voiced frames.
- **Live trace:** call `onTrace` for each syllable as soon as its contour is known while recording, at most once per syllable per update, on the JS thread, never more than about 20 times a second. The card redraws only that syllable.
- **Latency:** `finish()` resolves within 300 ms of the tap for a 4-syllable reply.
- **Score:** 0–1, the recogniser's own pronunciation confidence; the UI does not show it yet.

Register it once at startup: `setToneRecorder(nativeRecorder)`.

## Asks of the learning core

All landed and adopted; the fallbacks that stood in for them are deleted (`shared/phraseSaved.ts`, `search/searchLearning.ts`, the sentence lookup in `searchModel.ts`, the next-review fallback in `session.ts`).

## Device findings (simulator pass, 2026-12-07)

- **Increment inside an expression.** In the app bundle (React Compiler on), `s.days[s.next++]` in a component callback read the element after the increment, so History skipped its newest day. Fixed by writing the read and the increment as two statements; the same pattern was removed from `ResultList` and `ToneContour`. Other areas may have it.
- **Keyboard inset.** NitroUI's `useKeyboardInset` is the overlap with the safe area: add it to the bottom inset. `Math.max(keyboard, insets.bottom)` left "No match" 17 pt low.
- **Grade bar.** The kit `Pill` keeps 24 side padding, so "Good" truncated in a quarter of the bar; the Good cell is drawn here in the pill's colours.
- **Speaking card glyphs** are `zh.live` (now 24); `learn-05`/`06`/`07` were drawn at the old 32 and have not been re-rendered.
- **Summary line on the speaking card** stays below the sound pair (reserved, two lines since R2-PREP), so nothing moves when it appears; the mockup puts it between the English and the pair, which moves the pair.
- **The reply moved down 16 pt when the result came** (R2-PREP): the result's 64 bottom bar replaced the 96 microphone, so the centred reply re-centred. The difference is now reserved above the bar; the reply stays put across ready, recording and result (`built/learn/learn-05/07*`, `built/motion/after-speak-autostop-*`).

## Deviations from the design system

| Spec | What the screens do | Why |
|---|---|---|
| 14.5 speaking card, "you: née" under a wrong syllable | "you" followed by a small pitch line of the tone the owner made | Respellings carry no accents (owner, 2026-12-07); the tone is drawn. A respelling alone would say nothing about the tone |
| 14.5 speaking card, ready: pitch lines on the respelling | Each syllable's large pitch line (16 × 8) sits in the 22 pt slot where the 40 × 22 contour appears when recording starts | One slot, so the reply never moves between ready, recording and result (principle 3) |
| 13.21 return key "search" | System default return key; the query is remembered when a result is opened or a recent search is run | NitroUI 0.4.0 `TextInput` has no return-key type or submit event |
| 13.21 query text `en.body` `ink`, placeholder `inkQuiet` | System colours in dark appearance | `TextInput` has no colour props (docs/ui-kit.md) |
| 14.5 Learn: "Review 18" equals the wall | "Review N" is the number of cards; the wall shows each text once | A new word has a listen and a speak card; both are due |
| 14.5 Nothing due: "Next review on Tuesday, 9 words" | "…, 9 cards" | `nextReview()` counts cards; a word has two |
| 14.5 next card: `defaultSpatial` horizontal move | The answered card recedes, the next comes forward out of blur | MOTION.md replaces the side slide |
| 14.5 session end: 100 ms stagger, 12 pt rise | `wordInOrder` (70 ms apart, blur, no rise); the numbers count up | MOTION.md "Session end" |
| 14.11 "Search with no match" for a sentence offline | A single word that matches nothing says "No match for “…”"; a sentence says why it cannot be translated | Offline or keyless, a sentence still has an answer later; "No match" would be wrong |
| Learn queue limited to 20 new cards a day | The core's `dueCards()` default (`newLimit 20`) | The core's rule |

## Components built here

The kit lacked these; they live in `src/screens/learn/shared/` and are used by all three areas.

| Component | Spec |
|---|---|
| `ResultRow` | 13.20 result row: the Chinese in its word mark (with the dotted underline for saved), reading aid with pitch lines lifted 3, meaning, literal, one fact |
| `ReadingAidText` | Reading aid of a whole word or phrase by mode, with pitch lines (13.22) |
| `CenteredHeader` | 13.17 header on a centred screen: title on the screen's centre line, chevron at the edge, optional trailing icon |
| `Statement` | Section 7 "one statement sits in the centre" |
| `BottomBar` | Section 7 bottom bar |
| `GradeBar` | 14.5 four equal cells, Good as the pill, every cell a full-size target |
| `MicButton` | 14.5 96 microphone circle morphing to radius 28 with `listenMorph` |
| `ToneContour` | 14.5 40 × 22 contour: the target a 6 pt `track` band, the voice a 2 pt `ink` stroke over it |
| `ItemSheet` | 14.3 sheet: opens the shared `WordSheet` for a Save sheet on the owner's data; draws the same layout itself for "Practise" (Phrases), a translated sentence, and fixtures |
| `useRowMenu` | 13.9 long-press menu anchored above a row (Delete, Remove) |
| `DottedUnderline` | Section 5 Practising mark outside the transcript |

## Motion

Owner rules (2026-12-07): no scale or zoom; two pieces of text never in the same place at once (one element refocusing in place, or strictly out then in); the one arrival is a blur resolving in place, no movement.

| What | How | Checked on the simulator |
|---|---|---|
| Learn queue, Phrases, Settings pages, centred statements | `Reveal` `screenContent` / `message` (blur in place) | screenshots |
| Listening card: Show | The front and the Show pill `stepOut('leave')`; then the answer blocks resolve (`answer`, 35 ms apart). The two faces are keyed apart so no faded view is reused (a reused view once hid the grade bar) | `built/motion/after-review-show-strip.png`; the bug: `before-review-show-grade-bar-missing.mp4` |
| Next card | On the grade the card `stepOut('recede')`s at once; when it is gone the next card mounts with `advance`. The grade reaches the scheduler on the tap | `after-review-next-card-strip.png`: ~4 frames out, ~5 blank, then in; no overlap |
| Tone result | Each new voice trace is a left-to-right wipe (`trace`, 90 ms apart in a result); "you" and the summary resolve after the traces | not recorded (no recorder on the simulator; fixture only) |
| Session end | Title `message`; its number and the line's count count up in place (`useCountUp`; the label spans the reserved width of the final value); words `wordInOrder` | `after-session-end-strip.png`: "12 → 13 → 14 more reviewed" in place |
| Search rows | `search/ResultList.tsx` + `presence.ts`: a row that stops matching goes at once; new rows resolve in place only when every kept row keeps its place, otherwise the list changes without animating. The "needs a connection / key" notice stays between keystrokes | `after-search-typing-strip.png`, `after-search-sentence-strip.png` |
| A row saved | `ResultRow` cross-fades its Chinese (`mark`): same text, the dots appear | not recorded |
| Sound buttons | The kit `SoundPair` through `screens/live/SoundPair.tsx` (playback line at the clip's speed) | not recorded |
| Soft scroll edges | The kit's `SoftEdges` on Learn's queue, Phrases, Search (`shared/scrollEdges.ts` measures the ScrollView for the bottom edge) | not yet seen on the simulator (landed after the pass) |

Tokens `recede`, `advance` and `message` carried a 0.97 / 1.03 / 1.02 scale when the pass ran; they are the kit's (the other integration worker is removing scale). The screens use the step names, so they follow the tokens.

## Tests

```sh
bun test src/screens/learn src/screens/phrases src/screens/search
```

- `session.test.ts`: session order against the real FSRS scheduler (siblings spread, nothing lost), each grade reaching the scheduler at once, Again cards coming back, the end-of-session summary naming exactly the words that crossed into Known (and not one already Known), the next-review fallback and the core's own `nextReview` winning, practice never grading.
- `tone.test.ts`: reply columns and spoken tones, the summary line ("3 of 4 tones. 你 dips, then rises."), the grade from a result, contours, release builds getting no recorder, the fake's stability and streaming.
- `views.test.ts`: the Learn home view, the end copy, day and time wording, where a card came from, contour geometry.
- `searchModel.test.ts`: debounce (400 ms, only the last query asked, cancelled on dispose), result mapping (marks, readings, "Heard from Speaker 2, today"), the translated row first with its words after it, a late answer for an old query dropped, saved state after refresh, recent searches, no match, offline.
- `phrasesModel.test.ts`: rows, who said it, saved first, deleted hidden, empty.
- `screens-mount.test.tsx`: mounts all 22 fixture states above under React's reconciler with NitroUI's native modules stubbed, and checks each shows its mockup's words. It proves the states render without throwing; it does not prove layout or pixels.

The mount tests share one set of native stubs, `learn/__tests__/nativeHarness.ts` (History's render test uses it too), and no longer stub `app/services`: the real services load on stubbed native packages. Each file calls `useDevGlobals()` so `__DEV__` is true for its tests whatever other files set. One leak is left outside these areas: `src/ui/__tests__/transcript-hot-path.test.tsx` registers its own smaller `nitro-ui-renderer` stub, and when it loads first the screens' named imports (`Keyboard`, `List`) fail. Switching it to the shared harness fixes the whole suite (checked with a copy of it: 344 pass).

## What to check first on a device

1. **Speaking card columns:** the 52 pt columns, the 22 pt contour slot and the pitch line over each syllable; punctuation columns lining up on the glyph baseline (they are padded by the slot and aid heights).
2. **The listening card's large sound pair:** 72 boxes with 56 hits; "Lin, Tuesday" placed 14 under the glyphs by a negative margin.
3. **Card slide-in:** `setTranslation` to the card's width in a layout effect, then `defaultSpatial` back. Check it does not flash the new card in place for one frame.
4. **Search field:** focus on mount, the clear button, the system text colour on black, the keyboard dismissing on scroll (`onScroll` offset over 8 pt).
5. **Result rows:** the reading aid's 3 pt lift onto the Chinese baseline; long phrases wrapping the aid under the Chinese.
6. **Menus from a long press:** `getFrameInWindow` of the row against the screen container to anchor the menu above the row.
7. **Session end stagger:** opacity and 12 pt rise per word, 100 ms apart; under Reduce Motion one fade.
8. **Wall on Learn:** `zh.wall` words wrapping with a 24 column gap and the ink steps.
