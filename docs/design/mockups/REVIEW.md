# Mockup review

Every PNG here is rendered from `build.mjs`, which reads `src/theme/tokens.ts`. To rebuild, run this from `Ting/`:

```
node docs/design/mockups/build.mjs <dir containing node_modules/playwright>
```

It renders with Playwright WebKit at 390 × 844, 2× scale.

Every PNG was opened and looked at after each render. The fixes that came from those looks are listed at the end.

## 1. Directions for the three key screens

### Rubric

Each criterion scores 1 (fails) to 5. Ties go to fewer surfaces.

| # | Criterion | Source |
|---|---|---|
| R1 | One major thing: at a squint the eye lands on it first, then on the primary | MUI 1, 7 |
| R2 | Nothing the owner is reading moves or resizes while someone talks | Owner, GD L5 |
| R3 | Every capability one touch step away, reachable by thumb | MUI 2, F R3 |
| R4 | Word states readable, in greyscale too | Coordinator, BB rule 7 |
| R5 | Surfaces: no box per item, no box in a box | MUI 6 |
| R6 | The real engine state (listening, ears, connection) is legible | GD P1 |
| R7 | NitroUI can draw it with View, Text, Image, gestures and animations | NUI |
| R8 | Matches the owner's references: large text on black, big bottom pill, dotted underlines | Owner |

### Live

| Direction | R1 | R2 | R3 | R4 | R5 | R6 | R7 | R8 | Total |
|---|---|---|---|---|---|---|---|---|---|
| **A. Ruby stream** (`live-03-speaking`): full-width transcript, ear status on top, `[Learn] [listen] [⋯]` bare icons | 5 | 5 | 5 | 5 | 5 | 5 | 4 | 5 | **39, chosen** |
| B. Speaker gutter + floating dock (`rejected/live-B-floating-dock`) | 4 | 5 | 5 | 5 | 3 | 3 | 4 | 3 | 32 |
| C. Focus line (`rejected/live-C-focus-line`) | 5 | 2 | 3 | 4 | 5 | 3 | 4 | 4 | 30 |

Why A:
- It gives the transcript the full 350 pt line (10 characters at 32 pt).
- It has no container at all, and the listen control is the only fill.
- The two rare actions sit at the bar's edges.

Why B lost:
- The 58 pt name gutter cuts the line to 8 characters, so Chinese wraps more.
- The dock is a grey box with a white box inside it.
- The meter shrinks to 48 pt.

Why C lost:
- The current turn is set at 40 pt and shrinks when the next speaker starts, so text the owner is reading changes size (R2).
- Learn is hidden behind a top-left ⋯, the hardest corner to reach.
- There is no ear status.

### Word sheet

| Direction | R1 | R2 | R3 | R4 | R5 | R6 | R7 | R8 | Total |
|---|---|---|---|---|---|---|---|---|---|
| **A. Bottom sheet over dimmed Live** (`sheet-01-word`) | 5 | 5 | 5 | 5 | 4 | 5 | 4 | 5 | **38, chosen** |
| B. Full page (`rejected/sheet-B-full-page`) | 5 | 3 | 4 | 4 | 5 | 2 | 5 | 3 | 31 |
| C. Popover at the word (`rejected/sheet-C-popover`) | 3 | 4 | 3 | 4 | 4 | 4 | 3 | 3 | 28 |

Why A:
- The transcript stays visible and keeps streaming behind the scrim.
- There is room for the respelling, meaning, literal meaning and source sentence, with Save in thumb reach.
- The sheet is the only extra surface.

Why B lost:
- Leaving Live hides live text while the roommate is still talking.
- It adds a second back step.

Why C lost:
- It covers the lines around the word.
- It has no room for the literal meaning or the sentence.
- Its 40 pt pill is under the target size.
- It needs edge-avoiding placement logic.

### Learn card

| Direction | R1 | R2 | R3 | R4 | R5 | R6 | R7 | R8 | Total |
|---|---|---|---|---|---|---|---|---|---|
| **A. Plain on black, equal-width grade row** (`learn-03`, `learn-04`) | 5 | 5 | 5 | 5 | 5 | 4 | 5 | 5 | **39, chosen** |
| B. Flashcard surface (`rejected/card-B-flashcard`) | 4 | 5 | 4 | 4 | 2 | 4 | 5 | 3 | 31 |
| C. Swipe stack (`rejected/card-C-swipe-stack`) | 2 | 4 | 2 | 4 | 2 | 4 | 3 | 2 | 23 |

