# Calm transcript

The owner saw the live transcript on the simulator and rejected it. Their words, 2026-12-07:

- "this is so hard to look at, a design principle i want to instill is that we can have as many features as we want, but the app is smart enough to only show you what you need when you need it"
- "you see how simple this is, i think one thing we can do that would instantly make a big difference, now im not a ui expert so you dont have to listen to what im saying if im worng, make the words smaller"
- "also most words are new so its just a bunch of yellow words which is hard to look at"

The first quote is now the first principle of `docs/DESIGN-SYSTEM.md` (section 1). This document records how the Live transcript was redesigned under it: the directions compared, the rubric, the choice, the size question, the audit of every other screen, the motion the motion owner must add, and the exact changes the builders must make. Section 10 ("Chunks") is the owner's second round on the same screen: turns broken into short chunks with their English under each, the newest chunk held near the middle with earlier ones receding, and soft edges where the content overflows.

Every image path is relative to `docs/design/mockups/`. Every mockup is rendered from `build.mjs` (Playwright WebKit, 390 × 844 at 2×).

## 1. What was wrong

![Before](mockups/rejected/calm-0-before.png)

`rejected/calm-0-before.png` is the earlier design on the owner's conversation. It did exactly what it was specified to do, and the specification was wrong for a beginner:

- **Nearly every word was marigold.** The rule coloured every New and Heard word. For a beginner that is almost every word: 30 of the 36 learnable words on this screen, and 19 of the 21 in Lin's paragraph alone. When everything is coloured, colour finds nothing.
- **Nearly every word carried a respelling and pitch lines.** 23 reading aids on one screen.
- **The aids broke the Chinese into clumps.** An aid wider than its word widened the word's box, so characters sat in uneven groups with holes between them (冰箱 then a gap, 喝完 then a gap). Chinese is set as an even run of characters; the clumps made it look broken.
- **The lines were very tall.** Each Chinese line was 65 pt (a 25 pt aid band over a 40 pt glyph line), and words had 6 pt gaps. The three-turn exchange needed 942 pt in a 631 pt feed, so only the last turn fitted.
- **Everything was on at once.** The ear row, every speaker name, the review count, an aid on every word: all shown whether or not the owner needed them at that moment.

## 2. Directions

Each direction was mocked on the same conversation (the owner's screenshot, with Lin's line extended to a paragraph, because the owner said "they could be telling me paragraphs") at the same moment, a pause just after Lin's paragraph. Each is shown for a beginner (almost every word New) and an intermediate learner (a mix). All four use the same plain, evenly spaced Chinese at the chosen size, so they differ only in what they reveal and when.

| | Beginner | Intermediate |
|---|---|---|
| **A. Touch to read.** Nothing is marked. Every aid waits for the owner to hold a word | `rejected/calm-A-touch-to-read-beginner.png` | `rejected/calm-A-touch-to-read-intermediate.png` |
| **B. One word a turn (chosen).** One spotlight word per roommate turn; its gloss arrives at the pause; practising words dotted on first appearance; holding a word shows its sound and meaning over its line | `live-14-pause.png` | `live-17-intermediate.png` |
| **C. Sound line.** Every New and Heard word coloured, and a respelled line under each Chinese paragraph | `rejected/calm-C-sound-line-beginner.png` | `rejected/calm-C-sound-line-intermediate.png` |
| **D. Pause opens the turn.** Plain while someone speaks; at each pause the finished turn opens and aids appear over its New words | `rejected/calm-D-pause-opens-beginner.png` | `rejected/calm-D-pause-opens-intermediate.png` |

![A](mockups/rejected/calm-A-touch-to-read-beginner.png) ![B](mockups/live-14-pause.png) ![C](mockups/rejected/calm-C-sound-line-beginner.png) ![D](mockups/rejected/calm-D-pause-opens-beginner.png)

The chosen direction's other states:

| State | File |
|---|---|
| Someone speaking (partial text grey, no aid anywhere) | `live-03-speaking.png` |
| A pause: the spotlight's gloss arrives | `live-14-pause.png` |
| Holding a word (过期): its line opens; sound and meaning above it | `live-15-hold-word.png` |
| Holding a word, Reading aid set to Both | `live-13-reading-aid-both.png` |
| Tapping a word: the sheet, with the tapped line kept in view | `sheet-01-word.png`, `sheet-02-word-saved.png` |
| A reply suggestion | `live-10-suggestion.png` |
| Intermediate learner (English steps down, a few dots) | `live-17-intermediate.png` |
| The ear row, shown because the route just changed | `live-04-both-ears.png` |
| The phone lying on the table | `live-16-table.png` |

### Rubric

Each criterion scores 1 (fails) to 5. Heights are the measured height of the three turns in the 631 pt feed (Playwright, the turn boxes).

| # | Criterion | Source |
|---|---|---|
| K1 | Calm at beginner level: almost entirely plain white text; very few accented words; nothing annotated in the running text | Owner, 2026-12-07 (all three quotes) |
| K2 | Richer at the right moment: detail appears at a pause or on a touch, never while text streams, and leaves when the moment passes | Owner's principle; brief |
| K3 | Everything one step away: how a word sounds, what it means, its state, saving it, the whole sentence | MUI 2 |
| K4 | The owner's earlier requests still honoured: colour coding of new and practised words, sound-it-out spellings with pitch lines, the reference look | Owner, 2026-12-06 and 2026-12-07 |
| K5 | Characters never clump, and nothing moves while someone is speaking | Brief; principle 3 |
| K6 | Readable in a greyscale screenshot | Principle 5 |
| K7 | How much conversation fits | Measured |
| K8 | NitroUI can draw it with views, text, gestures and MotionKit | NUI |

| Direction | K1 | K2 | K3 | K4 | K5 | K6 | K7 (height) | K8 | Total |
|---|---|---|---|---|---|---|---|---|---|
| A. Touch to read | 5 | 2 | 5 | 2 | 5 | 5 | 5 (474) | 5 | 34 |
| **B. One word a turn** | 5 | 5 | 5 | 4 | 5 | 4 | 5 (565) | 4 | **37, chosen** |
| C. Sound line | 1 | 1 | 5 | 4 | 4 | 4 | 2 (837) | 5 | 26 |
| D. Pause opens the turn | 1 | 3 | 5 | 4 | 1 | 4 | 3 (708) | 4 | 25 |

### Why B

- **Calm.** A beginner's screen is plain white Chinese, evenly spaced, with one marigold word per roommate turn. On `live-14-pause` that is 2 marigold words for the whole screen (the old rule gave 30).
- **It teaches without being asked, a little.** The app picks the one word most worth learning in each turn (the one heard most at home, common, short) and, at the pause, says how it sounds and what it means. That is the learning moment the owner asked for, one word at a time instead of thirty.
- **Everything else is one touch away.** Hold any word and its line opens with its sound (pitch lines over the respelling) and its meaning in this sentence; the respelling is marigold if the word is New or Heard, so the full colour coding is there on demand. Tap it for the sheet with Save. Tap the English for the whole sentence with Save phrase.
- **It gets plainer as the owner learns.** Fewer words qualify for the spotlight; the English steps down so the Chinese leads (`live-17-intermediate`).

### Why the others lost

- **A** is the calmest screen, but it never offers anything on its own: the owner would have to hold words to learn anything. It drops the owner's colour coding entirely, and a beginner's screen and an expert's look identical, so progress is invisible (compare its two PNGs: they are the same).
- **C** keeps every mark and adds a full respelled paragraph under each Chinese paragraph. Three paragraphs per turn, the most marigold of any direction, and the tallest (837 pt). The sound line also cannot sit under the characters it spells, so the eye has to match them up.
- **D** is the old design, delayed. At each pause the finished turn opens and the clumps and marigold come back (`rejected/calm-D-pause-opens-beginner.png`), and opening a turn moves every line above it. It also moves text when the next speaker starts quickly.

## 3. How many accented words, and how the owner still finds new words

### The rule

At most one marigold word per roommate turn: the **spotlight**. The learning core chooses it:

