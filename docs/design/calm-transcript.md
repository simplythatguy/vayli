# Calm transcript

The owner saw the live transcript on the simulator and rejected it. Their words, 2026-12-07:

- "this is so hard to look at, a design principle i want to instill is that we can have as many features as we want, but the app is smart enough to only show you what you need when you need it"
- "you see how simple this is, i think one thing we can do that would instantly make a big difference, now im not a ui expert so you dont have to listen to what im saying if im worng, make the words smaller"
- "also most words are new so its just a bunch of yellow words which is hard to look at"

The first quote is now the first principle of `docs/DESIGN-SYSTEM.md` (section 1). This document records how the Live transcript was redesigned under it: the directions compared, the rubric, the choice, the size question, the audit of every other screen, the motion the motion owner must add, and the exact changes the builders must make.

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