Why A:
- The content is the card. One primary per state ("Show", then the white "Good" cell).
- The four grades are equal cells, so no mixed-width chrome.

Why B lost:
- The grey card box adds a surface that carries no information.
- It needs "Tap to show", which is explanatory text.
- Tapping the card and tapping a grade are two paths to the same thing.

Why C lost:
- The peeking second card is a second major thing.
- The rotation is decoration.
- Hard and Easy are unreachable, because swipe gives only two grades.
- The arrows in the labels are a template tell.

## 2. minimal-ui "Verify a screen" on every chosen mockup

**Method:** the seven steps of `minimal-ui/SKILL.md` were run on each rendered PNG at phone width (the only width, because the app is phone-only and portrait-only). Every listed state is its own PNG. "Pass" means no finding is left. Findings that were fixed are in section 3.

Column key:
- **Words**: step 3. Does any text sit above a title, or explain the UI?
- **Colours**: step 4. Each non-neutral colour and what it helps the owner find.
- **Containers**: step 5.

### Live (`live-01` … `live-13`)

- **Major thing:** the conversation transcript. **Primary:** the listen control.
- **Elements:**

  | Element | Role |
  |---|---|
  | Transcript | major |
  | Listen control | primary |
  | Ear status | minor status |
  | Learn icon with count | one step away to Learn |
  | ⋯ | one step away to Phrases, History, Settings |
  | Speaker names | minor content |

  Nothing to remove or move.