1. Candidates: the turn's learnable words (not particles, names, numbers or Latin) in state New or Heard, not already spotlighted in this conversation.
2. Rank: heard most often at home, then most frequent in the dictionary (at or below the owner's HSK level plus two), then shortest (1–3 characters).
3. It is chosen when the turn's first sentence ends (so the colour never flickers while a sentence is still arriving); if nothing in that sentence qualifies, at the next sentence end. A turn with no good candidate has none.
4. The owner's own turns have none.

Practising words get their dotted underline on their first appearance in a conversation only (the quiet "you know this one" moment). Every other word, whatever its state, is plain white.

### The count

Counted from the mockup data (`build.mjs`, `CONVO`):

| Turn | Words | Old rule: marigold / aids | Spotlight rule: marigold |
|---|---|---|---|
| Lin: 我做了红烧肉，做多了，你要不要吃一点？ (beginner) | 9 | 7 / 6 | 1 (一点) |
| You: 好啊，我想吃一点。谢谢！ (beginner) | 6 | 4 / 2 | 0 |
| Lin's paragraph, 4 sentences (beginner) | 25 | 19 / 15 | 1 (牛奶) |
| **Whole screen, beginner** | 40 | **30 / 23** | **2** |
| Whole screen, intermediate | 40 | 5 / 3 | 2 (红烧肉, 过期) |

A typical beginner paragraph ends up with one accented word; a long monologue without pauses still has one per turn, because a turn ends at a speaker change or 1.5 s of silence. A screenful of conversation shows two or three. A turn with nothing worth spotlighting shows none.

The gloss under the turn repeats the word in white, not marigold, so the spotlight is the only yellow on screen.

### Finding and saving new words without marking them all

- **Hold any word** (`live-15-hold-word`): its sound and meaning appear over its line; the respelling is marigold when the word is New or Heard. Slide along the line to read the next word, and the next. This is the colour coding, on demand, for exactly the word the owner is looking at.
- **Tap any word**: the word sheet, with the sound pair, the respelling, the meaning, where it was heard, **Save** and **Mark known**.
- **Tap the English line**: the whole sentence in the sheet, with its clip and **Save phrase**.
- **The spotlight and its gloss** offer one word per turn without being asked.
- **History** keeps every conversation with the same marks and the same touches, so a word missed live is still there.
- **Search** finds any word by English, characters, pinyin or how it sounded ("sheeyeh"), and every result opens the same sheet with Save. Results are plain white too: a saved word keeps its dots, and a word heard at home says so in its fact line ("Heard from Speaker 2, today").

## 4. Size: "make the words smaller"

The owner is right that the words should be smaller in the hand. But shrinking is the second-largest effect, not the largest: removing the annotations did more.

### What was measured

The same three-turn exchange in the 631 pt feed (Playwright, the turn boxes), and characters per 350 pt line:

| Version | Chinese / English | Height of the exchange | Characters per line | File |
|---|---|---|---|---|
| Before (aids on every New word, 65 pt lines, word gaps) | 32 / 20 | 942 | 10 | `rejected/calm-0-before.png` |
| Calm treatment at the old size | 32 / 20 | 671 | 10 | `rejected/calm-scale-32.png` |
| Calm, 28 | 28 / 20 | 607 | 12 | `rejected/calm-scale-28.png` |
| **Calm, 24 (chosen, hand)** | **24 / 19** | **565** | **14** | `calm-scale-24.png` |
| Calm, 21 | 21 / 17 | 481 | 16 | `rejected/calm-scale-21.png` |
| Calm, table | 34 / 26 | 613 for two turns | 10 | `live-16-table.png` |

Removing the aids, bands and word gaps took the exchange from 942 to 671 pt (−29%) at the same type size. Going from 32 to 24 took it to 565 (another −16%). The scale mockups show a five-turn exchange, so the clipping at the top shows how much fits: three turns at 28 and 24, four at 21.

![28](mockups/rejected/calm-scale-28.png) ![24](mockups/calm-scale-24.png) ![21](mockups/rejected/calm-scale-21.png)

### The smallest comfortable Chinese size

Working (iPhone 14: 460 ppi at 3× scale, so 1 pt = 0.166 mm; Han glyphs fill about 0.88 of the em; SF Pro's x-height is about 0.52 em; both ratios are approximations):

- **Baseline.** iOS body text, 17 pt Latin at a 35 cm reading distance, has an x-height of 1.47 mm, 14.4′ of visual angle. That is comfortable reading for Latin.
- **Native Chinese readers** read Han comfortably at the same nominal size (iOS sets Chinese body text in PingFang at 17 pt). A 17 pt Han glyph is 2.48 mm, 24.4′ at 35 cm. Han needs a larger glyph than Latin needs x-height because its strokes are denser: 喝 has seven horizontal strokes in the height where "e" has three features.
- **A beginner** decodes each character's components instead of recognising words in context, so they need more than a native reader. Allowing about a fifth more gives a floor of about **29′**.
- **In the hand.** 29′ is a 2.95 mm glyph at 35 cm, which is 20 pt, and 3.37 mm at 40 cm, which is 23 pt. Typical hand-held reading distance for phones is about 32–36 cm (Bababekova et al., "Font size and viewing distance of handheld smart phones", Optometry and Vision Science, 2011; cited from memory, not re-checked in this run), and the owner holds the phone while also listening, which tends to be a little further.
- **So 24 pt** holds the floor out to about 41 cm. 21 pt meets it only at 35 cm and falls under it at 40 cm. 28 pt is more than needed and fits less.
- **On the table.** The phone's microphone has to be out in the room, so it will often lie on the table half a metre or more away. At 60 cm the floor needs 35 pt; the table size is **34 pt** (matching the earlier digest's figure of 34 pt for table distance). A phone lying flat is also seen at a slant, which shortens glyphs further, so the table size is not generous.
- **English.** 19 pt English in the hand has a 1.64 mm x-height, 16.1′ at 35 cm, above the body-text baseline. At the table, 26 pt at 60 cm is 12.8′, a little under it; acceptable for a line the owner is also hearing.

Chinese stays larger than English (24 against 19) for the density reason above: at those sizes the Han glyph is 3.50 mm and the Latin x-height 1.64 mm.

### The decision

- **Hand: Chinese 24/34, English 19/26.** The smallest size this owner reads comfortably at the distance they hold the phone. It is smaller, as the owner asked, and it is not the reference's 20–22: for a beginner reading Chinese, 21 is at the edge.
- **Table: Chinese 34/46, English 26/33, chosen by the phone.** When the phone lies flat and still for 2 s (Core Motion's gravity vector), the transcript uses the table sizes; when it is picked up, the hand sizes. That is the first principle applied to size: the app knows how the phone is being used. The switch waits for a pause and is one deliberate re-layout (section 8), never while someone speaks.
- **Override: the system Text Size setting** scales both, as section 6 of the design system already says. No in-app size control and no pinch: a pinch would compete with scrolling and with holding a word, and a size setting is the weaker answer the principle warns about.

### Which language leads

- **Order stays the arrival order.** A roommate's Chinese is spoken first, so it is on top, with the English under it. The owner's English is on top of their turn. Putting the later line first would mean reserving space for it, and the reserved space would move text when it filled.
- **Weight, beginner.** For a beginner the English carries the meaning, so it is raised from 20 pt #ABABAB to 19 pt #C6C6C6: close to the Chinese in weight, as in the reference. The Chinese stays larger (24, white) because it is denser and it is what the owner learns from. The English is not made the larger line: the owner already hears it in their ear, so on screen it is the backup, read when the ear missed something.
- **The owner's own English** is quieter (`inkTertiary`): they said it.
- **The hierarchy flips as the owner learns.** When the learning core reports that the owner knows or is practising at least 80% of the words heard at home over the last two weeks, the English under roommate lines steps down to 17/23 #ABABAB and the Chinese leads (`live-17-intermediate`). The step is decided when a conversation starts, never during one.

## 5. Interaction in the chosen design

- **Tap a word**: the word sheet. The feed scrolls with the sheet's rise so the tapped line stays above it.
- **Hold a word (0.35 s)**: its line opens a 27 pt band above it; the peek shows the respelling with pitch lines (marigold if New or Heard, white otherwise), pinyin beside it in Both mode, and the meaning in this sentence. The held word takes a 2 pt white underline. Slide along the line to move the peek word by word (a selection haptic at each). On release the peek stays; a tap elsewhere, a scroll or another hold closes it. Lines above the held line move up by the band; nothing below moves, and the newest line never moves. Long press no longer marks a word Known (the sheet's Mark known does).
- **Tap the English of a turn**: the sentence in the sheet's phrase layout, with its clip, the sound pair and Save phrase.
- **A pause** (1.5 s of silence after a roommate turn with a spotlight): the gloss line arrives under the English.
- **Line breaks**: Chinese breaks between any two characters, never before closing punctuation, so lines run to the margin (each character is its own box, grouped by word).

## 6. Audit of every other screen

For each element: when the owner needs it, and what shows and hides it. Each change is in `DESIGN-SYSTEM.md` and in the named mockups.

| Element | When it is needed | Change | Reason | Mockups |
|---|---|---|---|---|
| Ear status row | When the route changes, when the bud count is a guess, when the split is impossible, in the demo | Shown for 4 s after a route change, and while a guess, a problem or the demo lasts; otherwise empty. Its 32 pt band stays reserved | The owner hears where each language plays; a lit row of labels during every sentence was noise. Reserving the band means nothing moves when it appears | `live-04`, `live-07`, `live-08`; every other Live state has no row |
| Route, one step away | Whenever the owner wonders | First row of the ⋯ menu ("AirPod and iPhone"), opening Settings at the ears | The route must stay reachable once the row is hidden | `live-11` |
| Speaker names | When who said it is not obvious | A roommate's name on their first turn of the conversation, and on every speaker change once two or more roommates have spoken. "You" never | With one roommate, English-first turns are the owner's and everything else is the roommate's | all Live states |
| Learn count badge | When the owner could review | Hidden from the first speech of a conversation; back when paused or after 2 minutes without speech. VoiceOver still reads the count | A review count mid-conversation is a number the owner cannot act on | `live-01` and `live-06` show it; the rest hide it |
| Reply suggestion | After a question to the owner | Unchanged trigger. The lightbulb and the sound pair share one row; the Chinese is 20 pt and plain; how to say it is one respelled line under it, not an aid over each word | The aids over each word clumped the suggestion's Chinese too; the old layout took five rows | `live-10` |
| Sound pair | When a word or line is open | Unchanged: in the sheet, the suggestion and on cards; never on rows | Already shown only where the owner asked about a word | |
| Pitch lines and aids in the transcript | When the owner holds a word, and for the spotlight at a pause | Only there (section 5) | The owner's principle | `live-14`, `live-15` |
| Aids on review cards | When the card teaches a word | The revealed listening card's sentence is plain; its word is the spotlight with its gloss | Same clumping problem in the card's sentence | `learn-04` |
| Aids in the word sheet | The sheet is where the owner asks how a word sounds | Unchanged | | `sheet-01`, `sheet-02` |
| Aids on the session end | It is the reward: the words just learned | Unchanged | | `learn-08` |
| Search result marks | When the owner looks up a word | No accent: every result plain white; a saved word keeps its dots; where it was heard is its fact line. Aids beside results unchanged | A beginner's results are mostly New; a marigold list repeats the rejected screen. The owner searched, so how it sounds is wanted | `search-02` … `search-09` |
| Phrase rows | When scanning saved phrases | The `literally “…”` line moves into the phrase sheet; the row keeps the phrase, its respelling and its meaning | The literal meaning is detail for one phrase, not for scanning a list | `phrases-01` |
| Learn queue count line | Never: "Review 18" and the wall already say it | Removed ("15 words and 3 phrases from this week") | A duplicate (MUI 3) | `learn-01` |
| History search count | Never: the results show it | Removed ("3 lines") | A duplicate (MUI 3) | `history-03` |
| History conversation | When reading back | Same calm transcript as Live, with the glosses as they appeared | One transcript look everywhere | `history-02` |
| Settings: Your ear, Both ears in English | Only with two AirPods | Shown once two AirPods have been connected to Ting | The owner has one AirPod; the rows had nothing to decide | `settings-01` |
| Settings: Reading aid | When choosing a spelling | Three options: Sound it out, Pinyin, Both. "None" removed | It now chooses the spelling, not how much shows; nothing appears unasked except the spotlight's gloss and the suggestion, which exist to show how to say something | `settings-07` |
| Latency readout | When the owner checks speed | Unchanged: Settings › Latency only, never on Live | Already one step away | `settings-06` |
| Text size | Depends on how the phone is used | Hand and table sizes chosen by the phone (section 4) | The principle applied to size | `live-16` |

## 7. What the builders must change

The spacing values here (`turnGap` 24, the gloss 8 under the English, the owner's gap 2) are superseded by section 10.13.

### Tokens (`src/theme/tokens.ts`)

| Token | Now | Change to |
|---|---|---|
| `zh.live` | 32 / 40 | 24 / 34 |
| `zh.liveTable` | none | 34 / 46 |
| `zh.suggestion` | 24 / 32 | 20 / 28 |
| `en.translation` | 20 / 26 | 19 / 26 |
| `en.translationStep` | none | 17 / 23 (intermediate stage, roommate English) |
| `en.translationTable` | none | 26 / 33; step 24 / 31 |
| `gloss` | none | `zh` 17 / 22 `ink`; `aid` 15 / 20 `inkSecondary`; `meaning` 15 / 20 `inkTertiary`; table 24 / 29 and 20 / 25; 8 under the English, 10 between parts |
| `readingAid.band` | reserved over every line by mode | no transcript band; add `readingAid.peekBand: 27` |
| `size.wordGap` | 6 | 0 in the transcript (keep 6 only if another caller needs it) |
| `size.turnGap` | 28 | 24; table 32 |
| `size.translationGap` | 6 | 4 (roommate turn, Chinese to English); owner turn English to Chinese 2 |
| `wordMark` | New and Heard in `accent` | `new`, `heard`, `known` all `ink`; add `spotlight: { ink: accent }`; `practising` keeps the dotted underline (first appearance only) |
| `color.inkSecondary` use | meanings | also roommate English at the beginner stage |

### Kit transcript component (`src/ui/transcript/`)

- `types.ts`: `LineWord` gains `spotlight: boolean`, `meaning?: string` (meaning in this sentence, for the peek) and `dots: boolean` (practising and first in the conversation; computed by the learning core or the turn). `TranscriptLineData` gains `gloss?: { wordId: string; meaning: string }`, shown once `glossVisible` is set at the pause, and `stage: 'beginner' | 'reading'` for the English step.
- `Word.tsx`: render one box per character with one `Text`; trailing punctuation in the last character's box. Remove the reading-aid band, `AidStack`, the width lock (`lockKey`, `nextLock`, `lockedMinWidth`, `planWordBox`) and the long press that marks Known. Ink from `spotlight`, `dots` and `isPartial` only. Keep the arrival motion per word.
- `layout.ts`: `wordAppearance` reduces to spotlight / dots / plain / partial. The pitch-line geometry stays (the peek, gloss, sheet and rows use it).
- `TranscriptLine.tsx`: one tap recognizer (character under the finger → its word → `onWordPress`) and one long-press recognizer with `minimumPressDuration` 0.35 that tracks the finger along the line and reports the word under it (`onPeek(word | null)`), with a selection haptic on each change of word. The line owns the peek band: 27 pt above the held line only, opened and closed with the motion in section 8.
- `ReadingAid.tsx`: add the peek layout (respelling with pitch lines coloured by the word's state, pinyin beside it in Both mode, meaning) and the one-line respelling used by the gloss and the suggestion.
- `TranscriptTurn.tsx`: English ink and size by role and stage (roommate beginner `inkSecondary` 19; roommate reading stage `inkTranslation` 17; owner `inkTertiary` 19); tapping the English calls `onSentencePress`; the gloss row after the English; the speaker-name rule (first roommate turn; every change once two or more roommates have spoken; never "You").
- `Suggestion.tsx`: the new layout (section 6; `live-10`).

### Live screen (`src/screens/live/`)

- Ear row: visible only for 4 s after a route change, while the bud count is a guess, while the split is impossible, and in the demo; the 32 pt band always reserved.
- ⋯ menu: first row is the route, opening Settings at the ears.
- Learn badge: hidden from the first speech of a conversation; shown when paused or after 2 minutes without speech.
- Hand and table sizes: needs a "lying flat and still" signal from `Modules/MotionKit` (Core Motion gravity; not in NitroUI 0.4.0). Apply the change only when nobody has spoken for 1.5 s.
- Sheet: when it opens from a word, scroll the feed with the sheet's rise so the tapped line stays above it.
- Sentence sheet from a tap on the English (the phrase layout, with the turn's clip and Save phrase).
- History's conversation screen uses the same components and rules.

### Settings

- Reading aid: three options (Sound it out, Pinyin, Both). A stored `none` reads as Sound it out.
- Your ear and Both ears in English: shown once two AirPods have been connected to Ting.

### Learning core (inputs the UI needs)

- `spotlightFor(turn)`: the rule in section 3, run at each sentence end; returns a word id or none.
- The meaning of each word in its sentence (for the peek and the gloss).
- First appearance of a practising word within a conversation.
- `readingStage()`: the share of words heard at home over the last two weeks that are Known or Practising; at 80% or more, `reading`.

## 8. Motion (for the motion owner; `docs/MOTION.md` is theirs and was not edited)

How each reveal arrives and leaves, in the existing language (light resolving out of black, nothing bounces), and what must be added.

| Reveal | Arrives | Leaves | Uses | Must add |
|---|---|---|---|---|
| Spotlight colour | cross-fades in place to `accent` when the sentence ends | n/a (it stays) | `mark` (360 ms, `settle`) | nothing |
| Practising dots | draw in left to right when the word turns final | n/a | `underline` (420 ms) | nothing |
| Gloss line at a pause | comes into focus under the English; then its pitch lines wipe in | n/a (stays with the turn) | a new step; the feed's upward move is the existing "at once" scroll | **`gloss`**: opacity 0, blur 6 → sharp, 420 ms, `resolve`. Consider a **`feedSettle`** (`glide`, 300 ms) for the feed's move when content is added during silence (gloss, suggestion), since nobody is reading moving text then |
| Peek opening on hold | the band opens (lines above glide up together); then the respelling resolves and its pitch lines wipe; selection haptic | content defocuses, then the band closes | `aid` (280 ms, delay 60), `pitch`, `aidLeave` (300 ms) | **`peekBand`**: band height 0 → 27, 260 ms, `glide`; closing 220 ms, `depart`. **`peekMove`**: sliding to the next word, the peek's content refocuses in place (`revise`) while it glides to the new word (180 ms, `glide`) |
| Ear row | comes into focus in its reserved band | defocuses after 4 s | `snackbar` (blur 6, 320 ms); `leave` (220 ms) | nothing |
| Learn badge | refocuses in | defocuses | `stateChange`; `leave` | nothing |
| Hand ↔ table size | at a pause, the feed defocuses, re-lays out at the new size with the newest line anchored at the bottom, then resolves | n/a | | **`rescale`**: out to blur 6 at 35% opacity over 180 ms (`depart`), in over 360 ms (`resolve`) |
| Sheet from a word | the feed scrolls with the sheet's rise so the tapped line stays visible | the feed stays where it is | `sheet` (440 ms, `glide`) | the feed scroll on the same curve and timing as the sheet |
| Reply suggestion | unchanged | unchanged | `suggestion` | nothing |

Reduce Motion: every new step becomes an opacity change of at most 200 ms; the band opens and closes in one frame; the rescale is a 200 ms cross-fade.

## 9. What is not verified

- The mockups are HTML rendered in WebKit, not the NitroUI app. The per-character layout, the hold-and-slide gesture and the table detection have not been built or run.
- The legibility floor (29′) is a derived estimate from the reasoning in section 4, not a measurement with the owner. The right check is the owner reading `live-14` on the iPhone at arm's length and on the table.
- Tap precision at 24 pt (a single character is 24 pt wide) is unmeasured; section 16 of the design system lists it as a risk.

## 10. Chunks

Owner, 2026-12-07, looking at `live-14`: "theres like no seperation, I think it would be easier to seperate small chunks rather than on big blob of text". Then, for the same screen: "also because theres going to be screen overflows i want it to blur/fade on the top and bottom where text overflows so that vision is concentrated in the important text in the center and the buttons at the bottom", and "also I think having some form of showing only one block of text at a time but still being able to scroll to read previous messages, but idk how that would look without it looking weird and being hard to use".

Everything in sections 1–8 still holds: true black, plain evenly set Chinese at 24 (34 on the table), one spotlight word per roommate turn, its gloss at the pause, hold a word for its peek, no boxes, nothing moving once it is on screen. This section changes the structure of a turn, where the newest text sits, and how the transcript meets the screen edges.

![Before](mockups/rejected/chunks-0-before.png) ![While speaking](mockups/live-03-speaking.png) ![At a pause](mockups/live-14-pause.png) ![Back-and-forth](mockups/live-18-back-and-forth.png)

### 10.1 What was wrong

On `rejected/chunks-0-before.png` (the owner's screenshot) one turn is four lines of Chinese followed by three lines of English. The eye has to match "快过期了" to "It's about to expire" two blocks apart. Measured ink gaps in that render (`checks/chunks-measure.json`, `chunks-0-before`): wrapped lines 8.5–12 pt apart, Chinese to English 15.5, English to the gloss 21, one turn to the next 31.5–33. The gloss sits about as far from its own turn as from the next one, and a turn break is only twice a line break, so at a glance the screen is one column of text. The owner's turn ("Sure, I'd love some…") sits 31.5 under Lin's gloss and reads as part of the same block.

### 10.2 The structure

A turn is a run of **chunks**. A chunk is one sentence, or one clause of a long sentence, with its translation directly under it.

- **Roommate chunk, a tight pair:** the Chinese (24, **semibold**), 2, its English (**17**/23, regular, lighter). The Chinese carries the weight; the English sits right under it, smaller and lighter (10.15). The spotlight's gloss, when it has arrived, sits 4 under the English of the chunk that holds the spotlight word, inside that chunk.
- **Owner chunk:** the owner's English, 2, the Chinese Ting said for them. The owner's whole turn sits on a 32 pt inset in quieter ink (English `inkTertiary`, Chinese `inkSecondary`). No label: the inset and the tone say "you", and the order (English first) says it again.
- **Speaker line:** one small quiet line (`en.meta`, `inkTertiary`) above a turn's first chunk, only when the speaker changes in a way that is not obvious: a roommate's first turn, and every change once two or more roommates have spoken. It holds the name and, only where a conversation starts or resumes after 5 minutes of quiet, the 12-hour time ("Lin · 9:40 PM", `live-19`). Never per chunk, never for the owner.
- **Three distances**, each clearly larger than the one before, on the 4 pt grid:

| Between | Hand | Table | Measured ink gap, hand (`checks/chunks-measure.json`) |
|---|---|---|---|
| Wrapped lines of one chunk | line boxes touch (Chinese 24/34, English 17/23) | 34/46, 24/31 | 9.5–11 |
| A chunk's Chinese and its English (either order) | 2 | 2 | 10.5–12.5 |
| A chunk's English and its gloss | 4 | 4 | 16.5 |
| Two chunks of one speaker | 20 | 28 | 28–28.5 |
| Two turns | 40 | 56 | 47.5–51.5 |

The ratio of the visible gaps is about 1 : 2.4 : 4.3 (it was 1 : 1.7 : 3.4 before the pairs were tightened and weighted). In the squint captures (`checks/live-14-pause-squint.png`, `checks/live-18-back-and-forth-squint.png`) every turn and every chunk is a separate shape, and the owner's turns are the indented, dimmer shapes.

### 10.3 The chunking rule

It runs in the learning core on the live recogniser text of each turn. A **word** is a segmenter word (CC-CEDICT longest match) with its trailing punctuation. `n` counts the open chunk's Han characters, punctuation excluded. `CPL` is characters per line: the column width divided by the Chinese size, 14 in the hand (350 / 24) and 10 on the table (350 / 34).

| Constant | Value | Why |
|---|---|---|
| `MIN` | 4 characters | A shorter sentence (对。好的。嗯。谢谢！) is an interjection; it joins the sentence after it instead of standing as a sliver |
| `CLAUSE_MIN` | 8 characters | A clause shorter than this is not a unit on its own (如果没人要，) |
| `MAX` | 2 × `CPL`: 28 hand, 20 table | Two lines of Chinese is the most that reads at a glance with its English under it |

After each **final** word `w` of the open chunk, close the chunk if the first of these applies:

1. **Sentence end:** `w` carries 。？！；… (or ? ! ;) and `n ≥ MIN`.
2. **Clause end:** `w` carries ，、：(or , :) and `n ≥ CLAUSE_MIN`.
3. **Pause, when punctuation is missing:** no new word for 450 ms after `w` (and the input level is under the speech threshold) and `n ≥ MIN`. 1.5 s of silence ends the turn, which closes the chunk anyway.
4. **Sentence-final particle, when punctuation is missing:** `w` is 吗 呢 吧 啊 呀 嘛 啦, the next word starts 250 ms or more after it, and `n ≥ MIN`.
5. **Length:** the next word would take `n` past `MAX`. Close before it. Never split a word.

At the end of the turn, close whatever is open, however short. A chunk never closes on a word that is not final: with Gemini's input transcription, text is appended rather than revised, so a word is final once the next text arrives or 300 ms pass.

`build.mjs` implements rules 1, 2 and 5 (`chunkStarts`) and refuses to render a mockup whose chunk breaks differ from the rule, so every chunk in the mockups is the rule's output. On Lin's paragraph it gives four chunks: 冰箱里的牛奶是谁的？ / 快过期了。 / 如果没人要，我明天就扔了。 / 你要是喝的话，今天晚上喝完吧。 On 我做了红烧肉，做多了，你要不要吃一点？ it closes at the second comma (9 characters) and gives two.

**Owner turns** are chunked on the English the owner said, with the same rules in words: sentence end with at least 3 words, clause end with at least 12, the 450 ms pause with at least 3, at most two English lines (about 80 characters).

**Closed means frozen.** A closed chunk's text, line breaks and characters never change on screen.

- A chunk's closing punctuation **hangs** past its last character into the margin, so it never wraps onto a line by itself and never pulls its character down with it (`live-17`: 吧。 ends the line). Hanging punctuation is at most one em; the 20 pt margin takes it.
- Punctuation that arrives late for the last word of a closed chunk is drawn there, hanging, so it moves nothing. Late punctuation anywhere else inside a closed chunk, and any later correction of closed text, is stored and shown in History, never live.

### 10.4 Aligning the English chunk by chunk

The translation arrives as its own text stream, a little behind the speech, with sentence breaks that need not match the Chinese ones. The rule is monotonic and time-gated: English always goes under the chunk it is translating at that moment, in order, and never jumps ahead of the Chinese it translates.

- Each chunk keeps its source span `[s0, s1]`: the arrival times of its first and last words.
- `L` is the translation lag: the running median, over the last 20 s, of how far the translated audio runs behind the speaker (the latency log already measures it). It starts at 1.0 s.
- English words are written to the **target chunk**, starting at the turn's first chunk.
- **Advance** the target to the next chunk at an English boundary (. ? ! ; : , or a dash) when the target chunk is closed and the boundary's source time `a − L` (`a` = its arrival time) is at or after `s1 − 150 ms`.
- **Force** an advance at the next space if the target chunk is closed and `a − L > s1 + 1.2 s` with no boundary, so a run-on English sentence never collects a second chunk's translation.
- Advance one chunk at a time; never skip one.

What it does with mismatched boundaries:

| Case | Result |
|---|---|
| One Chinese chunk, two English sentences | The first English sentence ends before `s1`, so the gate holds; both sit under the chunk |
| A long Chinese sentence split into two clause chunks, one English sentence | The English advances at its comma when the comma's source time passes the first clause; with no comma, at a space 1.2 s past it |
| The English reorders clauses across two chunks | Each English piece sits under the chunk being translated when it arrived. The tap on the English opens the whole sentence in the sheet, so meaning is never lost |
| A chunk gets no English at all by the time the translation ends (an interjection the translator dropped) | Its reserved line (10.5) is removed at the pause, a layout change the pause allows |

Owner turns use the same rule with the roles swapped: the Chinese Ting says for the owner aligns under the owner's English chunks.

### 10.5 While someone is speaking

- **The open chunk.** Final words are white; the not-yet-final tail is `inkTertiary` (unchanged). Its English streams in under it as it arrives, with its tail in `inkQuiet`.
- **Closing.** When a chunk closes, the next chunk begins below that chunk's English, 20 lower. If none of the closed chunk's English has arrived yet, **one English line (23, 31 on the table) is reserved** under it first.
- **Why reserve one line, and not wait.** Waiting for the English before starting the next chunk would hold the Chinese back by the translation lag (0.6–1.2 s) and hide that the person is still talking. That breaks principle 9 (no delay on text). Reserving the English's full height is impossible, because nobody knows it yet. Every chunk gets at least one English word under the never-skip rule, so the one reserved line is never wrong, and in the common case (English one line long) nothing moves at all. When English runs to a second line after the next chunk has begun, it grows in place: the anchor (10.7) is the newest chunk's top, so the older text above moves up together by one line, the ordinary move of a growing feed. Nothing below it moves and nothing re-breaks.
- **Guarantee.** A closed chunk's Chinese never changes or re-breaks. Its English can still be finishing, and only in the chunk just before the newest one. Positions only ever change all together (the whole column moving), never one line against its neighbours.

`live-03-speaking`: chunk 3's English is still arriving ("If nobody wants it, I'll throw it out" + "tomorrow." in quiet ink) while chunk 4 has begun underneath, with no English yet.

### 10.6 The spotlight, the gloss and the hold with chunks

- **Spotlight:** unchanged. At most one per roommate turn, chosen when the turn's first sentence ends.
- **Gloss:** inside the chunk that holds the spotlight, 4 under its English (it was 8 under the whole turn). At 8 it sat 21 pt under its English and 24 above the next chunk, so it belonged to neither; at 4 it is 16.5 under its English and 28 above the next chunk (measured). It still arrives at the first pause. If that chunk is above the newest one, the text above it moves up by the gloss's height (the pause allows layout changes).
- **Holding a word:** unchanged gesture. The peek band (27) opens above the held line, inside its chunk. While a word is held, the held line is the anchor: lines above move up by 27 and nothing below moves. A held word's chunk shows at full ink while its peek is open, even if it had receded (10.8).
- **Taps:** a tap on any word opens the sheet, and a tap on a chunk's English opens that sentence. Both work on every chunk at every distance, receded or not, without scrolling first.

### 10.7 Where the eye rests

Owner: "vision is concentrated in the important text in the center and the buttons at the bottom".

- **The rest line.** While Live follows the conversation, the newest chunk's **top** is held on the rest line: 232 pt above the bottom of the transcript area (272 on the table), and never above its middle. On an iPhone 14 held in the hand that is 399 pt into the 631 pt area (63%), y = 486 on the screen, just under the centre. The 232 pt below it hold the tallest chunk that can grow while someone speaks (two Chinese lines, three English lines, 139 pt) and its gloss with room to spare, so **the chunk being spoken never moves while it grows**. Older chunks sit above it and recede into the soft top edge.
- **A new chunk.** When the next chunk opens, the whole column glides up so the new chunk's top lands on the rest line (300 ms, `glide`). That is one calm move per chunk, where the old bottom-anchored feed moved on every wrapped line.
- **A short conversation** starts at the top of the area and runs down. Nothing moves and no edge is soft until the newest chunk would pass the rest line (`live-19-short`).
- **Something after the newest chunk** (the reply suggestion) is always shown whole: the column moves up just enough to show it (`live-10`).
- **Scrolling back** releases the rest line. New text appends below without moving the view, and "Latest" appears (10.9).
- **Cost.** Holding the rest line leaves the space under the newest chunk empty, so less conversation is on screen at once (10.12). That is the point of the request. If it proves too little, the one value to change is the rest line's distance from the bottom.

### 10.8 The focus transcript

The owner's idea: "showing only one block of text at a time but still being able to scroll to read previous messages". Two layouts were mocked on the same conversation in the same four moments. Both use the chunks, the rest line and the soft edges; they differ only in whether earlier chunks recede.

| Moment | Focus transcript (chosen) | Plain chunked list |
|---|---|---|
| Someone speaking | `live-03-speaking` | `rejected/chunks-plain-1-speaking` |
| A pause | `live-14-pause` | `rejected/chunks-plain-2-pause` |
| Scrolling back (everything in focus) | `live-12-scrolled-back` | `rejected/chunks-plain-3-scrolling` (identical by design) |
| Just after returning to live | `live-20-returned` | `rejected/chunks-plain-4-returned` |

At this pause the two look almost the same, because the turn in focus fills the clear part of the screen; they differ while someone speaks (`live-03` against `chunks-plain-1`) and just after a return (`live-20` against `chunks-plain-4`).

**What the focus transcript does:**

- **In focus** is the newest chunk while someone speaks. At a pause (1.5 s), it widens to the last roommate turn and everything after it, so the owner reads back the whole thing just said, with their own reply. While the owner is scrolling, everything is in focus.
- **Two tones: being said, and said** (10.15). Every chunk before the focus takes the "said" tone, one step down the ink ladder; there is no further fading with distance. A first draft stepped two tones by distance (`said` 2 by distance); two tones are calmer, because only the chunk leaving the focus changes, and every earlier chunk stays at 12.3:1. There is **no blur on said text**: softness comes only from the top edge, where text leaves the screen anyway. Blurring text the owner may glance back at would make it unreadable smudge, which the owner named as the risk.

| | Roommate Chinese (semibold) | Roommate English (beginner) | Owner English / Chinese |
|---|---|---|---|
| Being said (the focus) | `ink` #FFF, 21:1 | `inkSecondary` #C6C6C6, 12.3:1 | `inkTertiary` 6.7:1 / `inkSecondary` 12.3:1 |
| Not yet final (the focus chunk's tail) | `inkTertiary` #919191, 6.7:1 | tail `inkQuiet` 4.7:1 | the same |
| Said (every earlier chunk) | `inkSecondary`, 12.3:1 | `inkTranslation` #ABABAB, 9.1:1 | `inkQuiet` 4.7:1 / `inkTranslation` 9.1:1 |

  "Said" is the lighter grey and "not yet final" the darker one, so the three states never share a tone: the first try put "said" at #ABABAB, and in `live-03` the forming words (#919191) read as already said; at #C6C6C6 they separate (1.85:1 between them, 1.71:1 between said and white). The intermediate learner's English starts one step lower (`inkTranslation`) and steps the same way. Nothing goes under 4.5:1. The spotlight keeps its marigold in said text because it is what colour is for. The gloss takes its chunk's tone.
- **How many earlier chunks show** follows from the space, not a count: at hand size about three earlier chunks sit crisp above the focus, and a fourth dissolves into the top edge (measured: four crisp chunks in `live-03`, `live-14`, `live-20`). On the table, one or two. A longer readable trail would push the focus back down to the bottom, which the owner asked to avoid.
- **Quick back-and-forth** (`live-18`): each new chunk takes the focus as it begins, and the previous speaker's last chunk takes the said tone (12.3:1, so the question stays readable while the owner reads the answer). Each step is a 360 ms cross-fade in place (`mark`). If another chunk begins before a step finishes, the step retargets from where it is and never stacks. When two people talk over each other, both newest chunks are in focus.
- **Scrolling.** When a touch on the transcript moves more than 10 pt (a scroll, not a tap or hold), every chunk comes to full ink over 200 ms (`settle`) and the rest line lets go. The history then reads as an ordinary transcript (`live-12`).
- **Returning to live,** without ever yanking the view:
  - **"Latest"** (shown while the newest chunk is off screen) glides the newest chunk to the rest line (440 ms, `glide`), then the earlier chunks recede (360 ms).
  - **On its own**, only when the owner has let go, momentum has stopped, the newest chunk is on screen, and no touch has come for 3 s. Then the same glide (usually a few points) and recession follow.
  - **Never** while a finger is down, while the view is still moving, or when the newest chunk is off screen. If the owner scrolled back past it, the view stays until they tap "Latest" or scroll down to it themselves.
- **Reduce Motion:** the recession and the return to full ink are 200 ms opacity cross-fades. The glide to the rest line becomes a 200 ms cross-fade of the whole column (out where it was, in where it rests). Text arriving appears whole (unchanged).
- **Table size:** the same two tones; said text is at 12.3:1, which matters more at 60 cm.
- **History:** no recession. A saved conversation is read, not followed, so every chunk is at full ink, with the soft edges.

**Rubric.** Scored 1–5. The owner's three criteria (one block at a time; does not look odd; easy to use) count double.

| # | Criterion | Focus transcript | Plain chunked list |
|---|---|---|---|
| F1 ×2 | One block holds the eye; the rest is still there (owner's request) | 5: the chunk being spoken is the only full-white block (`live-03`); at a pause, the turn just said | 2: the rest line and the edges centre it, but every chunk is equally white, so several blocks compete (`chunks-plain-1`) |
| F2 ×2 | Does not look odd (owner's worry) | 4: a known pattern (live lyrics), held to ink steps with no blur on readable text; one small cross-fade per chunk | 5: an ordinary transcript |
| F3 ×2 | Easy to use (owner's worry) | 5: no mode to enter or leave; every tap and hold works on receded chunks; scrolling shows everything; nothing yanks | 5 |
| F4 | Earlier text readable at a glance | 5: all said Chinese 12.3:1, its English 9.1:1 | 5 |
| F5 | Nothing moves under the reader | 4: text never moves against its neighbours; one chunk changes tone per new chunk | 5 |
| F6 | How much is readable on screen | 3: four crisp chunks | 3: the same (the rest line, not the recession, sets it) |
| F7 | Build cost | 4: a said flag per chunk, one timer | 5 |
| **Total** | | **44** | **42** |

**Choice: the focus transcript, by a narrow margin, decided by F1.** The owner asked for exactly what it adds, and it adds it without the two failures they feared. The plain list is the same component with recession set to zero, so switching is one token (`said: 0`).

**Switch to the plain list if** on the phone (a) the ink steps read as flicker in a fast back-and-forth, (b) the owner finds the previous chunk harder to re-read, or (c) they say it looks odd. Any one is enough.

### 10.9 Soft edges

Where a scrolling area has content beyond an edge, that content goes out of focus and into the black over a short band instead of being cut by a hard line. An edge exists only where there is more content beyond it (principle 1). On the Live screen at rest only the top edge is soft (older chunks above, nothing under the newest). Scrolled back, both are. In a short conversation, neither is (`live-19-short`).

| | Top band | Bottom band |
|---|---|---|
| Hand size, and every other scrolling screen | 56 pt | 40 pt |
| Table size | 72 pt | 48 pt |

**Falloff**, with `t` = distance into the band from the edge, 0 at the edge and 1 where the band ends:

- **Opacity:** content alpha = smoothstep(t) = 3t² − 2t³ (0 at the edge, 0.16 at a quarter, 0.5 halfway, 0.84 at three quarters, 1 at the end). No hard start, no hard end.
- **Blur:** radius = 8 × (1 − t)² pt: 8 at the edge, 4.5 a quarter in, 2 halfway, 0.5 at three quarters, 0 at the end. Most of the defocus sits where the text is already faint, so the first readable line under the band is sharp.
- **Strength follows the overflow:** an edge's strength is `min(1, overflow / band)`, where overflow is how far the content runs past that edge. As content starts to slide under an edge, the edge grows in with it, so it never pops. When content appears or goes at once (a conversation cleared), the strength changes over 200 ms.

**Where it meets the rest of the screen:**

- The band lies **inside** the scrolling area, along its edge. Everything outside the area is untouched: the status bar, the ear row, the header, the bottom bar, "Latest", the route-problem block, the sheet's handle and pill. They are siblings of the scroll view, so they stay crisp and are never dimmed or blurred.
- **Top, Live:** the transcript area starts 8 under the 32 pt ear band, so text has fully faded into black 8 pt before the ear row and 40 pt before the status bar. The ear row, when shown, sits on clean black.
- **Bottom, Live:** the area ends 16 above the bar (44 above "Latest" while scrolled back), so the controls sit on clean black under the band.
- **Lists:** the top band starts under the header row, and the bottom band ends at the bottom safe area, above the home indicator.

**One shared component, `SoftEdgeScroll`,** is used by every scrolling area: the Live transcript, History (days and a conversation), Phrases, Search results, Learn's queue when it scrolls, every Settings page, and the word sheet when its content scrolls. Mocked: `live-14` (top), `live-12-scrolled-back` (both), `live-19-short` (none), `phrases-01-list` (bottom), `history-02-conversation` (bottom).

**How to build it** (NitroUI 0.4.0 plus `Modules/MotionKit`):

- **Opacity:** NitroUI's `MaskedView` around the scroll view, with a mask of two gradient bands (alpha ramps on the smoothstep curve) at the edges. The band strengths are two values the mask reads.
- **Blur:** a progressive blur needs native work: a new MotionKit view, `SoftEdges`, laid over the scroll view's edges. On iOS: four `CABackdropLayer` strips per edge, blur radii 8, 4.5, 2, 0.5, each with a soft linear mask so they blend into one ramp (the mockups use six; four is indistinguishable at these radii). If the private `variableBlur` filter is available it can replace the strips with one layer and a gradient mask image. On Android 12+: `RenderEffect` blur strips.
- **No per-frame JavaScript.** `SoftEdges` observes the scroll view's content offset natively (KVO on `contentOffset` on iOS, an `OnScrollChangeListener` on Android) and sets both edges' strengths on the render path. React renders the component once.
- **Fallback, fade only:** when the backdrop blur is unavailable (the private class is missing, Android under 12), when Reduce Transparency is on, or in Low Power Mode, the edges keep the opacity ramp and drop the blur.
- **Reduce Motion:** the edges stay. They are not motion, and they still say "there is more". Only the 200 ms strength change becomes instant.

### 10.10 Rejected structures

| Structure | File | Why it lost |
|---|---|---|
| **Spacing only:** keep paragraphs; widen the turn gap to 40; inset the owner | `rejected/chunks-A-spacing-only.png` | Turns separate, but the matching problem stays: four lines of Chinese, then three of English, with the eye counting sentences to pair them. It fixes half of what the owner said |
| **Chat sides:** chunks, with the owner's turns right-aligned like a messaging app | `rejected/chunks-B-chat-sides.png` | Right-aligned Chinese has a ragged left edge, so every owner line starts at a new x; it splits the screen into two reading axes (section 7 of the design system: one axis per screen); it borrows a messaging look the app is not (nothing here was typed or sent); the peek and the hanging punctuation would need mirrored geometry. The inset does the same job on one axis |
| **Uniform gaps:** chunks with one distance for everything | not mocked | Considered and dropped on paper: with chunks and turns at the same distance, turns stop being countable, which is the owner's complaint again |
| **Plain chunked list** | `rejected/chunks-plain-*` | 10.8: close second; it is the fallback |

### 10.11 Motion the motion owner must add (`docs/MOTION.md` was not edited)

| Moment | Look | Uses or adds |
|---|---|---|
| A new chunk: the column glides so it rests on the rest line | the whole column translates; no text moves against another | **`chunkAdvance`**: 300 ms, `glide`. Reduce Motion: instant |
| A chunk leaves the focus (takes the said tone) | cross-fade of ink in place | `mark` (360 ms, `settle`). Reduce Motion: 200 ms |
| Scroll starts: everything to full ink | cross-fade | **`focusAll`**: 200 ms, `settle` |
| Return to live (Latest, or 3 s idle with the newest chunk on screen) | glide, then recede | `sheet` curve (440 ms, `glide`), then `mark`. Reduce Motion: 200 ms cross-fade of the column |
| An edge's strength when content appears or goes at once | opacity of the mask band and blur strips | 200 ms (`softEdge.fade`), `settle` |
| The reserved English line filling | English words arrive as now (`translation`) | nothing new |

### 10.12 Measured: how much fits

The same five-turn exchange (`SCALE_TURNS` in `build.mjs`) in the 631 pt Live area, counted from the rendered pages (Playwright WebKit; `checks/chunks-measure.json`; the `fit-*` captures are in `checks/`):

| Layout | Whole turns on screen | Chunks whole / clear of the edge | Height of the whole exchange |
|---|---|---|---|
| Before: paragraphs, bottom-anchored (`fit-hand-before`) | 3 (8 sentences) | none | 807 |
| Chunks, bottom-anchored, no rest line (`fit-hand-chunks-bottom`) | 2 | 6 / 6 | 1019 |
| **Chosen: chunks, rest line, soft edges (`fit-hand-chunks-focus`)** | 1 and parts of 2 more | 5 / 4 | 1019 |
| Table, before (`fit-table-before`) | 2 | none | 1268 |
| Table, chosen (`fit-table-chunks-focus`) | 0 and parts | 3 / 2 | 1505 |
| Quick back-and-forth (`live-18`) | 5 | 5 / 4 | 675 for 7 turns |

- **Chunking makes the exchange 26% taller** (807 to 1019): the English now breaks with each chunk and each chunk has its own gap. The 17 pt English (from 19) won back part of it; the first chunked draft was 1087.
- **The rest line shows about half as much text** in the hand: four clear chunks against eight sentences. That is the cost of holding the chunk being spoken near the centre with room to grow, and it is what the owner asked for ("one block of text at a time"). Everything else is one scroll away, at full ink. If more history at a glance turns out to matter more, lower the rest line (`rest.fromBottom` 232 → 184 adds about one chunk) before giving up the structure.

### 10.13 What the builders must change

**Tokens (`src/theme/tokens.ts`; the placeholders another unit added are named here):**

| Token | Placeholder now | Set to |
|---|---|---|
| `size.chunk.inner` | 4 | **2** (Chinese to English in a roommate chunk) |
| `size.chunk.ownerInner` | 2 | 2 (owner English to Chinese) |
| `size.chunk.between` / `betweenTable` | 14 / 20 | **20 / 28** |
| `zh.live`, `zh.liveTable` weight | regular | **semibold** in the transcript (the word sheet, rows and cards stay as they are) |
| `en.translation` / `translationTable` | 19/26 / 26/33 | **17/23 / 24/31** in the transcript; the intermediate stage changes tone only (`inkTranslation`), so `translationStep` and `translationTableStep` go |
| `size.turnGap` / `turnGapTable` | 24 / 32 | **40 / 56** |
| `size.chunk.ownerInset` | none | **32** (hand and table) |
| `gloss.gap` | 8 | **4** (under its chunk's English) |
| `softEdge.top` / `bottom` | 56 / 40 | 56 / 40; add `topTable: 72`, `bottomTable: 48` |
| `softEdge.blur` | [6, 3, 1.5] | **[8, 4.5, 2, 0.5]**, edge first, four equal strips; ramp `8·(1−t)²` |
| `softEdge.opacity` | none | `'smoothstep'` (alpha 3t² − 2t³) |
| `softEdge.fade` | 0.2 | 0.2 |
| `transcript.restAt` | 1 | replace with `rest: { fromBottom: 232, fromBottomTable: 272, minFraction: 0.5 }` (0.63 on an iPhone 14 in the hand) |
| `transcript.said` | none | `{ step: 1, ladder: ['ink', 'inkSecondary', 'inkTranslation', 'inkTertiary', 'inkQuiet'] }`: every chunk before the focus is one step down; `step: 0` is the plain list |
| `transcript.speakerTimeAfter` | none | 300 (s of quiet after which the speaker line carries the time again) |
| `transcript.returnAfter` | none | 3 (s) |
| `chunk` rule constants | none | `{ min: 4, clauseMin: 8, linesMax: 2, pauseMs: 450, particleGapMs: 250, finalAfterMs: 300 }` |
| `align` | none | `{ gateMs: 150, forceMs: 1200, lagInitial: 1.0, lagWindow: 20 }` |

**Learning core:**

- `chunker(turn)`: the rule in 10.3, incremental: it takes each word (final flag, punctuation, arrival time) and returns chunk boundaries as they happen; closed boundaries never change. One for Chinese (roommate turns), one in words for English (owner turns). Unit tests with the mockup sentences, unpunctuated input (pause and particle fallbacks), a 40-character run with no breaks (length cap), and late punctuation.
- `aligner(turn)`: the rule in 10.4. It assigns each translation word to a chunk and reports "reserve a line" on a closed chunk that has no English yet. It needs the lag `L` from the latency log. Unit tests: one-to-two, two-to-one, run-on, dropped interjection.
- Spotlight unchanged; it reports the chunk that holds the spotlight word, for the gloss.

**Kit (`src/ui/`):**

- New `SoftEdgeScroll` (10.9): the shared scroll area with the two edges. Every scrolling screen moves to it.
- `MotionKit`: new native `SoftEdges` view (progressive blur strips plus the strengths driven natively from the scroll offset); the fade-only fallback.
- `transcript/TranscriptTurn.tsx` becomes a list of `TranscriptChunk`s: Chinese, the inner gap, English (with a one-line `minHeight` while reserved), the gloss when its chunk holds the spotlight. Owner turns: English first, 32 inset, owner inks. The speaker name once at the head.
- `TranscriptChunk` takes `said: boolean` and maps it to inks through the ladder (`said.step`); the spotlight stays `accent`; a held chunk shows as being said. The Chinese is semibold, the English 17/23.
- The speaker line: name, and the 12-hour time (`formatClock`) only at a conversation's first turn or after `speakerTimeAfter` of quiet.
- `Word.tsx`: the closing punctuation of a chunk hangs (drawn outside the last character's box; the box keeps the character's width).
- Transcript feed: anchor logic. Rest mode holds the newest chunk's top on the rest line, gliding at each new chunk (anchor = newest chunk top; growth above moves older content up; growth inside extends down; a short conversation starts at the top; a tail is shown whole). Hold mode anchors on the held line. Scroll mode releases the anchor, sets every chunk to distance 0, and shows "Latest" while the newest chunk is off screen. The return rule in 10.8 uses one 3 s timer that starts only when the touch has ended, momentum has stopped and the newest chunk is on screen.
- History's conversation screen: the same components with `said.step` 0 and from-the-top placement.

**Screens:** Live, History (days and a conversation), Phrases, Search, Learn's queue, Settings pages and the word sheet's scrolling content all use `SoftEdgeScroll`. No other screen layout changes.

### 10.14 What is not verified

- Everything here is HTML mockups rendered in WebKit. The chunker, the aligner, the rest-line anchoring, the recession and `SoftEdges` have not been built or run.
- The aligner's thresholds (150 ms gate, 1.2 s force) are reasoned from a translation lag of 0.6–1.2 s, not measured on Gemini's output stream. They need tuning against recorded sessions, which the latency log can replay.
- The pause and particle fallbacks assume word arrival times from the input transcription. If Gemini delivers Chinese in bursts rather than word by word, the 450 ms pause has to come from the audio level instead.
- The mockups' blur is a stack of six CSS backdrop blurs. On the device it will be four strips, or the private variable blur, and it has not been seen there. The fade-only fallback has not been rendered separately; it is the same mockup without the blur layers.
- The focus transcript's ink steps were judged in still images. Whether they read as flicker in a fast exchange can only be judged in motion on the phone; 10.8 says what to switch to if they do.

### 10.15 The calm of the reference screens

Owner, 2026-12-07, sending two reference screens (a lyrics view with a translation under each line, and a spoken-word transcript): "now obviously its harder for us because we have to show many things at once, but do you see how minimalist spotify is?"

What makes them calm, said in Ting's terms. Ting takes the principles, not the look: Ting stays true black and white with one accent, in the type already chosen.

1. **Each unit is a tight pair with a strong first line.** The original line is heavy; its translation sits right under it, lighter and smaller; the gap to the next pair is about twice the gap inside one. Ting now does the same with what it already has: the Chinese at 24 **semibold**, 2 pt, the English at 17 regular in `inkSecondary`, and 20 pt between pairs.
2. **Progress is a tone, not a mark.** What has been said is one tone and what is happening now is another, with nothing else to say it. Ting has the same two tones (10.8): being said in white, said in light grey. The not-yet-final tail of the chunk in progress is the darker grey, so a word still forming never looks said.
3. **Who is speaking is one small line, and only when it changes.** In Ting that is the speaker line (10.2): name, plus the 12-hour time where a conversation starts.
4. **Almost nothing else.** Besides the text and the controls at the bottom, the reference screens carry a header and, on one, a notice. The Live screen should feel as bare (the count below).

**Weight, tested at the chosen size** (same conversation, same moment; `checks/weight-*.png`):

| Variant | Chinese | English | What it looked like |
|---|---|---|---|
| `weight-1-regular-19` | 24 regular | 19 | The previous design. Chinese and English are close in weight, so the pair does not hold together and the English competes |
| `weight-2-medium-19` | 24 medium | 19 | A little firmer; the English still competes |
| `weight-3-medium-17` | 24 medium | 17 | The pair forms; the Chinese still looks light against the white English |
| `weight-4-semibold-17` | 24 semibold | 17 | **Chosen.** The Chinese clearly leads and the English reads as its caption. Dense characters (喝, 就, 扔, 箱) keep open counters at 24 pt on black |
| `weight-5-semibold-17-pairs` | 24 semibold | 17 | The chosen weight with the pair spacing (2 / 20 / 40) |

Bold was not tried: semibold already gives the hierarchy, and white text on black reads heavier than its weight (design system section 6), so a heavier Han face would risk filling its counters. This supersedes the rule "large Chinese text is regular, never medium" for the transcript only; the word sheet, rows and cards keep their weights. For a beginner the English still carries the meaning, so it stays at 12.3:1 (`inkSecondary`); it gets smaller, not dimmer. 17 pt is iOS body size, with an x-height of 1.47 mm (14.4′ at 35 cm), the body-text baseline of section 4.

**Do weight and spacing separate well enough for the speaker cues to be quiet?** Yes. In the squint captures (`checks/live-14-pause-squint.png`, `checks/live-18-back-and-forth-squint.png`) each pair is one solid bar over a thin one, and the pairs count at a glance without the names. So the speaker cue is one 13 pt line, shown only when the speaker changes, and the owner's turns need no label. The turn gap stays at 40 because it is the one cue that a new person is speaking. The owner's inset adds a second cue.

**What is on screen besides the transcript** (the status bar excluded on all four):

| | Reference: lyrics | Reference: spoken word | Ting before (`rejected/chunks-0-before`) | Ting after (`live-14-pause`) |
|---|---|---|---|---|
| Top of the screen | 3 (collapse, title, artist) | 4 (collapse, title, subtitle, flag) | 0 (the ear band is reserved and empty) | 0 |
| Notices | 0 | 1 ("accuracy may vary") | 0 | 0 |
| Speaker lines | 0 | 1 | 1 ("Lin") | 0 (one only when the speaker changes; "Lin · 9:40 PM" at the start, `live-19`) |
| Lines added inside the text | 0 | 0 | 2 glosses | 1 gloss (the turn just said; earlier ones scrolled up and dissolved) |
| Marks in the text | 0 | 0 | 3 (2 spotlight words, 1 dotted word) | 2 (1 spotlight word, 1 dotted word dissolving at the top) |
| Tones of text | 2 (sung, to come) | 2 (spoken, to come) | 1, plus the partial tail | 2 (being said, said), plus the partial tail |
| Bottom controls and readouts | 7 (translate, share, more, scrubber, two times, pause) | 7 (scrubber, two times, back, pause, forward, share) | 3 (Learn, listen, more) | 3 (Learn, listen, more) |
| **Total besides the text** | **10** | **13** | **9** | **6** |

**Every element of the Live screen, and when it shows** (the first principle applied once more):

| Element | Decision | When it shows |
|---|---|---|
| The transcript | stays | always; it is the screen |
| Listen control | stays | always; the primary action |
| Learn icon | stays | always (one step to Learn; its count only when the conversation is quiet) |
| ⋯ | stays | always (route, Search, Phrases, History, Settings) |
| Speaker line | **deferred further** | only when the speaker changes and it is not obvious; the time only at a conversation's start or after 5 minutes of quiet |
| Spotlight word | stays, one per turn | from the first sentence end |
| Gloss | stays | at the pause after its turn; then it scrolls up with its chunk |
| Practising dots | stays | first appearance in a conversation |
| Learn count | already deferred | quiet or paused |
| Ear row | already deferred | route change, guess, problem, demo |
| Reply suggestion | already deferred | after a question and 1.5 s of silence |
| "Latest" | already deferred | only while scrolled back |
| Soft edges | new, conditional | only where content runs past an edge |
| Separators, labels, cards, timestamps per turn | none | never |

Nothing on the default screen can go without losing a capability. What is left is three controls, the text in two tones, and at most one accented word per turn with its one gloss line at the pause.

Mockups after this round: every chosen Live mockup (`live-03` … `live-20`), `calm-scale-24`, `history-02`, `sheet-01`, `sheet-02`, `learn-04` and the rejected comparisons were re-rendered with the semibold pairs and two tones.
