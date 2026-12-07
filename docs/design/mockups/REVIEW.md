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

Superseded for the transcript by section 6 (the calm transcript, 2026-12-07): the colours, reading aids and ear row described here are the earlier design.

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

## 6. Calm transcript (owner, 2026-12-07)

The owner rejected the live transcript ("this is so hard to look at … the app is smart enough to only show you what you need when you need it"; "make the words smaller"; "most words are new so its just a bunch of yellow words"). The directions, rubric, choice, size study, audit and builder list are in `docs/design/calm-transcript.md`. The principle is section 1 of `DESIGN-SYSTEM.md`.

### Directions

| Direction | Files | Result |
|---|---|---|
| A. Touch to read | `rejected/calm-A-touch-to-read-*` | 34, lost: nothing offered unasked; beginner and expert screens identical |
| **B. One word a turn** | `live-14-pause`, `live-17-intermediate`, `live-03`, `live-15`, `live-13`, `live-16`, `live-10` | **37, chosen** |
| C. Sound line | `rejected/calm-C-sound-line-*` | 26, lost: three paragraphs per turn, most marigold, 837 pt tall |
| D. Pause opens the turn | `rejected/calm-D-pause-opens-*` | 25, lost: the clumps and marigold come back at every pause; opening moves lines |
| Before | `rejected/calm-0-before` | the rejected screen: 30 marigold words, 23 aids, 942 pt for three turns |
| Sizes | `calm-scale-24` (chosen), `rejected/calm-scale-32`, `-28`, `-21` | 24 in the hand; 34 on the table (`live-16`) |

### minimal-ui "Verify a screen" on the chosen Live mockups

States looked at, phone width only (the app is portrait-only): `live-01`, `live-03`, `live-04`, `live-05`, `live-06`, `live-07`, `live-08`, `live-10`, `live-11`, `live-12`, `live-13`, `live-14`, `live-15`, `live-16`, `live-17`, `sheet-01`, `sheet-02`, and the greyscale capture `checks/live-04-both-ears-greyscale.png`. Every PNG was opened after the last render.