- **Words:** nothing sits above a title (there is no title). Text on screen:
  - content
  - speaker names
  - "Listening" (state, `live-01`)
  - "Connecting" / "Reconnecting" / "Paused" (state)
  - "Demo conversation" (where you are)
  - "Mono Audio is on, so the ears can't be split." plus "Fix" (error and fix)
  - "Ting can't hear the room" and "Microphone access is off for Ting." (blocked reason)
  - (the "You could say" label was removed at the owner's request, 2026-12-06; the lightbulb icon alone marks the suggestion)
  - "Latest" (action)

  None explains how to use the UI.
- **Colours:**
  - marigold: New and Heard words and their respelling, so the owner finds what to learn; the review count is white
  - coral: only the route error triangle, so the owner finds the problem
- **Containers:**
  - listen control (the one fill)
  - badge
  - the menu while open (`live-11`)
  - the pressed circle under ⋯ while the menu is open

  No box per line, word or speaker.
- **Squint:** transcript first, the white control second. The icons barely register.
- **Capability:** all reachable by touch:
  - pause and resume
  - Learn
  - Phrases, History, Settings
  - tap a word to open the sheet; long press to mark Known (also in the sheet)
  - rename a speaker by tapping the name
  - fix the route, allow the microphone, add a key
  - play a suggestion
  - return to live
  - change ears by tapping the ear status
- **Result:** Pass for `live-01` to `live-13`. One accepted note: the menu in `live-11` overlaps transcript text without a scrim. M3 menus have no scrim, and a light dismiss closes it.

### Word sheet (`sheet-01`, `sheet-02`)

- **Major thing:** one word. **Primary:** Save (`sheet-01`), Saved toggle (`sheet-02`).
- **Elements:**
  - major: the word, respelling, meaning
  - minor: quiet pinyin, literal meaning, source sentence, replay
  - quiet action: "Mark known"
- **Words:** the respelling sits under the word, not above it. "literally …" is a label on content. No instructions.
- **Colours:** none inside the sheet. Behind it, marigold on the transcript is dimmed by the scrim, and the saved word's dots are visible through the scrim as confirmation.
- **Containers:** the sheet and the Save pill. In `sheet-02` the pill becomes an outline. No box inside the sheet.
- **Squint:** the word, then Save.
- **Capability:**
  - hear the roommate say it
  - save or unsave
  - mark Known
  - retarget to another word in the sentence
  - close by swipe, scrim tap or handle
- **Result:** Pass.

### Learn (`learn-01` … `learn-08`)

**Major thing per screen:**

| Screen | Major thing |
|---|---|
| `learn-01` | today's queue |
| `learn-02` | the empty state |
| `learn-03`, `learn-04` | one listening card |
| `learn-05` to `learn-07` | one speaking card |
| `learn-08` | the words now known |

**Primary per screen:**

| Screen | Primary |
|---|---|
| `learn-01` | Review 18 |
| `learn-02` | Practise speaking |
| `learn-03` | Show |
| `learn-04` | Good, in an equal-width row |
| `learn-05`, `learn-06` | the microphone, then stop |
| `learn-07` | Next |
| `learn-08` | Done |

- **Words:** no step labels above titles. "Lin asked" labels content, under the progress row and not above a title. "3 of 4 tones. 你 dips, then rises." is feedback content. "You know 4 more words" is the title of the reward. No exclamation marks.
- **Colours:** marigold only on New and Heard words in the revealed sentence. No red or green for grades or tones.
- **Containers:**
  - the primary fill
  - the 96 outlined replay circle (one control)
  - the 96 microphone
  - the progress track

  No card surfaces.
- **Squint:** the card content first, the primary second, on every screen.
- **Capability:**
  - start, leave and resume a session
  - replay, slower
  - show the answer
  - four grades
  - record, retry, next
  - hear a reference
  - practise speaking when nothing is due
- **Result:** Pass, after the fixes in section 3.

### Phrases (`phrases-01`, `phrases-02`)

- **Major thing:** the phrase list.
- **Words:** each row shows Chinese, its respelling, the real meaning and "literally …". Nothing above the title. The empty state is "No phrases yet" only.
- **Colours:** none.
- **Containers:** none.
- **Capability:** open a phrase, practise it, delete it (long press), search (hidden when the list is empty).
- **Result:** Pass.

### History (`history-01` … `history-04`)

- **Major thing:** conversations by day, one conversation, or search results.
- **Words:**
  - day headers are section titles, with nothing above them
  - "3 lines" is a non-zero count
  - the empty state is "No conversations yet" only
- **Colours:** marigold on word marks in `history-02`, the same as Live. The search match uses white plus an underline, not a colour.
- **Containers:** the focused search field's hairline only.
- **Capability:** open, rename, delete, search by Chinese, pinyin or English, tap words, play a line, save a phrase.
- **Result:** Pass.

### Settings (`settings-01` … `settings-07`)

- **Major thing:** the settings list, or one setting.
- **Words:**
  - every row shows its value in the control ("Left", "HSK 2", "Sound it out", "0.62 s behind")
  - the one boundary line ("Stored only on this iPhone." and its longer form on Data and privacy) is a safety boundary
  - the key error states the fix
- **Colours:** coral only on the rejected-key error.
- **Containers:**
  - switch track
  - Paste key pill
  - snackbar (`settings-05`)
  - field hairlines

  No group boxes or dividers.
- **Selected vs unselected:**
  - Selected is white and medium with a check. Unselected is #777777: 4.48:1 between them, and #777777 is 4.69:1 on black.
  - The ear segment, HSK list and Reading aid list all follow this.
- **Capability:**
  - key: paste, reveal, get a key
  - ears, both-ears mode
  - speakers: rename, merge, forget
  - HSK level, reading aid
  - delete clips or conversations, with undo
  - latency per stage
- **Result:** Pass.

### First run (`first-01` … `first-04`)

- **Major thing:** one question per screen. **Primary:** Paste key, Checking, Allow; on the ear screen the choice itself is the action.
- **Words:** no step numbers and nothing above titles. "Stored only on this iPhone." is the boundary. The microphone screen has no subtitle.
- **Colours:** none.
- **Containers:** the field hairline and the primary.
- **Capability:** paste or get a key, try the demo, allow the microphone, choose an ear.
- **Result:** Pass.

### Greyscale check

`checks/live-04-both-ears-greyscale.png`: New (respelling present), Heard (#B0B0B0 glyphs), Practising (dots) and Known (white) are all distinct. The weakest pair is Heard against Known, at 2.17:1.

## 3. Findings fixed during review

| Screen | Finding (rule) | Fix |
|---|---|---|
| `live-09` | A mic.slash icon in coral sat above the title (MUI 4: nothing above a title) | Removed. The title and blocked reason carry the state; the primary is the fix |
| `phrases-02` | "Tap a line in a conversation to keep it here." explained the UI (MUI 4) | Removed |
| `first-03` | "Ting hears the room through your iPhone." explained the UI (MUI 4) | Removed. iOS's own prompt carries the reason |
| `learn-01` | The word wall wrapped into broken rows of different lengths | One wrapping flow, with the ink stepping every four items |
| `history-02` | The conversation was clipped mid-glyph under the header | It reads from its first turn |
| `learn-03` … `learn-07` | Sessions used × while every other screen used ‹ (SL: one back treatment everywhere) | Chevron everywhere |
| `learn-03` … `learn-07` | "4 of 18" sat 6 pt from the screen edge | Inset to the 20 pt margin |
| all transcripts | The speaker name touched a New word's reading aid | 4 pt under the name |
| `learn-06` | The recording state showed no live pitch | The owner's trace draws over the target contours |
| reading aid (owner request) | Pinyin replaced by the English-style respelling everywhere. A wider aid first centred the glyphs, which broke the line's left edge (冰箱 in `live-10`) | Glyphs keep their start position; the aid hangs into the gap after the word |
| `learn-07` | "you: née" wrapped in its 52 pt column | No wrap |

## 4. Centred compositions (owner, 2026-12-07)

The owner, about `first-03-mic`: "theres many screens where the text is placed awkwardly like this when it can just be placed in the center". The rule is now in `DESIGN-SYSTEM.md` section 7, "One statement sits in the centre". Every chosen mockup was sorted by one test: is the content one statement or one question with at most a couple of short supporting elements (centred), or running content that the owner reads down a left edge (left-aligned)?

### Now centred

| Screen | Why it is one statement | What changed |
|---|---|---|
| `first-01-key` | One question, one field, one boundary line, two text buttons | Title, field value and placeholder, boundary line and the two text buttons on the centre line. Block centred between the status bar and the pill |
| `first-02-key-checking` | The same step while checking | As `first-01`; the text buttons stay in place, disabled, so the title does not jump |
| `first-03-mic` | One question | Title centred in the free space (it sat left-aligned at y 250) |
| `first-04-ear` | One question with a choice pair | Title and the two equal targets centred between the status bar and the safe area; the targets' spare hit height does not count |
| `live-01-listening-empty` | Nothing heard yet: one word, "Listening" | Centred between the ear row and the bar (it sat at the top-left of the feed) |
| `live-08-route-problem` | The problem and its fix are one message on a running screen | Message line and "Fix" are one centred block 8 above the bar, on the listen control's axis like "Latest". The transcript above stays left-aligned |
| `live-09-mic-permission` | One blocked reason; its fix is the control | Title and reason centred between the status bar and the bar; the bar is unchanged |
| `learn-02-empty` | One statement, one supporting line | Block centred; header title centred |
| `learn-03-listen-card` | One play control and its source | Block centred between the session row and the pill (it sat at y 290). Since section 5 the control is the large sound pair, and "Slower" is part of it |
| `learn-08-done` | One reward: a title, the new words, one line | Whole block centred; the words became a two-column grid of centred stacks (aid, word, meaning) instead of left-aligned rows |
| `phrases-02-empty`, `history-04-empty` | One statement | Centred between the header and the safe area; header title centred |
| `settings-08-delete-confirm` (new) | One question in a sheet | Title and consequence centred, equal gaps above and below; Cancel and Delete are equal halves |

### Stay left-aligned

| Screens | Why |
|---|---|
| `live-02` … `live-07`, `live-10` … `live-13` | The transcript is running content. `live-02` (connecting) has no text block: its state is in the control, which is already centred |
| `sheet-01`, `sheet-02` | The word sheet reads down from the word to the sentence; the content is a sequence, not one statement |
| `learn-01-queue` | A list of words (the wall) and its count |
| `learn-04` … `learn-07` | Review cards that show a sentence and its gloss, and the speaking card's syllable row |
| `phrases-01`, `history-01` … `history-03` | Lists and search results |
| `settings-01` … `settings-07` | Lists and settings forms. `settings-02-key` is a labelled field inside Settings and reads with its sibling screens; the centred version of the same question is the first-run step |

### Measured, not eyeballed

Each centred screen was measured in the rendered page (Playwright WebKit, the block's box) and in the PNG (the bounding box of every pixel brighter than #3C3C3C inside the free space). Free space in pt: status bar 47, ear row bottom 79, header bottom 103, bar top 734, safe area top 810.

| Screen | Free space | Box centre | Ink centre (PNG) | x centre |
|---|---|---|---|---|
| `first-01`, `first-02` | 47–734 (390.5) | 390.5 | 392.5 | 195.0 |
| `first-03` | 47–734 (390.5) | 390.5 | 393.3 | 195.0 |
| `first-04` | 47–810 (428.5) | 428.5 | 431.3 | 195.0 |
| `live-01` | 79–734 (406.5) | 406.5 | 408.3 | 195.0 |
| `live-09` | 47–734 (390.5) | 390.5 | 393.3 | 195.0 |
| `learn-02` | 103–734 (418.5) | 418.5 | 421.3 | 195.0, header title 195.0 |
| `learn-03` | 103–734 (418.5) | 418.5 | 418.8 | 195.0 (ink) |
| `search-06-no-result` | 103–508, keyboard top (305.5) | 305.5 | 308.3 | 195.0 |
| `learn-08` | 47–734 (390.5) | 390.5 | 393.3 | 195.0 |
| `phrases-02`, `history-04` | 103–810 (456.5) | 456.5 | 459.3 | 195.0, header title 195.0 |
| `settings-08` | 608–738 in the sheet (673.0) | 673.0 | 674.3 | 195.0; halves 24–191 and 199–366 |
| `live-08` | docked block | n/a | n/a | 195.0; "Fix" 195.0 |

The ink sits about 2–3 pt below the box centre on text-only blocks because Latin ink sits low in its line box; that is under the "a few points" tolerance and matches how the native `Text` will lay out. Two first passes failed and were fixed: `first-04` ink was 12.7 pt high (the targets' empty bottom counted) and `first-01` was 4 pt high (the text buttons' hit area counted). Both now hang their spare hit area past the block.

During the centring pass, five PNGs that were not meant to change (`live-03`, `live-06`, `live-11`, `rejected/live-C`, `rejected/sheet-C`) re-rendered with about 150 differing pixels each. All of them were inside the dotted underlines (WebKit's radial-gradient dots), so they were restored. Section 5 then changed every mockup (real symbols, new respellings), so every PNG now comes from the current `build.mjs`.

## 5. Search, the sound pair, and what changed across the set (owner, 2026-12-07)

The owner: "Also I want the app to have a feature to search for words / phrases and save them / see their transliteration / play thier sound outloud (both normally or slowly)". The spec is `DESIGN-SYSTEM.md` 14.11, with the components 13.19 (sound pair), 13.20 (result row), 13.21 (search field) and 13.22 (pitch line).

### Where Search lives

The first row of Live's ⋯ menu, and the trailing icon of the Learn and Phrases headers. On Live the transcript must keep the screen, and ⋯ is already where Live keeps its one-step-away places. Learn and Phrases had a free header slot, where an iPhone user looks for search. Alternatives considered:
- A fourth control in Live's bar was rejected: it would crowd the listen control and add a second thing at the thumb.
- A search field at the top of Live was rejected: it would be a second major thing above the transcript.

Nothing is reachable only by browsing: every word in the dictionary, every saved phrase and every word heard at home is one query away.

### Changes across the whole set

- **Real SF Symbols.** Every icon in every mockup is now Apple's own symbol, exported by `sf-export.swift` and painted with the token colour. Before, the earbuds were the only real symbols and the rest were hand-drawn stand-ins.
- **Accent-free respellings with pitch lines.** The mockups now take their respellings from `src/core/respell.ts` ("hoong-shao-roh", "bing-sheeyahng", "sheeyeh-sheeyeh"). A pitch line is drawn over each syllable (DESIGN-SYSTEM section 6 and 13.22), and the transcript's band is 25 (Both: 41). The old hard-coded accented table ("hóong-shāow-ròh") is gone, so the mockups can no longer drift from the learning core.
- **One sound pair.** "Play" (`speaker.wave.2`) and "play slowly" (`tortoise`) are two bare icons side by side wherever a word or phrase plays:
  - the word sheet (`sheet-01`, `sheet-02`, `search-08`, `search-09`), at the end of the word row
  - the reply suggestion (`live-10`), under its English. Before, it was a single play triangle beside the Chinese, which squeezed the Chinese onto three lines
  - the listening card's front (`learn-03`), large and centred. It replaces the 96 outlined circle and the separate "Slower" text button
  - the revealed card and the speaking cards (`learn-04` … `learn-07`), under the English. On the speaking card it is disabled while recording
- **Not on rows.** Result rows and phrase rows (`phrases-01`) have no inline pair. Tapping the row opens the sheet, which has it. A pair on every row would repeat one action down the screen (MUI 3).

### minimal-ui "Verify a screen" on the Search screens

Phone width only (the app is portrait-only). States: `search-01` … `search-09`. Every PNG was opened and looked at after the last render.

- **Major thing:** the results for one query (`search-02` … `search-05`, `search-07`), the recent queries (`search-01`), one statement (`search-06`), or one word or sentence (`search-08`, `search-09`, the sheet). **Primary:** none on the list; Save in the sheet. Typing is the action, and the keyboard's search key is the one strong control while typing.
- **Elements:**

  | Element | Role |
  |---|---|
  | Field with its query | major input |
  | Cancel | minor (way out) |
  | Clear (×) | minor, only with text |
  | Result rows | major content |
  | Recent rows | minor, only when the field is empty |
  | Offline line | blocked reason, only when offline |

  Nothing to remove or move.
- **Words:**
  - Nothing sits above the field, a result or the sheet's word.
  - The placeholder "English or 中文" is the one hint, inside the one obvious input.
  - "Heard from Speaker 2, today" and "Translated" are facts about the content, not instructions.
  - "Translating a sentence needs a connection." is a blocked reason.
  - "No match for “qwzx”" is the state.
- **Colours:**
  - Marigold appears only on New and Heard words, as in the transcript, so the owner finds what is not yet theirs.
  - Saved words are white with dots, and Known words are plain white. No new colour.
  - The offline icon is `inkTertiary`, not `error`: the dictionary still works, so this is a boundary, not a failure.
- **Containers:**
  - the field's hairline
  - the sheet and its Save pill (outlined when saved)
  - the system keyboard

  No box per row.
- **Squint:** the query and the first result first. In the sheet: the word, then Save. The sound pair reads as one quiet control.
- **Capability:** each item is reachable by touch:
  - search in English, characters, pinyin or sound-it-out spelling
  - rerun or remove a recent query
  - clear the field
  - open a result
  - play at normal speed or slowly (the roommate's clip when there is one)
  - see the respelling with pitch lines and the pinyin
  - save, unsave, mark known
  - save a translated sentence to Phrases
  - work offline with the dictionary
- **Result:** Pass.

### Checks and fixes during this pass

| Screen | Finding | Fix |
|---|---|---|
| result rows, `phrases-01` | The respelling sat 6 pt below the Chinese baseline when it was baseline-aligned through the pitch-line column | Bottom-aligned and lifted 3 pt |
| `search-*` | `xmark.circle.fill` exported in palette mode drew a solid disc with no × | Re-exported monochrome; only the alpha is used |
| `learn-02` | With a centred title, the header's search icon followed the chevron | A spacer keeps it at the trailing edge |
| `live-10` | The pair beside the suggestion pushed its Chinese onto three lines | The pair moved under the English |
| `settings-07` | "/ xièxie" sat above the respelling's baseline in the Both example | Bottom-aligned |
| `learn-03` | Measured 10 pt low and 4 pt right of centre: the 72 pt hit areas counted toward the block, and the tortoise is wider than the speaker | The hit slack hangs past the block, and the pair shifts by a quarter of the width difference. Ink centre is now 418.8 for a free-space centre of 418.5, and x is 195.0 |
