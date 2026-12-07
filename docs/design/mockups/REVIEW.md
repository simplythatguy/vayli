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