1. **Major thing:** the conversation. In every state it is the only large mass on screen. Pass.
2. **Elements:**

   | Element | Role | When |
   |---|---|---|
   | Chinese and English lines | major | always |
   | Spotlight word | minor, inside the major thing | one per roommate turn |
   | Gloss line | minor content | after a pause |
   | Peek | transient, owner-invoked | while a word is held |
   | Listen control | primary | always |
   | Learn icon | one step away | always; its count only when the conversation is quiet or paused |
   | ⋯ | one step away (route, Search, Phrases, History, Settings) | always |
   | Ear row | minor status | route change, guess, problem, demo |
   | Speaker name | minor | first roommate turn; speaker changes with two or more roommates |
   | Reply suggestion | minor | after a question |

   Removal test: "You" was removed (the owner's turns are English-first and quieter). The review count, the ear row and the per-word aids moved to their moments. Nothing else can go without losing a capability.
3. **Words:** nothing sits above a title (there is none). Text is content, speaker names, state words ("Listening", "Connecting", "Reconnecting", "Paused", "Demo conversation"), the route error and its fix, "Latest", and gloss and peek content ("a little", "expire"). None explains the UI. Pass.
4. **Colours:** marigold on the spotlight words only: 2 on the beginner screens (`live-14`), 2 on the intermediate (`live-17`); it finds the word worth learning now. Marigold on the peek's respelling when the held word is New or Heard; it says the state of the word the owner asked about. Coral on the route error only. The gloss repeats its word in white, so no second yellow. Pass.
5. **Containers:** the listen control (the one fill), the badge when shown, the menu while open, the sheet and its pill. No box per line, word, gloss or peek. Pass.
6. **Squint:** the white Chinese mass first, the white listen control second; the icons, the gloss and the 2 marigold words barely register. On the before screen the marigold field won the eye over everything. Pass.
7. **Capability** (before → now):

   | Before | Now |
   |---|---|
   | pause and resume | same |
   | Learn, Phrases, History, Settings, Search | same |
   | tap a word for the sheet | same; the tapped line stays visible above it |
   | long press marks Known | Mark known in the sheet (one step) |
   | reading aid over New words | hold any word, New or not (more than before: Known words had no aid outside the sheet) |
   | word state colours | the peek colours the held word's respelling by state; the spotlight; the dots |
   | rename a speaker by tapping its name | same where the name shows; always in Settings › Speakers |
   | change ears by tapping the ear row | the ⋯ menu's route row; the ear row itself while shown |
   | fix the route, allow the microphone, add a key | same |
   | play a suggestion | same, in the suggestion's first row |
   | return to live | same |
   | (none) | tap the English to open the sentence and save it as a phrase |

   No capability lost. Pass.

**Greyscale:** in `checks/live-04-both-ears-greyscale.png` the spotlight renders #B0B0B0 against white (2.17:1), the dots stay visible, partial text is darker. The weakest pair is spotlight against plain, the pair the earlier design accepted for Heard against Known; the gloss adds a second cue at the pause.

**Measured:** heights of the three-turn exchange in the 631 pt feed, from the rendered pages (Playwright WebKit): before 942; A 474; B 565 (beginner), 550 (intermediate); C 837; D 708; scale 32 / 28 / 24 / 21: 671 / 607 / 565 / 481.

### Fixes found while looking

| Screen | Finding | Fix |
|---|---|---|
| `live-14` and all calm transcripts | Lines broke only between words, leaving gaps of up to three characters at line ends | One box per character, breaking between any two (never before closing punctuation) |
| `live-15` | The peek for 过期 at a line end ran off the screen ("e" cut off) | At a line end the peek ends at the word's last character |
| `live-13` | In Both mode the pinyin sat under the respelling and touched the glyph line | Pinyin beside the respelling; one 27 pt band in every mode |
| `sheet-02` | The saved word's new dots were hidden behind the sheet | The feed scrolls with the sheet so the tapped line stays above it |
| `live-16` | The gloss stayed at hand size on the table | Gloss sizes scale (24 / 20 at table size) |
| `live-14` | The gloss repeated the spotlight in marigold, doubling the yellow | The gloss's word is white |
| `search-02` … `search-09` | Results coloured every New word marigold | Results plain; saved words keep dots; where it was heard is the fact line |
| `settings-01` | With the ear rows hidden, Speakers sat alone in a group | Joined the Gemini key group |
| `live-01` | The ear row still showed with nothing playing | Hidden, as in every other steady state |

During this pass `rejected/live-C-focus-line.png` re-rendered with pixel differences and no HTML change (WebKit's dotted underlines); it was restored from git after each render. The respellings in `learn-08`, `search-05`, `search-07` and `search-09` changed ("zai" → "zye") because `src/core/respell.ts` changed in another unit's commit; those PNGs were re-rendered from the current module.


## 7. Chunks, soft edges and the focus transcript (owner, 2026-12-07)

Four requests on the same screen: "theres like no seperation, I think it would be easier to seperate small chunks rather than on big blob of text"; the blur/fade where text overflows, with attention on "the important text in the center and the buttons at the bottom"; "showing only one block of text at a time but still being able to scroll"; and two calm reference screens ("do you see how minimalist spotify is?"). The design, the rule for builders and the measurements are in `docs/design/calm-transcript.md` section 10.

### Directions

| Direction | Files | Result |
|---|---|---|
| Before | `rejected/chunks-0-before` | one paragraph of Chinese, then one of English; turn gaps only twice a line gap |
| A. Spacing only | `rejected/chunks-A-spacing-only` | lost: turns separate, the Chinese-to-English matching problem stays |
| B. Chat sides | `rejected/chunks-B-chat-sides` | lost: a ragged left edge for the owner's Chinese, two reading axes, a messaging look |
| **Chunks, rest line, soft edges, focus transcript** | `live-03`, `live-14`, `live-12`, `live-20`, `live-15`, `live-16`, `live-17`, `live-18`, `live-19` | **chosen** (44 against 42 for the plain list; decided by the owner's "one block at a time") |
| Plain chunked list | `rejected/chunks-plain-1-speaking` … `-4-returned` | close second; the fallback, one token away (`said: 0`) |
| Weight study | `checks/weight-1-regular-19` … `weight-5-semibold-17-pairs` | 24 semibold Chinese over 17 regular English chosen |
| Fit | `checks/fit-*` | 807 → 1019 pt for the five-turn exchange; four clear chunks on the Live screen at rest |

### minimal-ui "Verify a screen" on the chosen mockups

Looked at after the last render, phone width only (portrait-only app): `live-03`, `live-12`, `live-14`, `live-15`, `live-16`, `live-17`, `live-18`, `live-19`, `live-20`, `live-10`, `history-02`, `phrases-01`, `sheet-02`, and the captures `checks/live-03-speaking-greyscale.png`, `checks/live-14-pause-squint.png`, `checks/live-18-back-and-forth-squint.png`.

1. **Major thing:** the conversation. In every Live state the chunk being said (white, on the rest line) is the brightest text; the earlier chunks are one tone down. Pass.
2. **Elements** (live-14): the transcript (major); the listen control (primary); the Learn icon and ⋯ (one step away); one spotlight word, one gloss and one dotted word (minor, inside the text); the soft top edge (only because older text runs past it). The speaker line shows only at a change of speaker. Removal test: nothing else is on the screen, and nothing listed can go without losing a capability (the element table in `calm-transcript.md` 10.15). Pass.
3. **Words:** content, "Lin · 9:40 PM" (`live-19`) and "Latest" (`live-12`). Nothing above a title; no explanatory text. Pass.
4. **Colours:** marigold on the spotlight only (1 on `live-14`, 1 on `live-18`, 1 on `live-17`); the peek's respelling on `live-15`. Everything else is a tone of white. Pass.
5. **Containers:** none in the transcript (no box, card, divider or bubble per chunk or turn); the listen control is the one fill. The soft edge is not a surface: it is the content fading. Pass.
6. **Squint:** in `live-14-pause-squint` and `live-18-back-and-forth-squint` each chunk is one heavy bar over a thin one; the chunks and the turns count at a glance (five shapes on each screen, the owner's turns indented). The eye lands on the white chunk at the rest line, then on the listen control. Pass.
7. **Capability:** everything from section 6's list is still reachable. Taps and holds work on said chunks without scrolling first (`live-15` holds a word in a chunk at full ink; the rule covers said ones). Scrolling shows the whole history at full ink (`live-12`), and "Latest" returns. Pass.

**Greyscale:** `checks/live-03-speaking-greyscale.png` shows three tones of text (being said, said, not yet final) apart without colour; the spotlight is #B0B0B0, the pair the earlier design accepted.

### Fixes found while looking

| Screen | Finding | Fix |
|---|---|---|
| `live-14` (first chunk render) | The column was not placed on the rest line; the last chunks fell off the bottom | The placement measures chunks by their offset in the column, not by screen position |
| `live-17`, `live-14` | 吧。 wrapped alone onto a second line (15 boxes in a 14-box line) | A chunk's closing punctuation hangs into the margin |
| `live-19` | At a pause the owner's short reply was in focus and Lin's question had receded | At a pause the focus is the last roommate turn and everything after it |
| `live-10` | The reply suggestion's last lines went into the bottom soft edge | Content after the newest chunk is always shown whole |
| `live-14` | The gloss sat 21 under its English and 24 above the next chunk | The gloss is 4 under its chunk's English: 16.5 above, 28 below |
| `rejected/chunks-B-chat-sides` | The roommate's Chinese was right-aligned too | Only the owner's turns sit on the right in that direction |
| `history-02` | "Lin" was shown twice with one roommate | The name rule applied (first turn only) |
| `live-03` (two tones) | "Said" at #ABABAB was nearly the grey of the not-yet-final tail (#919191) | "Said" is #C6C6C6; the three tones separate |

During this pass several rejected PNGs and `search-03-chinese.png` re-rendered with pixel differences and no HTML change (WebKit rasterising the dotted underlines and blur differently between runs). Those were restored from git after the final render.

## 8. One size, translation first, mixed languages, paragraphs, touch, quick view (owner, 2026-12-07)

Seven requests from the owner in one round. In order:

1. "conversations are going to be multilingual so account for how the ui is going to look"
2. acknowledgements ("yeah", "hundred percent") while someone else talks, then "theres infinite so its impossible to account for all, app should be intelligent to just recognize any of them"
3. "this larger version looked nicer than the smaller ones, cause now there less things on the screen"
4. "make sure you account for what happens if the person is speaking a whole paragraph"
5. "make sure hover effects for when your pressing and holding dont look weird and too close to other things"
6. "toggle buttons to hide or show things such as transliteration, color highlighting, etc"
7. "their phrases should turn out english for me and then chinese as secondary, my phrases should turn out chinese for them and english as secondary"

The design and the rules for builders are in `docs/design/calm-transcript.md`: 10.16 (one size), 10.17 (the lead line, with the rule stated at the top of section 10), 11 (mixed languages and acknowledgements), 12 (a whole paragraph, measured), 13 (holding and pressing), 14 (quick view).

### Decisions

| Decision | Chosen | Instead of | Files |
|---|---|---|---|
| Transcript size | One size: the large one, in the hand and on the table; History too | Hand 24 / table 34 switched by the phone's position | `calm-scale-34`; record `rejected/size-hand-24-pause` |
| Which line leads | By side. A roommate's chunk: English 28 semibold over the Chinese they said, 24 regular. The owner's: Chinese 34 semibold over their English, 20 regular | The Chinese leading in every chunk, with a reading-stage step | every `live-*`; record `rejected/lead-chinese-one-size` |
| Whose turn | The lead line's language; the owner's inset and quieter tone are removed | Inset plus quieter tone | `live-18` |
| The lead arriving 2 s late | One lead line reserved above the said line; the said line never moves; growth moves only what is above | Waiting for the translation, or reserving its full height | `live-03`, `live-para-*` |
| Acknowledgements | One quiet line between the speaker's chunks, placed when the chunk it fell in closes; never voiced; recognised by behaviour, then a meaning check | A full chunk per "yeah"; a list of words | `live-para-14-ack`, `live-29` … `live-31` |
| Paragraph placement | Rest line, plus a read-by guard on each chunk's English (subtitle model, 15 characters a second) and a floor | The rest line alone; a strict-model guard (sent the newest chunk to the floor half the time) | `live-para-01` … `-11`, `checks/para-measure.json` |
| Hold band | 64, peek 41 pt above the fingertip's contact, drawn above the soft edge | 27 (the hand size), which sat under the fingertip | `touch-01` … `touch-05` |
| Pressed word | The 2 pt underline under exactly its characters | A 10% layer (invisible behind white glyphs; a padded one covers the next character) | `touch-06` |
| Quick view | Three toggles at the top of ⋯: How it sounds, Word marks, What was said | A tap on empty transcript (hidden), a permanent row, Settings only | `live-32` … `live-35`, `history-05` |

### minimal-ui "Verify a screen" on the new and re-rendered mockups

Looked at after the final render, phone width only (portrait-only app): every `live-*`, `live-para-*`, `touch-*`, `calm-scale-34`, `history-02`, `history-05`, `sheet-01`, `sheet-02`, the two new records, and the captures `checks/live-14-pause-greyscale.png`, `checks/live-para-08-t32-greyscale.png` and `checks/*-squint.png`.

1. **Major thing:** the conversation, one chunk at a time. On every Live frame the eye lands on the white lead line nearest the rest line. On a quick-view frame (`live-32`) the open menu is the one raised surface, over the transcript. Pass.
2. **Elements** (`live-14`): the transcript (major); the listen control (primary); Learn and ⋯ (one step away); one spotlight word, one gloss and the practising dots (minor, inside the text); the soft top edge. New elements appear only when they help: an acknowledgement line (only when someone reacted), "4 new" (only while scrolled back during speech), the ear-row reason (only while another app plays). Removal test: the owner's inset and their quieter tone were removed (the lead line's language says whose turn it is). Nothing else can go without losing a capability. Pass.
3. **Words:** content; "Lin" and "Lin · 9:40 PM"; "Latest" / "4 new"; "Paused while another app plays sound" (a blocked reason). No labels on the quick view toggles. Nothing above a title, and no explanatory text. Pass.
4. **Colours:** marigold on the spotlight (one on screen at a time, including in a 42 s paragraph) and on the peek's respelling. Everything else is a tone of white. Pass, with the greyscale finding below.
5. **Containers:** none in the transcript (no box, bubble, divider or inset column). The menu is the one raised surface while open. The pressed layers are transient and shaped to their own element (13.3). Pass.
6. **Squint** (`live-14-pause-squint`, `live-18-back-and-forth-squint`, `live-para-08-t32-squint`): each chunk is one heavy bar (the lead) over a lighter one, the chunks count at a glance, and the owner's turns read as a different shape (big Chinese). The eye lands on the newest lead line, then on the listen control. Pass.
7. **Capability:** everything from before is reachable, and nothing was cut:
   - hold and tap on every Chinese line, including the owner's own (`touch-05`);
   - the sentence from the English;
   - the gloss, scrolling back, "Latest";
   - the route, Search, Phrases, History and Settings in ⋯, now under the quick view row;
   - Spelling in Settings.

   The quick view adds three switches without taking any capability away. With What was said off, a roommate's words are one tap away in the sentence sheet. Pass.

**Greyscale (finding, open):** the spotlight now sits on the grey secondary line (`inkSecondary`). Marigold against it is only 1.27:1 in luminance (1.06:1 in the said tone), so in greyscale the spotlight is told apart by its semibold weight alone (`checks/live-para-08-t32-greyscale.png`: 中午 is visibly heavier, but only just). That meets "two cues, one not hue" by weight, narrowly. If a greyscale or colour-vision check on the device loses it, add a 1.5 pt marigold underline under the spotlight. The dots already mean practising and the white solid line means held, so a marigold line is free. `calm-transcript.md` 10.17.

### Fixes found while looking

| Screen | Finding | Fix |
|---|---|---|
| all (first render) | `build.mjs` line 34 read `readingAid.band`, removed from `tokens.ts`, so the standard render failed | The records that still draw per-word aids derive their bands (18 / 25) from the current tokens; the standard command renders everything |
| records (`rejected/*`) | `tokens.ts` moved on under them: `size.turnGap` is now 56 and `size.translationGap` is gone (`margin-top:undefinedpx`) | The records keep the values they were rendered with (`RECORD` in `build.mjs`); their PNGs match HEAD to 0.012% or better (dotted-underline raster noise) and were restored from git |
| `live-para-*` (first draft) | The speaker line at 13 pt read as a speck beside 34 pt text | 15/20 semibold, 6 above |
| `live-21`, `live-26` | The case being shown had scrolled off the top | Shorter turns, so the case is on screen |
| `live-para-14-ack` | The acknowledgement line sat 8 from the next chunk and read as its caption | 12 under the chunk it fell in, 16 above the next |
| `live-29` | Lin's 对对对 was attached to a chunk that had scrolled away | Attached to the chunk before the one being said |
| `live-para-16` | Two long-sentence cases did not fit one screen | Split into `live-para-16-clauses` and `live-para-17-numbers-names` |
| `touch-03` | The held word had scrolled off, so the finger drew at the top | Holding 如果, on screen |
| `touch-06` | A 10% layer behind a pressed word was invisible on white glyphs | The 2 pt underline (13.3) |
| `touch-10` | The finger was placed by the transcript's script, which a review card does not have | A script of its own |
| `live-11` | The ⋯ menu did not show the new quick view row | Rebuilt from the same menu function as `live-32` |
| `phrases-01` | Lists picked up the transcript's larger soft edges | Lists keep 56 / 40; only the transcript uses 72 / 48 |
| `learn-04` | The revealed review sentence turned into a transcript chunk at the new size | It keeps its own layout (unchanged from HEAD) |
| `rejected/*` paragraph records | The spotlight's new semibold applied to the old regular paragraphs | Scoped to the said line of the new chunk |

`live-16-table` and `calm-scale-24` were removed from the chosen set (the first is now `live-14`; the second is `rejected/calm-scale-24`). `checks/live-16-table-*` were deleted. `checks/live-para-08-t32-greyscale` and `-squint` were added.

## 9. Light appearance and the material (owner, 2026-12-07)

Owner: "make it responsive to device theme so if device is light mode then background is white text is black, vice versa (colors now)", and, during this pass, "give buttons and menus like a transparent + blur effect but not too strong, very subtle". The spec is `docs/design/light-appearance.md`. Every chosen mockup now also renders in light (`node docs/design/mockups/build.mjs --scheme=light <playwright dir>`, into `light/`). The dark screens that carry the material render with `--material` into `light/material-dark/`. No dark file was touched: a plain run's HTML was diffed byte for byte against the previous script's output, and `git status` shows no tracked PNG or HTML changed.

### Directions compared (`light/options/`, `light/pairs/`)

| Decision | Candidates | Chosen | Why |
|---|---|---|---|
| Ink ladder | contrast copied from dark (#343434 / #484848 / #5C5C5C); re-derived (#474747 / #5A5A5A / #666666) | re-derived | On white the copied said tone reads as black, and the focus transcript loses its one job (`pairs/09-ladder.png`) |
| Behind a sheet | black 60%; black 20% with a white sheet; the page colour at 60% | the page colour | The first is grey fog; the second is a grey veil and a second rule for one job (`pairs/10-backdrop.png`) |
| Accent | marigold as is (2.17:1); #996103 (marigold's exact hue); #9D5D03 (7° toward orange); #A35A00 (12°) | #9D5D03 | Golden at 5.25:1; the exact hue goes olive; 12° reads as a warning (`pairs/12-accent.png`) |
| Light material | the `tokens.ts` placeholder (white at 86%); #E2E2E2; #EFEFEF with no edge; #EFEFEF with a black-8% edge | #EFEFEF + edge | White has no surface over blank page; #E2E2E2 is a slab; without the edge the menu's lower half is lost (`pairs/11-material.png`) |

### minimal-ui "Verify a screen" on the light set

Looked at: all 100 light PNGs (in sheets of six, then at full size for `live-14`, `live-03`, `live-11`, `sheet-01`, `search-08`, `settings-08`), the greyscale and squint checks, and every option. One phone width (390), light appearance.

1. **Major thing.** Unchanged on every screen; light changes only colour and the material. Pass.
2. **Elements.** The material adds a faint disc behind the bar's and headers' icon buttons, and a capsule behind "Latest". These are new containers, and they come from the owner's newest decision ("give buttons and menus like a transparent + blur effect"). The sound pair and text buttons stay bare, so no item inside content gets a box. Pass, under that decision.
3. **Words.** None added or changed. Pass.
4. **Colour.** In light, the non-neutral colours are the amber spotlight (finds the word to learn) and the error colour (an error, and the Delete pill). Nothing else is coloured. Pass.
5. **Containers.** Page; primary pill; material on the menu, sheet, snackbar and floating controls; no box in a box. Pass.
6. **Squint** (`light/checks/*-squint.png`). The solid black listen control is the heaviest shape, as the white one is in dark: the primary has the strongest contrast, by rule. Among text, the eye goes first to the newest chunk. In `live-para-08` the chunk being said is the darkest text on screen. Pass.
7. **Capability.** Unchanged. Pass.

**Greyscale.** Dots survive in both appearances. The spotlight against its line is 1.57:1 in light and 1.36:1 in dark, so weight and the gloss carry it in both. Light is slightly better than dark (`light/checks/live-04-both-ears-greyscale.png`).

### Checks and fixes during this pass

| Finding | Fix |
|---|---|
| Headless WebKit paints no `backdrop-filter` (checked with a two-panel test page); the earlier soft edges in every mockup show only their fade | The material is drawn as the compositor draws it: a blurred copy of what is beneath each surface, clipped to it, under the tint (`MATERIAL_SCRIPT`) |
| Option overrides did not reach the held word's peek, which the page lifts out of the transcript | Overrides set on `.screen` |
| The first accent comparison used a screen whose spotlight sat inside the soft edge | Compared on `live-03` (in clear view) and `live-15` (the peek) |
| Over dense dark text, `inkQuiet` on the dark menu measures 2.82:1 (2.50 over solid ink) | Quick view "off" uses `inkTertiary` on the material (3.55 / 3.65 at worst) |
| The light sheet over solid ink under the scrim gives error text 4.25:1 | Rule: error text sits on the page only; it already does on every screen |
| The kit's placeholder `material.light` (white tints) leaves the light menu with no surface | Light tints are the light `raised` / `raisedHigh`, with a 0.5 pt black-8% edge on every material shape |
| `build.mjs` light run: `css()` used before it was defined | A local converter for the material colours |
