# Calm transcript

The owner saw the live transcript on the simulator and rejected it. Their words, 2026-12-07:

- "this is so hard to look at, a design principle i want to instill is that we can have as many features as we want, but the app is smart enough to only show you what you need when you need it"
- "you see how simple this is, i think one thing we can do that would instantly make a big difference, now im not a ui expert so you dont have to listen to what im saying if im worng, make the words smaller"
- "also most words are new so its just a bunch of yellow words which is hard to look at"

The first quote is now the first principle of `docs/DESIGN-SYSTEM.md` (section 1). This document records how the Live transcript was redesigned under it: the directions compared, the rubric, the choice, the size question, the audit of every other screen, the motion the motion owner must add, and the exact changes the builders must make. Section 10 ("Chunks") is the owner's second round on the same screen: turns broken into short chunks, the newest chunk held near the middle with earlier ones receding, and soft edges where the content overflows. It ends with the owner's later decisions: one large size for everything (10.16) and which line leads in a chunk (10.17, stated at the top of section 10). Section 11 covers conversations in both languages, section 12 a whole paragraph, section 13 holding and pressing, section 14 the quick view toggles.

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

> **Superseded twice on 2026-12-07.** After seeing the chunked design at both sizes the owner chose the large size for everything ("this larger version looked nicer than the smaller ones, cause now there less things on the screen"), so the hand size, the table switch and the lying-flat detection are retired (10.16). Then the owner set which line leads ("their phrases should turn out english for me and then chinese as secondary, my phrases should turn out chinese for them and english as secondary"), so a roommate's chunk now leads with English at 28 semibold over their Chinese at 24 regular (10.17). The 24 pt legibility floor worked out below is what sets the size of that secondary Chinese line. The decisions below are kept as the record.

- **Hand: Chinese 24/34, English 19/26.** The smallest size this owner reads comfortably at the distance they hold the phone. It is smaller, as the owner asked, and it is not the reference's 20–22: for a beginner reading Chinese, 21 is at the edge.
- **Table: Chinese 34/46, English 26/33, chosen by the phone.** When the phone lies flat and still for 2 s (Core Motion's gravity vector), the transcript uses the table sizes; when it is picked up, the hand sizes. That is the first principle applied to size: the app knows how the phone is being used. The switch waits for a pause and is one deliberate re-layout (section 8), never while someone speaks.
- **Override: the system Text Size setting** scales both, as section 6 of the design system already says. No in-app size control and no pinch: a pinch would compete with scrolling and with holding a word, and a size setting is the weaker answer the principle warns about.

### Which language leads

> **Superseded** by the owner's rule (10.17): the lead line is by side (English for a roommate's chunk, Chinese for the owner's), not by arrival order, and the step at 80% is dropped. The core's coverage number may stay; nothing reads it.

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
| Settings: Your ear, Output | Only with two AirPods | Shown once two AirPods have been connected to Ting, or while Output is set by hand (DESIGN-SYSTEM 14.8) | The owner has one AirPod; the rows had nothing to decide | `settings-01` |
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
- Your ear and Output: shown once two AirPods have been connected to Ting, or while Output is set by hand (DESIGN-SYSTEM 14.8).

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

> **Which line leads in a chunk** (owner, 2026-12-07): "for conversations lets say i speak english other person speaks chinese, their phrases should turn out english for me and then chinese as secondary, my phrases should turn out chinese for them and english as secondary".
>
> So every chunk is a **lead line** over a **secondary line**, and the side decides which is which: **a roommate's chunk leads with English** (for the owner) over the Chinese they said; **the owner's chunk leads with Chinese** (for the roommate, who may be reading the phone) over the English they said. In the normal case that is "the translation leads, what was said is secondary". When someone speaks the other language (11.5, 11.6) the side still decides. This rule (10.17) replaces "the Chinese leads" wherever sections 4 and 10.1–10.16 say it, and it replaces the reading-stage switch (the 80% rule of section 4): the hierarchy no longer changes with how much the owner knows.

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
| A chunk with no translation of its own (`joined`) under the said line above (round 4B, 12.11) | line boxes touch | line boxes touch | not measured |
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

**Final, as the built chunker reads it (round 7).** The length rule (5) reads the width of the word that would pass the cap, so it waits until that word itself, not only its start, ends at or before the live line's stable point (`LiveLine` → `TextStream.stableEnd()`: four characters behind the arriving edge, or earlier while a word that only its clause decides is still open, e.g. everything after 把). Before round 7 the chunker was given the text length minus four, without the clause hold, and decided on the cap word's start only: streamed one character at a time, 他们搬走了…房租三千下周五 closed a chunk before 下周 that the whole text closes before 周五, and …人把门锁上了 closed one inside 门锁. Checked by `a streamed text ends with the words of the whole text` → `Chinese said, its chunks` in `src/core/__tests__/segment.test.ts`: every fixture string, the joined clauses, and 6,720 runs past the cap with such a word put at characters 14–21, streamed 1, 2, 3 and 5 characters at a time and with a wrong last character revised (the runs at the cap 1 and 3 at a time): 50,615 runs, 9,793 length cuts; no closed chunk changed, none closed inside a word it shows, and the final chunks equal the whole text's (since R7-CORE's commit every streamed text also ends with the whole text's words; before it, 5 cap runs did not, from number rules reading back past four characters). Before the fix, a probe of the same kind of cap runs gave 31 of 19,200 runs with a chunk closed inside a word of the whole text and 1 with chunks different from it.

**Through the feed (round 7, Sol UI-1).** The feed gives each chunk the core's words that overlap its range, so a boundary inside a word put the whole word in both chunks (门锁 in both). `src/app/__tests__/chunk-words.test.ts` streams Sol's 今天晚上我回家以后发现外面的风很大就把门锁上了然后我就去做饭了 (1 and 3 characters per piece, 100 ms apart) and the 6,720 cap runs (1 character per piece) through `LiveFeed` and checks every line after every piece: no word in two chunks, and the chunks' words, in order, are the line's words, each character once. It passes; with the round 6 chunker (length minus 4, the cap word's start) it fails on Sol's text at 今天…然后我就去 ("门锁 in u1#c0 and u1#c1"). The fix is the chunker's; the feed is unchanged. The owner's direction (Chinese translation under English chunks) is not in this test.

`build.mjs` implements rules 1, 2 and 5 (`chunkStarts`) and refuses to render a mockup whose chunk breaks differ from the rule, so every chunk in the mockups is the rule's output. On Lin's paragraph it gives four chunks: 冰箱里的牛奶是谁的？ / 快过期了。 / 如果没人要，我明天就扔了。 / 你要是喝的话，今天晚上喝完吧。 On 我做了红烧肉，做多了，你要不要吃一点？ it closes at the second comma (9 characters) and gives two.

**Owner turns** are chunked on the English the owner said, with the same rules in words: sentence end with at least 3 words, clause end with at least 12, the 450 ms pause with at least 3, at most two English lines (about 80 characters).

**Closed means frozen.** A closed chunk's text, line breaks and characters never change on screen.

- A chunk's closing punctuation **hangs** past its last character into the margin, so it never wraps onto a line by itself and never pulls its character down with it (`live-17`: 吧。 ends the line). Hanging punctuation is at most one em; the 20 pt margin takes it.
- Punctuation that arrives late for the last word of a closed chunk is drawn there, hanging, so it moves nothing. Late punctuation anywhere else inside a closed chunk, and any later correction of closed text, is stored and shown in History, never live.

### 10.4 Aligning the English chunk by chunk

The translation arrives as its own text stream, a little behind the speech, with sentence breaks that need not match the Chinese ones. It goes under the chunks it translates, in order, and it breaks between chunks **only where its own clauses end**.

> **Replaced in round 4** (2026-12-08). The first rule broke the English by arrival time: at a mark once the mark's time minus the measured lag passed the chunk's last word, and otherwise at any word 1.2 s past it. On the built paragraph that put "a look? Once it's fixed," under 让他进去看看？ and "just send me a message, and" under 修好了你给我发个消息就行， in the light recording, and "…let him in to" / "take a look?" in the dark one (`built/motion/after6-voices-para-*`, 31–39 s): the same text, split differently because the pieces arrived a few tens of milliseconds apart (both splits come back exactly from the fixture's timing with 60 ms of jitter, `src/core/__tests__/chunks.test.ts`). The old text of this section is in git history.

- **Where it may break:** after a sentence end (. ? ! …), a semicolon or a clause mark (, : —), or before a conjunction or subject pronoun that opens the next chunk's clause and translates its first word (因为 → "because", 我 → "I"; never after "and", "the", "to"…). Never at a plain word, so a chunk's English never starts mid-phrase or ends on "and".
- **Which one:** of the places that have arrived, the one that best fits the chunk: its length against about 4 English characters per Chinese character (with the spread measured on hand-checked pairs, wider for short chunks), the kind of its end against the chunk's end (a question ends with a question mark), and the marks inside each. `CHUNK_RULES.align` in `src/core/chunks.ts` has the costs and where they were measured. Two corrections to the length (round 5B): an English number word counts as one Chinese character's worth of letters ("three hundred twenty" is 三百二), and a chunk that follows a length cut is measured without its opening words up to its first mark when the piece before ended on the same kind of mark (the Chinese of a sentence cut mid-way cannot be cut there, so those words were translated in the piece before: "…stay for a few days / next week. She'll sleep…").
- **Two chunks, one English piece:** when the English has no mark where the Chinese has one, the piece covers both chunks; the later one shows its Chinese with no English of its own (`joined`; its English is the end of the line above). 如果你在的话，能不能帮我开一下门， / 让他进去看看？ is one English sentence, "If you are, could you open the door for me and let him in to take a look?": it sits under the first, and 让他进去看看？ follows with no English line, as the next line of the Chinese above it (round 4B, 12.11). Whether the chunk after a piece is joined is decided by the text after it ("Once it's fixed, …" fits 修好了… and not 让他进去看看？), and only while nothing of that chunk has shown.
- **Nothing shown moves:** a word shows only once no place to break could fall before it. When a better place could still arrive, the words after the best place so far wait for it, **at most 900 ms** from the first of them for that one decision (`align.waitMs`, the same as the stager's longest wait for a word's voice; it does not bound settling as a whole: measured round 7 with `tools/reveal-check/settle-why.ts`, a translation character waits p50 0 / p95 895 / max 2,521 ms on the paragraph, 381 / 1,231 / 4,308 ms in the owner direction, 645 / 2,931 / 5,071 ms unpunctuated, most of it for its chunk to close); then the choice is made on what has arrived: the best place that has arrived is taken, unless a place still to come could fit much better (by `align.laterBy`, 3 nats, about 20 times as likely), and then the waiting words stay with the chunk and the break comes later (round 5B: with only 我做了红烧肉，做 arrived for "I made braised pork, I made too much,", taking 红烧肉， put every later clause of the turn under the chunk before its own).
- **Timing plays no part in the choice** except that bound: the same text splits the same way however its pieces arrive.

| Case | Result |
|---|---|
| One Chinese chunk, two English sentences | Both under the chunk, when the chunk is long enough for both |
| A long Chinese sentence in two clause chunks, one English sentence with a comma between | The English breaks at its comma |
| The same with no mark in the English | One English line under the first chunk; the second chunk joined |
| A Chinese comma clause rendered as an English sentence | The English breaks at its full stop |
| A chunk with no English at all (an interjection the translator dropped) | Joined at the end of the turn |

Owner turns use the same rule with the roles swapped: the Chinese Ting says for the owner aligns under the owner's English chunks.

**Measured** (`bun tools/reveal-check/align.ts`, the hand-checked sets streamed through the learning core on the design's timing and on 20 variations of it: speech pace ×0.8–1.25, text lags 0.6–1.4 s and 1.2–2.8 s, deliveries every 0.1–1 s, per-word jitter up to 0.35 s). The headline is **right pair**: a chunk group's translation holds the translation of every hand-checked piece said inside it and none of a piece said outside it. The check exits 1 when any group is not its pair, any chunk is off a clause, or any shown word moved. "Off a clause" (a chunk whose translation does not start where a clause starts or end where one ends) is a weaker check: a chunk can be on a clause and still carry the next chunk's translation ("do you want some?" over 做多了，), so "0 off a clause" never meant "0 misaligned".

Round 5B also made the pieces finer, so that a slip inside a long piece can be seen: hand-checked pieces of two or three clauses are split into clauses (电费三百二，/ 水费八十，/ 网费一百，), and the 42 conversation turns that span more than one chunk have hand-checked pieces (`tools/reveal-check/conversation-pieces.ts`). Every set now has a known right pair. The finer pieces also change each translation's timing in the model (each piece's translation follows its own clause), so both are given.

| | Round 3 rule | Round 4–4B | Round 5B |
|---|---|---|---|
| Lin's paragraph, chunks off a clause (design timing; 20 variations) | 5/16; 134/320 | 0/16; 0/320 | 0/16; 0/320 |
| All sets: 276 chunks a timing (paragraph, 12 punctuated and 4 unpunctuated hand-checked paragraphs, the 12 turned round for the owner, 120 conversation turns), off a clause | 16 design; 550 of 5,520 over the variations | 0; 0 | 0; 0 |
| Right pair, round 4's pieces (conversations not counted), 20 variations | 1,588/2,109 | 2,203/2,228 | 2,240/2,240 |
| Right pair, finer pieces, every set: design timing; 20 variations | | 266/274; 5,378/5,482 | 275/275; 5,500/5,500 |
| … owner direction alone, 20 variations | | 824/902 | 920/920 |
| Right pair, finer pieces, 300 timings not used while fixing (`--variations 100`, seeds 2, 3, 4) | | 80,449/82,244 | 82,500/82,500 |
| One long turn (the 12 paragraphs back to back, 43 chunks said in Chinese, 46 in English), 202 timings a direction (seeds 5 and 6, the design and 100 variations each) | | roommate 7,965/8,548, owner 3,959/5,485 groups; a slip at the first chunk left all 46 owner chunks wrong | every group right |
| Chunks joined, 20 variations (finer pieces) | 309 | 32 (38) | 20 (20: 让他进去看看？ in Lin's paragraph, once a timing) |
| Shown words that moved | 0 | 0 | 0 |
| Wait from a translation character's arrival to its being settled, all sets, 20 variations: p50 / p95 / max (finer pieces) | 0 / 1,404 / 4,237 ms | 0 / 1,415 / 4,237 ms (0 / 1,426 / 4,308) | 0 / 1,400 / 4,237 ms (0 / 1,408 / 4,308) |

**What was wrong at round 4B** (Sol, round 5 F3). The check reported 0 chunks off a clause and 895/920 owner-direction chunks with the right pair, and passed. The 25 wrong groups had two causes, neither of them the weight of Chinese marks against English ones or the length model's direction (both are the same costs either way, with the length ratio inverted):

1. **The wait ran out between two clauses** (dinner offer, 3 of 21 timings). "I made braised pork, I made too much," was waiting for its Chinese; at 900 ms only 我做了红烧肉，做 had arrived, and the best break so far (红烧肉，, cost 4.8) was taken although a break still to come could cost 0. 做多了， went under "do you want some?", and every later chunk took the next one's Chinese. Now the break comes later when one still to come could fit 3 nats better (`align.laterBy`).
2. **A length cut mid-sentence** (sister visit, 8 of 21). The English cap closed "One more thing, my younger sister is coming to stay for a few days" before "next week."; the Chinese cannot be cut there, so 下个星期 ended the first piece. The next chunk was then measured with "next week." in it, longer and with a full stop inside, and 她睡我房间，我睡沙发。她有点吵， fitted it better than …沙发。. Now its opening words up to the first mark are left out of the match when the piece before ended on the same kind of mark.

The note from round 4B blamed English number words as well; none of the 25 came from them. With the finer pieces they show: "Electricity is three hundred twenty," got 电费三百二，水费八十， in 19 of 21 timings, hidden before inside one piece of three clauses. Each English number word now counts as 4 letters. The finer pieces showed two more, both fixed: "…in my room and " with "I'll" not yet arrived was not a place a break could still fall, so the words after it settled under the chunk (conversation 3, turn 21); and a chunk's own break that had arrived but was waiting for the next chunk to be said was left out when deciding whether the chunk joins the piece before (split sentence, one of the 300 held-out timings).

**How long words wait.** Unchanged by round 5B: the settle wait is in the table, and on Lin's paragraph and the back-and-forth in Live's own pipeline with the stager (`tools/reveal-check/simulate.ts`) every number is identical before and after (paragraph: lead word behind its text p50 750 / p95 1,310 / max 1,800 ms, behind its voice p95 710 / max 1,200; back-and-forth: 800 / 1,200 / 1,280 and 600 / 680). Round 4's change is still the one that cost time: on the paragraph a lead word behind its text went from p50 693 / p95 1,100 / max 1,390 ms to 750 / 1,310 / 1,800, and behind its voice from p95 500 / max 790 to 710 / 1,200 ms; the 900 ms bound is reached once, on the words after "…take a look?", and the chunks after it catch up through the queue. The longest settle waits (2.5 s on the paragraph's variations, 4.3 s in the owner direction, 4.2 s unpunctuated) are well past the 900 ms bound (Sol F9); round 5B did not change them and did not find out what they wait on.

**What the owner direction waited on (round 6).** `bun tools/reveal-check/settle-why.ts --only owner` charges every translation character's wait, delivery by delivery, to what it is waiting for: its chunk not yet closed (`said`), a break not yet decided after the chunk closed (`break`), or the end of its word not yet certain (`word`). Before round 6, 72% of all owner-direction waiting was `word` (p50 662 ms per character): a Chinese word ending inside the last four characters of ZH's text (`STABLE_LOOKBACK`) was not final until four more characters arrived, about a second at speaking pace and two deliveries when they come once a second. The four characters were a margin, not a reason: the segmenter's best split (a Viterbi pass) of the text up to any offset is fixed once it has arrived, so a word end can change only if a word that starts before it can run into text still to come (`Dictionary.continues`), and its rules after the split read the words after a word (把 + object + verb, 最好, a surname and title, 得, 长, numbers). ZH's Chinese now keeps a word as soon as the best split up to every place such a word could start ends a word there, every continuation those rules test for (。 了 吃 调 人 老师 一) keeps it, and it is not a particle with words before it in the clause (the split after it restarts there and reads the clause from the word before; `live.ts`, `certainEnd`). After a revision only what was certain for a text the new one still starts with holds. The feed draws ZH's Chinese as final up to the same place (`LineSnapshot.stableEnd`). What a roommate said keeps the four characters.

Checked against splitting the whole text at once, on every Chinese string of the core's fixtures (1,787) and 900 runs of two sentences joined without marks, streamed 1, 2, 3 and 5 characters at a time, in random batches of 1–4, and with a wrong last character revised at every step: 0 of 10,748 runs differ (the four-character rule: 8, 三次 against 三|次). Gemini never revised ZH's Chinese in the recorded runs (0 of 1,304 updates).

| Owner direction (said in English), settle wait p50 / p95 / max | Before | After |
| --- | --- | --- |
| 21 timings (`align.ts`) | 860 / 1,901 / 4,308 ms | 387 / 1,226 / 4,308 ms |
| 300 timings not used while fixing (seeds 2, 3, 4) | 830 / 1,933 / 4,387; 837 / 1,914 / 4,486; 828 / 1,946 / 4,513 ms | 370 / 1,241 / 4,342; 380 / 1,227 / 4,486; 364 / 1,242 / 4,513 ms |
| Roommate direction (said in Chinese), 21 timings | 0 / 1,085 / 4,237 ms | unchanged |
| Live's pipeline with the stager, back-and-forth (`simulate.ts back`): lead word behind its text; behind its voice; said line behind its chunk closing (p50 / p95) | 800 / 1,200; 200 / 600; 618 / 969 ms | 600 / 1,090; 0 / 490; 520 / 800 ms |

Every group is still its pair (2,200 of 2,200 owner groups at 21 timings, 27,500 of 27,500 at each held-out seed), nothing shown moved, and the checker now counts a shown word that grows ("下" then "下个") as moved (0 before and after). The paragraph's pipeline numbers are unchanged.

What is left is real waiting. In the worst twenty owner turns (`settle-why.ts`), the longest wait is a chunk still being said (sister visit: up to 3.0 s, its first chunk closes only at the length cap, so the break after 还有一件事， stays possible until then), then a break after the chunk closed (up to 1.9 s, the chunk's translation has not reached its end). Both wait for text that decides where the break falls; neither is the 900 ms bound or `laterBy` (with `laterBy` off, the waits are the same, 380 / 1,239 ms, and 64 groups lose their pair). The one bar that is a probability rather than a certainty is `align.viable` (6 nats): a break that unlikely is still treated as possible.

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

> **Superseded 2026-12-07: Live is the plain chunked list.** The owner, watching the Release recordings: "the black flash after every block is weird, i dont like it, feels laggy". That is condition (a) below. Measured on `after2-stream-*` (`tools/reveal-check/measure.ts`, luminance check): at every chunk boundary the finished chunk stepped from white to the said tone within about two frames, in the same frames as the column's step (26–28 row brightness steps on the paragraph, 11 on the back-and-forth, in both appearances). A slow recession (opacity to about one step down over 1.6 s, starting 0.9 s after the next chunk opened) was built and recorded too: it still ran through the next step whenever chunks came faster than 2.5 s apart (29 steps on the paragraph). With no tone change both counts are 0 (`after3-stream-*`). So every chunk keeps its ink; the newest chunk is found by its place (the rest line, the last thing in the column), and the soft top edge still takes old text away. Everything below is kept as the record of the choice.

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
| `align` | none | none (round 4 removed the time gate and the forced break; round 4B removed the unread token, and the core no longer measures the lag `L`. The rule is in 10.4 and its costs in `CHUNK_RULES.align`) |

**Learning core:**

- `chunker(turn)`: the rule in 10.3, incremental: it takes each word (final flag, punctuation, arrival time) and returns chunk boundaries as they happen; closed boundaries never change. One for Chinese (roommate turns), one in words for English (owner turns). Unit tests with the mockup sentences, unpunctuated input (pause and particle fallbacks), a 40-character run with no breaks (length cap), and late punctuation.
- `aligner(turn)`: the rule in 10.4. It assigns each translation word to a chunk and reports "reserve a line" on a closed chunk that has no English yet. It needs no lag since round 4 (the break is chosen on the text; only `align.waitMs` bounds the wait). Unit tests: one-to-two, two-to-one, run-on, dropped interjection.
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
- The aligner's costs (10.4) are fitted on hand-written translations of household speech, not on Gemini's output stream; whether Gemini marks its clauses as often, and how often a chunk ends up joined on live speech, is not measured (there is no key this round).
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

### 10.16 One size (owner, 2026-12-07)

The owner looked at the table-size mockup of the chunked transcript (`live-16-table` as it then was: Chinese 34 semibold, English 24, about three chunks on screen) and said: "this larger version looked nicer than the smaller ones, cause now there less things on the screen". Then: "but make sure you account for what happens if the person is speaking a whole paragraph" (section 12).

So the large size is **the one transcript size**, in the hand and on the table. Fewer chunks on screen is the goal, not more history at a glance.

- **No size switch.** The automatic change between hand and table sizes is removed, and with it the lying-flat detection for size (`MotionKit` gravity) and the `rescale` / `rescaleIn` motion steps. The iPhone's Text Size setting still scales the one size.
- **History uses the same size.** Its conversation is read rather than followed, and a denser size would show more at once. It stays at the one size for three reasons: the owner's reason ("less things on the screen") is about reading, not following; one transcript look everywhere was already the rule (section 6); and History has its own search for finding a line. It keeps `said.step` 0 (no recession) and starts from the top (`history-02`).
- **The sizes themselves** are set by the lead-line rule, below. Retired with the hand size: Chinese 24/34 as the lead, English 17/23, gaps 2 / 20 / 40, the 56 / 40 edges, the 232 rest line, the 27 hold band.

Mockups at the one size: every Live mockup, `calm-scale-34` (replaces `calm-scale-24`, now `rejected/calm-scale-24`), `history-02`, `sheet-01`, `sheet-02`. `live-16-table` is removed (it is now `live-14`). The retired hand size at the same pause is `rejected/size-hand-24-pause`, and the one size with the Chinese leading (what the owner saw before setting the lead-line rule) is `rejected/lead-chinese-one-size`.

### 10.17 The lead line and the secondary line

The rule is stated at the top of this section. What follows from it:

| | A roommate's chunk | The owner's chunk |
|---|---|---|
| **Lead line** (first, heavier) | **English** 28/35 semibold, `ink`: for the owner | **Chinese** 34/46 semibold, `ink`: for the roommate, who may be reading the phone |
| 4 | | |
| **Secondary line** (under it, lighter) | **The Chinese they said** 24/34 regular, `inkSecondary`: the learning layer | **The English they said** 20/26 regular, `inkSecondary` |
| Gloss (at the pause, only the chunk holding the spotlight) | 4 under the Chinese: word, respelling, meaning, each 20/25 | none |
| Before the lead has arrived | nothing of the chunk (settled reveal) | nothing of the chunk |

- **Distances:** 4 inside a chunk, 28 between chunks of one speaker, 56 between turns. Measured ink gaps on `live-18`: 10–14.5 inside a chunk, 66–69 between turns.
- **Whose turn it is** is told by the lead line's language: big English is a roommate, big Chinese is the owner. The speaker line (15/20 semibold, `inkTertiary`, 6 above the chunk) names a roommate only when that is not obvious (10.2). **The owner's inset and quieter tones are removed.** The inset said "you", and the lead language now says it. The quieter tone said "you said it", but the owner's lead line is now what the roommate reads, so it must be fully legible. One left edge for every turn also keeps the screen on one axis (design system section 7).
- **The secondary Chinese is large enough to read and to touch.** 24 pt is the size section 4 worked out as this owner's comfortable floor for Han (29′ of glyph out to about 41 cm), now used for the line they learn from. Each character is 24 pt wide. A word's tap target is its characters' width by the line box (34) plus 5 above and 5 below, so it is 44 tall, the iOS minimum. A one-character word is 24 wide, under the minimum: the hold-and-slide peek (section 13) is the recovery, as before (design system risk 3).
- **The spotlight on a regular line** is marigold **and semibold**, so it has a second cue besides hue. On the regular `inkSecondary` line, a semibold marigold word is the heaviest and the only coloured thing; in greyscale it is told apart by weight. The practising dots and the hold work on the secondary line as on any Chinese line.
- **The owner's own Chinese** (their lead line) is a word-by-word line like any Chinese. Tapping a word opens the word sheet (how to say what they just said); holding one opens the peek. It never has a spotlight.
- **Focus tones** (10.8), the same for both sides. Being said: lead `ink`, secondary `inkSecondary`. Said: lead `inkSecondary`, secondary `inkTranslation`. Not yet final: `inkTertiary` on either line. The spotlight keeps its marigold.
- **The order on screen (settled reveal; replaces the reserved line, owner 2026-12-07: "maybe should there be a slight delay until it appears visually so it doesnt change the text midway").** Whichever line was said arrives first in time, but on screen a chunk opens with its **lead line only** (the translation, about 2 s later), as the last thing in the column, and its words resolve one at a time into empty space below everything else. The **said line resolves once, complete, when its chunk has closed** (its translation complete, what was said final), under the lead. Only then does the next chunk open. So only one line grows at a time, it grows downward into empty room, nothing below it can be pushed, and the column moves only between chunks (one step). The reserved line above the said line and the said-line anchor are retired: they made the said line appear first and every lead wrap push the column. The cost is a delay on the said line (p50 about 0.6 s after its chunk closes, `docs/MOTION.md` "How text arrives"), which lands on the line that matters least in the moment. When the side's lead happens to be what was said (11.5, 11.6), the same order holds: lead, then its translation under it once closed.
- **The chunking rule** (10.3) counts the said line, so for a roommate the cap is set by the English it will produce. A chunk holds at most **20 ems** of Chinese (`MAX`, about 84 English characters, three lines of the 28 pt lead, rarely four). The secondary line holds 14 characters, so a chunk is at most two secondary lines. The owner's English chunks: a sentence end with at least 3 words, a clause end with at least 5, the pause with at least 3, at most two secondary lines (about 70 characters, which become at most two Chinese lead lines).
- **Measured** (`checks/chunks-measure.json`): the five-turn exchange is 1413 pt tall at the one size. The Live area shows three whole chunks, all three clear of the edges (`calm-scale-34`); at the hand size it was five whole and four clear.

**Builders, for 10.16 and 10.17:**

- **Tokens:** `zh.live` 34/46 semibold becomes the **lead** Chinese (owner's chunks). Add `zh.said` 24/34 regular (a roommate's secondary line; `zh.sentence` keeps 24/34 regular for the revealed review sentence and the sheet's phrase layout). `en.translation` becomes `en.lead` 28/35 semibold. Add `en.said` 20/26 regular. Remove `zh.liveTable`, `en.translationTable`, `en.translationStep`, `en.translationTableStep`. `gloss` 20/25 for all three parts. `size.chunk.inner` 4; `between` 28; `size.turnGap` 56; remove the table variants and `size.chunk.ownerInset`. `speakerLine` 15/20 semibold, 6 above. `softEdge` 72 / 48 (remove `topTable` / `bottomTable`). `chunk.max` 20 ems; `chunk.lineChars` 14. `lead.reserve: { en: 35, zh: 46 }`. Remove `transcript.stage` and the 80% step.
- **`TranscriptChunk`:** by side, lead then secondary; the reserved lead line; inks from the focus ladder; the spotlight's semibold; the gloss after the secondary line. Owner chunks are no longer inset.
- **Feed:** the newest turn row keeps the room under its newest chunk's top (settled reveal, above): growth stays inside the row; the column moves only when a chunk opens.
- **Remove:** the hand / table switch and its gravity signal, `rescale` and `rescaleIn`, `readingStage()` from the UI.

## 11. Mixed-language conversations

Owner, 2026-12-07: "also so far ive seen one language only translation, conversations are going to be multilingual so account for how the ui is going to look".

Real conversations in this house mix both languages in every way: a roommate's Chinese, the owner's English, English words inside Chinese, a roommate trying English, the owner practising Chinese, a switch half-way through a sentence, two people at once, a video in the background, and a stream of "yeah" and 对对对 while someone else talks. This section makes the chunk design complete for all of them, under the lead-line rule (10.17). Every mockup is at the one size (10.16), which replaces the separate table-size check in the brief.

### 11.1 What the screen can know

| Signal | Where it comes from (`docs/live-engine.md`) | Today |
|---|---|---|
| **Language of each piece of speech** | The script of the input transcript: Han is Chinese, ASCII is English (`ScriptFamily`); the transcript event's `language` follows the script | Yes |
| **Which session produced a translation** | `session` on each translation event. EN speaks only when the speech was not English; ZH only when it was not Chinese (`echoTargetLanguage: false`) | Yes |
| **When** | `timestampMs` and `speechStartMs` on each event; transcripts arrive in batches about once a second while the person talks; voice activity at 15 Hz from the level events | Yes, coarse (about 1 s) |
| **Who spoke** | Nothing yet. Speakers are to be learned passively; the engine has no speaker identity | **No** |

Two consequences shape every rule below:

- **Today the side of a turn is decided by language.** A turn whose first chunk was said in Chinese is a roommate's (English leads); a turn said in English is the owner's (Chinese leads). This is honest about what the engine knows. Cases 3 and 4 show where it is wrong and what changes when speaker recognition lands.
- **The engine now picks one session's source text per utterance** (live-engine §1, "the text from the session whose target matches the spoken language is shown"). A mixed utterance, a switch inside a turn or two people talking at once would lose one language. Change E1 (11.13) fixes that; until it lands, cases 2, 5, 6 and 9 show only the language that won.

### 11.2 The rules

1. **The lead line is by side.** A roommate's chunk leads with English, and the owner's with Chinese, whatever language was spoken (10.17). In the normal case the lead is the translation.
2. **The secondary line is what was said**, or, when the speaker used their listener's language, the translation (11.5, 11.6).
3. **The side is decided at a turn's first chunk** and never changes while the turn lasts. A turn is speech with no gap of 1.5 s. Today the side is the language of the first chunk; with speaker recognition it is the speaker.
4. **Both sides have the same tones and the same left edge.** The lead line's language tells whose turn it is.

### 11.3 Case 1: back-and-forth in both directions (`live-18`, `live-para-13`)

- **The rule, plainly.** A roommate's Chinese turn shows, chunk by chunk, the English for the owner in large white type, with the Chinese they said under it in smaller grey type: the line to learn from. The owner's English turn shows the Chinese for the roommate in the largest type, with the owner's English under it, small. Both are heavier on the line the listener needs, and both sit on the same edge. In `live-18` each short turn is one chunk, and the turns alternate big English, big Chinese.
- **A long owner turn** chunks on the owner's English (10.17) and aligns the Chinese under each chunk by the same aligner (10.4), with the roles swapped. When an owner chunk opens, its English (said) appears with one Chinese lead line reserved above it. The Chinese fills that line about 2 s later, and if it needs a second line, everything above moves up by it. In `live-para-13` the owner's fifth chunk ("to check the smoke alarms,") is being said with its Chinese place still empty, the fourth has its Chinese arriving, and the earlier three have receded. It chunks and aligns exactly like a roommate's paragraph (section 12).
- **What each person hears** (`auto` mode, one AirPod: `earsAndSpeaker`): the roommate's Chinese is translated by EN into the owner's AirPod; the owner's English is translated by ZH out of the phone's speaker (or the other bud in `splitEars`). Nothing to flag.

### 11.4 Case 2: words of one language inside the other (`live-21`)

- **Latin inside Chinese** ("明天去 Costco", "我用 app 下单", "Amy", "JFK", "7点45"): the Latin run is set in the system Latin face (SF Pro) at the **same point size and weight** as the Chinese line it is in, on the same baseline. iOS's fallback already pairs PingFang SC with SF on one baseline, so nothing special is needed for size. A **thin space** (a quarter em, U+2009) goes between a Han character and a Latin run, on each side, and none next to punctuation. A Latin run is one unbreakable box: a line breaks before or after it, never inside. Digits count as Latin ("12月", "7点45" are one box each, `live-para-17`).
- **Chunking** counts width in ems of the line's Chinese size: a Han character is 1; a Latin run is its measured advance width divided by the font size (about 0.55 em a letter plus its thin spaces). Without this, "Costco" would count as six characters instead of four.
- **The spotlight** never lands on Latin, digits or names (section 3).
- **Tapping** a Latin run opens the sentence sheet (it has no dictionary entry); tapping a Han word opens the word sheet as usual.
- **The lead line** is whatever the translation says ("Going to Costco tomorrow, want anything?"). If Gemini writes the brand in Chinese (好市多), that is what shows.
- **A Chinese word inside the owner's English** ("Can you get me some 酱油?") stays in the owner's English line (secondary), in PingFang at that line's size and tone. It is tappable and opens the word sheet. The learning core records that the owner **said** 酱油 (a production event, 11.6). There is no mark on screen. The lead line is ZH's Chinese for the whole sentence.
- **Hearing.** The Chinese parts go to the owner's ear through EN; English parts are already understood. For "Can you get me some 酱油?" ZH voices the whole sentence in Chinese from the phone. Whether EN stays silent on an English sentence that contains one Chinese word is **unverified**: probe it (`tools/live-probe` with a recorded mixed sentence). If EN voices such sentences to the owner, that is change E4.

### 11.5 Case 3: a roommate speaks English to the owner (`live-22` today, `live-23` with speaker recognition)

- **What the owner hears today:** nothing in their ear. The speech is already English, so EN stays silent (`echoTargetLanguage: false`). That is right: no translation is needed. **What the room hears today:** ZH translates Lin's English into Chinese and plays it from the phone, so Lin hears her own sentence come back in Chinese. That is wrong, but the engine cannot tell Lin from the owner yet. **Flag E2** (11.13).
- **Screen today** (`live-22`): decided by language, so Lin's English is placed on the owner's side: the Chinese (ZH's translation) leads and her English is the secondary line. That is honest about what the engine knows, and the owner, who was there, knows who spoke. No speaker line is shown, because there is no speaker to name.
- **Screen with speaker recognition** (`live-23`): it is Lin's turn, so it leads with English, which here is **what she said**, with the speaker line "Lin" (a roommate speaking English is a change of speaker that is not obvious). Under it is the Chinese for it, which shows the owner how Lin's sentence goes in Chinese. That Chinese is Ting's translation, not something heard at home, so it gets **no spotlight** and does not count toward "heard at home".

### 11.6 Case 4: the owner speaks Chinese (`live-24` today, `live-25` with speaker recognition)

This is the moment the app exists for.

- **What each person hears today.** The roommate hears the owner directly, and ZH stays silent because the speech is already Chinese. That is right. EN translates the owner's Chinese into English **and plays it in the owner's own ear** about 2 s later, often over the roommate's reply. That is wrong. **Flag E2**: with speaker recognition, mute EN for the owner's own Chinese, and keep the English on screen as the check.
- **Screen today** (`live-24`): decided by language, so the owner's Chinese is placed on the roommate's side. It leads with English (EN's translation) over the Chinese they said, and it **may get a spotlight and gloss on a word the owner just said** (跑步 in the mockup). This is shown honestly rather than guessed at.
- **Screen with speaker recognition** (`live-25`): it is the owner's turn, so it leads with Chinese, which here is **what they said**, in the largest type, for the roommate. Under it, in small type, is the English that EN understood. That is the owner's check that they said what they meant. No spotlight.
- **Acknowledging it, quietly:** nothing on screen beyond the turn itself. The learning core records each word the owner said as a successful production. In the review deck it counts as a good recall for that word, so it comes up less often. The word sheet's fact line reads "You said it, 9:42 PM". There is no colour, badge, count, sound or haptic. The reward is fewer reviews, which the owner feels without being told.

### 11.7 Case 5: a turn that switches language part-way (`live-26`)

- **Nothing in the layout changes.** The lead line is by side, so a roommate's chunk leads with English whether that chunk was said in Chinese ("我刚下班，" → "I just got off work,") or in English ("so tired, man." over 累死了。). The owner's chunks lead with Chinese whether they said English ("I'm going to the market," under 我要去市场，) or Chinese (你要什么吗？ over "Do you want anything?"). Only which line arrived first differs. The anchor is always the said line (10.17), so a chunk whose lead was said grows downward and a chunk whose lead is a translation fills its reserved line from above. Neither moves anything it should not.
- **Where a switch closes a chunk.** A run of the other script is a switch when it is a clause of its own: 3 or more Latin words, or 4 or more Han characters. Anything shorter is an embedded word (case 2). When a switch is recognised, the open chunk closes before the run, as long as it holds at least `MIN`; the run opens the next chunk. Words that arrived before the run was recognised stay where they appeared, because closed means frozen. In practice switches fall at clause boundaries, which close the chunk anyway.
- **Each chunk's other line** comes from the other session: ZH's Chinese for a chunk said in English, EN's English for a chunk said in Chinese. The aligner aligns each translation stream to the chunks said in the other language, in time order.
- **Hearing:** the owner hears English for the Chinese parts; the phone plays Chinese for the English parts. Both are right.
- **Needs E1**: source text per piece of script, not per utterance.

### 11.8 Case 6: two people talking at once (`live-27`)

- **Each chunk stays whole and in one language; chunks are ordered by when they began.** When a second person starts while the first is mid-chunk, the second person's chunk opens below the newest chunk, after a turn gap. The first person's open chunk keeps growing in place, and the column above the newest chunk's said line moves up to make room: the anchor rule, so text only ever moves all together. **No characters are ever interleaved.**
- **Focus:** both open chunks are in the being-said tones; everything else takes the said tones. When one stops, its chunk takes the said tone when the next chunk opens.
- **Hearing:** in the `simultaneous` tier both voices play at once (English in the owner's ear, Chinese from the speaker); in `switching`, first come, first served (live-engine §4.2).
- **Needs E1.** Today both voices arrive in one voice-activity utterance, and the engine keeps one session's text. **Unverified:** whether Gemini's input transcription keeps both overlapping voices at all. Record two people and probe it.

### 11.9 Case 7: speech that is not part of the conversation (`live-28`)

A drama on someone's phone, a TV, a call in Chinese in the next room: by language it looks like a roommate, so Ting will transcribe and translate it.

- **When another app on this iPhone plays sound**, Ting stops by itself. Ting's audio session (`.playAndRecord`, no mixing) is interrupted when another app starts audio; today that silently stops the engine. The engine reports the interruption instead (**E3**). Live shows the paused control with the reason in the ear row, "Paused while another app plays sound" (a blocked reason, allowed text), and resumes when iOS ends the interruption.
- **For sound from anything else** (a TV, another phone, a call across the room), the one step is the listen control: one tap pauses (`live-06`). Translation voices stop at once and queued audio is dropped. One tap resumes.
- **Learning.** Speech in a stretch where the owner took no part (no turn and no acknowledgement from them within 2 minutes either side) does not count toward "heard at home", and its words are not spotlight candidates. It stays in History, searchable and saveable, and the owner can delete the conversation there. This needs no extra control.
- **With speaker recognition:** a voice that never exchanges turns with the owner becomes "Speaker 3" and falls under the same learning rule.

### 11.10 Case 8: the same at the one size

There is one size now (10.16), and every mockup here is at it, so no separate check is needed. What the size changes for mixed language: the 20-em cap means a sentence with a brand or a time in it closes a little sooner (`live-21`, `live-para-17`). The owner's Chinese lead holds 10 characters a line, so it runs to a second line more often than their English. The acknowledgement line is 20 pt (English) or 24 pt (Chinese), clearly smaller than a lead line, and the same size as a secondary line, but with no lead line above it.

### 11.11 Case 9: acknowledgements while someone else is still talking

Owner, 2026-12-07: "also account for when the other person is just doing confirmations mid way through other persons speach such as yeah, defiently, hunder prcent, agreed, how the ui would look then". Then: "really, no way, theres infinite so its impossible to account for all, app should be intelligent to just recognize any of them".

**What an acknowledgement is.** It is a short reaction from the other side while the speaker keeps the turn: "yeah", "no way", "that's crazy", "hundred percent", 嗯, 对对对, 真的假的, 不会吧, 我去. It adds nothing to what is being said; it only reacts. Any wording counts, in either language. The app recognises it **by behaviour first and by meaning second**, never from a list of words.

**How it looks** (`live-para-14`, `live-29`, `live-30`, `live-31`):

- **One small quiet line, between the chunk it fell in and the speaker's next chunk.** It is a single line: what was said, with no lead line over it, no translation and no speaker line. English is 20/25 `inkQuiet`; Chinese is 24/32 `inkTertiary` (a learnable word, so it stays legible). It sits 12 under the chunk it fell in (it belongs to that moment) and 16 above the next chunk. It does not open a turn: the speaker's chunks around it stay one turn, with no turn gap. Its language and its lack of a lead line tell whose it is.
- **Several in one gap share the line:** the same listener's reactions between the same two chunks join with " · " ("oh no · seriously?"), each wording once, at most three, the newest last.
- **It is placed only when the chunk it fell in closes**, which happens when the speaker's next chunk opens, or at the pause. It is never inserted into a chunk that is still growing, nothing below it moves, and the speaker's paragraph is never broken up or re-chunked. The wait (usually 1–3 s) also gives the meaning check time to answer before anything is drawn.
- **The focus stays on the speaker.** An acknowledgement is always quiet; it never takes the being-said tone or the rest line.
- **One step away:** tapping a Chinese acknowledgement opens the word sheet (对对对, 没错 and 真的假的 are worth learning). Tapping the owner's English one opens the phrase sheet with the Chinese ZH produced for it (how to say "no way" in Chinese). That text is taken from ZH's transcript; its audio was never played.
- **When "yeah" becomes a real reply** ("yeah, but I think we should call him again", `live-30`): as soon as the speech passes the behaviour limits, it is a turn. If its line was already placed, the line stays exactly as it is, and the reply opens directly under it, 16 below, as a normal turn (its Chinese lead, then the rest of the English). Nothing above moves and nothing is restyled. If the line had not been placed yet (the common case), the words simply become the first chunk of the new turn.
- **A short answer to a question is never an acknowledgement** (`live-31`: 你明天上午在家吗？ → "No." is a turn: 不在。 over "No.").

**By behaviour** (instant, on the device, no network). The core computes, for each short utterance from the side that is not holding the turn:

| Signal | Measured from | Token (to tune on real recordings) |
|---|---|---|
| S1 **Other side**: its language (today) or speaker (later) differs from the current turn's | transcript script; later the speaker id | |
| S2 **Short**: speech duration and text length | voice activity; transcript | `ack.maxSpeechMs` 1200; `ack.maxZh` 4 Han characters; `ack.maxEn` 4 words |
| S3 **Inside**: it starts while the turn-holder is speaking, or soon after their last word | voice activity; event times | `ack.gapMs` 700 |
| S4 **The turn-holder keeps the turn**: they never stopped, or they resume soon after it ends | voice activity; their next transcript piece | `ack.resumeMs` 1000 |
| S5 **Not an answer**: the turn-holder's last chunk is not a question (？ or ?, or a final 吗 / 呢 in Chinese) | the closed chunk | |

An acknowledgement is S1 and S2 and S3 and S4 and S5, decided as soon as S4 is seen or `ack.resumeMs` passes. These are signals the engine and core already have (11.1), at about 1 s resolution. The decision does not have to be faster than that, because nothing is drawn until the chunk closes.

**By meaning** (a judgement, not a list). The speech already goes to Gemini for translation. Alongside, **off the audio path**, the core sends the text to a fast text model (a Flash-class Gemini model, the same key): the turn-holder's last chunk in both languages, the short utterance, and what followed it within 2 s. The question is: "does the short line add new content, or does it only react?" The answer is `react` or `content`, with a confidence.

- It does not delay text inside the speaker's own turn: the behaviour guess drives the screen, and the judgement corrects it. Its round trip is estimated at 0.3–0.8 s (unmeasured), usually inside the wait before placement. It does delay a **short line of its own** (below, "Placed once"): that text is held off screen while the check is in flight, at most 1.2 s (`REACTION_HOLD_MS`); measured with the check answering at its p50 (`holdMs` table below): replies in pieces held 12 of 28, median 249 / worst 496 ms; recorded reactions 8 of 8, 624 ms; recorded statements and replies 1 of 24, 496 ms; blind real turns 18 of 96, 624 ms. The voice of a reaction candidate is held by the engine for the same answer (`docs/live-engine.md`, the reaction guard).
- **The screen never jumps when the judgement changes.** Before placement, the judgement decides. After placement it can only **upgrade**: an acknowledgement judged `content` becomes the start of a turn, exactly as when "yeah" grows. A turn already on screen judged `react` stays on screen as a turn; only History and learning record the correction.
- **A short real answer is protected twice**: S5 (it follows a question) and S4 (the asker waits, so they do not resume) both make it a turn, and the judgement can only confirm that.
- **The household's habits:** the core keeps, per speaker (per language today), a count of short reactions the judge confirmed, keyed by their normalised text. A reaction confirmed 3 times or more is accepted at up to 1.5 × the S2 limits, so a roommate's long 真的假的真的假的 still counts. This is learned from the house, not written into the app.

**Sound.** Translating every "yeah" aloud into the other person's ear talks over the speaker. **Recommendation: never voice an acknowledgement.** The listener's reaction is mostly tone, which the speaker already heard; its words are on screen and one tap from the sheet. Change E5 (11.13): the engine holds the translated audio of any utterance that meets S1–S3 until the core's decision (at most `ack.resumeMs` + 200 ms), then drops it for an acknowledgement or releases it for a turn. Its translation arrives 1.2–1.8 s after it was spoken anyway, so for a real short turn the hold rarely adds anything. So the owner's "yeah" plays nothing from the phone, and Lin's 对对对 plays nothing in the owner's ear.

**What is built for sound (round 3, and its addendum).** A reaction in the other language has its translated voice held and then dropped by the engine (E5). The engine drops it on its own only when the line is a reaction by its form ("yeah", 对对对, "really?"); any other short line the speaker talks past ("hundred percent", "definitely", "her phone died") is a candidate whose voice the engine keeps holding until the app has decided the line (`resolveReaction`): dropped when the app says reaction, played at once when it says turn, played when 1.2 s pass from its first voice with no answer. So "hundred percent" said over Lin is not spoken into her ear once the meaning check calls it a reaction; with no meaning check (no key) it is a turn by rule S7 and is spoken, as its text is shown. A reaction in the turn-holder's own language, told apart only by a change of voice, is spoken into the same translation session as the holder (one session per target language), so the engine cannot mute it separately: it may be heard. The recommendation above stands; it is not fully met for same-language reactions.

**Placed once (round 3, reworked round 4).** Owner: "nothing shown ever changes"; reactions never break the speaker's text; "maybe should there be a slight delay until it appears visually so it doesnt change the text midway"; and "every ms counts". The text of a short line that may be a reaction is held off screen until it is decided, at most 1.2 s, then placed once, as a turn or as an acknowledgement, and never reclassified on screen. Its translated voice follows the same decision: the feed tells the engine what the line is as soon as it is decided (`onReactionDecided` → `resolveReaction`), and the engine holds the voice of a line it cannot decide itself until then, at most 1.2 s from the voice's arrival. Lines whose form makes them turns are never held, text or voice.

- **Held only while short in speech (round 4).** Round 3 decided the hold on an utterance's first transcript piece, which is nearly always short, so an ordinary reply ("So I think" … "we should eat together") waited a second off screen until its second piece. A reply's first piece arrives 0.9–1.7 s after its voice began (the recorded runs), while it is still being said; a reaction has usually ended by then. So the feed follows the engine's voice activity (`src/app/speechTrack.ts`: the meter's `isVoice`, 250 ms hangover, about 30 readings a second; the level events' `isSpeechDetected`, 600 ms, on an engine without a meter), joined into the engine's utterances (a new utterance starts only after 600 ms of silence). A line whose voice has gone on longer than a reaction can last (`ack.maxSpeechMs`, 1.2 s) is never held: placed with its first piece when its voice had already run that long, or at the first meter reading after it does. With no voice activity for the line, since round 6 **the transcript's shape** tells: a line whose text already ends its sentence is short and may be held; one that does not is still being said and is placed with its first piece as a turn (below, "The loudspeaker gate").
- **Held:** besides that, a new utterance that is short (S2), whose form neither asks nor tells (S6), from the other side (S1: another language, or with speaker recognition the same language unless both voices are known and equal), within 2.5 s of the floor-holder's last text (S3, the engine's bound on the arrival clock), and not after a question (S5).
- **Decided by:** the engine's reaction event, through the core's rules; with a key, the meaning check's answer, asked at the engine's first report. Round 4: with no check to judge it (no key, quota used up, offline, a failed check), a line that is no reaction by its form is a turn at the engine's first report (S7 decides it whatever the holder does next, so nothing waits); a check that answers `content` makes the line a turn at once; and the holder going on (S4) is also read from voice activity: a new utterance's voice beginning within `ack.resumeMs` (1 s) of the line's end is passed to the core as the engine's `reaction` would be. The engine reports S4 only when the holder's next words are transcribed, 1.1–1.4 s after they begin, which on real arrival timing often fell past the 1.2 s cap. Undecided after 1.2 s: placed as a turn.
- **Placed:** a turn as the newest turn; a reaction as the acknowledgement after the holder's chunk it followed (after the newest chunk of the holder's next turn when that is already on screen, so nothing shown moves), recorded on the holder's line in the log and never logged itself. A turn once on screen stays a turn. A reaction becomes a turn again only by growing past S2 or into words that ask or tell; if its line was already shown, that line stays exactly as it is and the turn opens under it. Its voice follows (round 4): the engine, told `reaction` first, is told `turn` when the line grows, and plays the rest of its voice that arrives from then on (`liveSession.test.ts`: "Yeah," then "Yeah, but I think we should call him again." ends with the engine told `turn`). A turn is never told `reaction`.

**Measured (round 4, `src/app/__tests__/holdMeasure.test.ts`, harness `holdSim.ts`): lines arriving in pieces.** The round 3 table modelled each short line arriving whole in one batch and the holder's next words 0.4 s later; real lines arrive in pieces about a second apart, and the round 4 review showed that the model hid the hold of ordinary replies. Now every line is played the way it arrives:

- **Recorded runs:** five simulator runs of the probe's reaction clips (`tools/live-probe/results/simulator-2026-12-07T09-32-33…`, `09-33-14`, `09-33-50`, `09-34-28`, `15-06-08`; ack-zh-spaced twice, ack-en-spaced, ack-short, ack-questions), extracted into `fixtures/arrivals.json` (`fixtures/extract-arrivals.ts`): every transcript event the engine published, at its recorded time, and each voice's span from the clip's timeline. 41 utterances: 8 reactions, 9 short real turns, 24 statements and replies.
- **Replies in pieces:** every recorded utterance that grows over several pieces and ends long (24), said as a reply 0.6 s after a statement in the other language, plus the review's four probe replies (first piece 0.9 s in, the whole a second later; voice length from the fitted model below).
- **Blind sets:** the 176 short lines of `fixtures/ack-lines.ts` (96 short real turns, 80 reactions), each said 0.7 s after the holder's statement ends, its first piece arriving as the recorded short lines' did (939–1861 ms after their voice began, in turn), the holder going on 0.6 s after it ends; voice length 250 ms + 130 ms a syllable (English) or 100 ms + 160 ms a character (Chinese), fitted on the probe's macOS voices.

Engine model (`holdSim.ts`): a candidate is reported `pending` at its first piece (`turn` at once when its form asks or tells); `turn` when it grows past S2; `reaction` when the holder's next words arrive within 1.5 s of its last piece; else `turn` 700 ms after its voice ends. Meter readings every 33 ms from 40 ms after a voice begins to 250 ms after it ends. With a check, the check answers what the line really is after its measured p50 (624 ms) or p90 (819 ms); its own accuracy is not part of these numbers (no key this round). Wait: from the line's first piece arriving to its placement. Before is the round 3 feed and core (commit b809d0d) on the same harness.

| | Replies in pieces: held, wait median / worst | Recorded: reactions held, median / worst | Recorded: statements and replies held | Blind: real turns held, median / worst | Blind: reactions held, median / worst | Reactions placed as turns (recorded; blind) | Real turns placed as reactions |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Before, no check | 17 of 28, 1000 / 1058 ms | 8 of 8, 1014 / 1084 ms | 1 of 24, 1040 ms | 18 of 96, 849 / 1200 ms | 78 of 80, 802 / 1200 ms | 3 of 8; 49 of 80 | 0 |
| Now, no check | 3 of 28, 218 / 328 ms | 0 of 8 | 0 of 24 | 0 of 96 | 12 of 80, 121 / 343 ms | 3 of 8; 45 of 80 | 0 |
| Before, check at p50 | 17 of 28, 1000 / 1058 ms | 8 of 8, 1014 / 1084 ms | 1 of 24, 1040 ms | 18 of 96, 849 / 1200 ms | 78 of 80, 802 / 1200 ms | 0 of 8; 9 of 80 | 0 |
| Now, check at p50 | 12 of 28, 249 / 496 ms | 8 of 8, 624 / 624 ms | 1 of 24, 496 ms | 18 of 96, 624 / 624 ms | 78 of 80, 624 / 624 ms | 0 of 8; 2 of 80 | 0 |
| Now, check at p90 | 12 of 28, 249 / 496 ms | 8 of 8, 819 / 819 ms | 1 of 24, 496 ms | 18 of 96, 819 / 819 ms | 78 of 80, 819 / 819 ms | 0 of 8; 2 of 80 | 0 |

- A held reply waits only until its voice passes 1.2 s: 1200 ms less how far into it its first piece came, plus one meter reading (the test asserts this bound for every reply). The 328 ms are the probe's "Oh nice, I", whose first piece comes 0.9 s in; the 496 ms is "My cousin is coming to visit this weekend.", whose first piece came 0.7 s in. With no check, a reply that is no reaction by its form is a turn at the engine's first report and waits nothing.
- Recorded runs, no check: the three reactions placed as turns are "Definitely." twice and 没错。: no reaction by their form, so with no check they are turns (S7), shown and voiced. "Yeah," and "No way." are placed as acknowledgements with no wait: their voice had ended and the holder had gone on before their first piece arrived.
- Blind sets, before: 4 more reactions (oh wow, ugh, seriously, 哎呀呀, 对的对的 against how nice, 离谱 by form) passed the 1.2 s cap waiting for the engine's S4, and with a check 9 did. Reading S4 from voice activity brings them back.
- The review's probe as written (`council/r4-probes/partial.test.ts`) sends no voice activity and no engine report. In round 4 the feed kept the round 3 hold for a line it knew nothing about, and the probe printed 1000 ms; since round 5 it prints 0 ms for all four (nothing known, so not held). With the engine's meter readings the same four replies wait 0–328 ms (the table's replies row).

**Voice wait** (blind sets, the same runs): the voice is modelled to arrive after the line's text by the offsets measured on the recorded probe runs (fastest +564 ms, median of four +750 ms, slowest +1078 ms; docs/live-engine.md §4d); the engine holds it from its arrival until the feed's answer, at most 1.2 s. No real turn's voice is lost in any row.

| | Real turns' voice wait, median / worst (voice at +564 / +750 / +1078 ms) | Reactions whose voice is heard |
| --- | --- | --- |
| Before, no check | 285 / 636, 99 / 450, 0 / 122 ms | 45 of 80 |
| Now, no check | 0 / 0 ms at every offset | 45 of 80 (the ones shown as turns: S7) |
| Now, check at p50 (624 ms) | 60 / 60, 0 / 0, 0 / 0 ms | 2 of 80 (how nice, 离谱: turns by form) |
| Now, check at p90 (819 ms) | 255 / 255, 69 / 69, 0 / 0 ms | 2 of 80 |
| App silent (no answer ever) | 1200 / 1200 ms at every offset (the cap) | 45 of 80 |

**The loudspeaker gate (round 5).** In the default mode (one AirPod and the phone's loudspeaker) the Chinese of every English line plays from the phone, and while it plays the engine mutes its meter (`LiveEngine.measure`: every 16 ms hop that overlaps a window of the phone's own voice; the meter then reports `isPhoneSpeaking` and no voice). The Chinese of an English line starts 1.8–2.5 s after the line began and ends 1.9–4.6 s after it ended (the eight English lines of two recorded `sides` runs, `fixtures/playback.json`), so the roommate's reply to the owner usually begins while the phone still speaks, and a line said then has no voice activity: the feed cannot know whether it is short. Round 4 treated that as short and held it the whole hold (up to 1.2 s, or until the meaning check answered); now it is placed with its first piece as a turn. A line known to be short before the phone began (its voice had ended) is still held; a held line still being said when the phone begins is placed at that reading (`liveSession.test.ts`, "a line begun while the phone speaks…", "a held line whose voice the phone then mutes…", "a short line that ended before the phone spoke…").

Measured on the same three families, each played again with the phone speaking the Chinese of every English line other than the one measured (the holder's statements; in the recorded runs every English statement): one window from the line's onset plus when its first Chinese played to its end plus when its last ended, with the engine's 300 ms tail, cycling through the eight recorded lines (the windows' inner gaps, at most 0.44 s, are not modelled). Every transcript piece is kept: the real engine also drops Chinese captions that arrive under its own Chinese voice and gives the EN session silence then (docs/live-engine.md, "Echo in earsAndSpeaker"), so many of the Chinese lines counted here would reach the feed late or not at all; for the hold this is the least favourable case. A measured line placed as a turn is taken to be on screen at once, so it stays a turn. Round 4 is commit 20a6ac8's feed on the same harness.

| With the phone speaking | Replies in pieces: held, wait median / worst | Recorded: reactions held, median / worst | Recorded: statements and replies held | Blind: real turns held, median / worst | Blind: reactions held, median / worst | Reactions placed as turns (recorded; blind) | Real turns placed as reactions | Blind reactions whose voice is heard |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Round 4, no check | 3 of 28, 218 / 328 ms | 0 of 8 | 0 of 24 | 0 of 96 | 22 of 80, 481 / 1200 ms | 3 of 8; 47 of 80 | 0 | 45 of 80 |
| Now, no check | 3 of 28, 218 / 328 ms | 0 of 8 | 0 of 24 | 0 of 96 | 8 of 80, 113 / 257 ms | 3 of 8; 59 of 80 | 0 | 45 of 80 |
| Round 4, check at p50 | 17 of 28, 624 / 624 ms | 8 of 8, 624 / 1005 ms | 1 of 24, 496 ms | 18 of 96, 624 / 624 ms | 78 of 80, 624 / 1200 ms | 0 of 8; 6 of 80 | 0 | 4 of 80 |
| Now, check at p50 | 7 of 28, 256 / 496 ms | 7 of 8, 624 / 624 ms | 1 of 24, 496 ms | 7 of 96, 624 / 624 ms | 39 of 80, 624 / 624 ms | 1 of 8; 41 of 80 | 0 | 27 of 80 |
| Round 4, check at p90 | 17 of 28, 819 / 819 ms | 8 of 8, 819 / 1005 ms | 1 of 24, 496 ms | 18 of 96, 819 / 819 ms | 78 of 80, 819 / 1200 ms | 0 of 8; 6 of 80 | 0 | 4 of 80 |
| Now, check at p90 | 7 of 28, 256 / 496 ms | 7 of 8, 819 / 819 ms | 1 of 24, 496 ms | 7 of 96, 819 / 819 ms | 39 of 80, 819 / 819 ms | 1 of 8; 41 of 80 | 0 | 27 of 80 |

- With no check a reply that is no reaction by its form is a turn at the engine's first report (S7) in both versions, so the replies row does not change; the three held are English replies to a Chinese statement, which the phone does not speak over in this mode. With a check, round 4 held every Chinese reply said under the phone until the check answered; now none is held.
- The cost is reactions: a reaction said while the phone speaks can no longer wait for its decision, so it is shown as a turn (with a check 41 of the 80 blind reactions instead of 6) and its voice is heard unless the engine drops it by its form (27 of 80 instead of 4). No real turn is shown as a reaction in any row.
- The first table is unchanged by this (re-run): with the meter's readings every measured line's voice is known.

**The transcript's shape when the phone speaks (round 6).** Round 5's cost was too high: a reaction said under the phone's voice was always a turn. With no voice activity the feed still has the transcript's shape. Gemini closes a short line that is already over when its first piece arrives with a sentence mark, and leaves a line still being said open: in the 13 recorded simulator runs (`tools/live-probe/results/simulator-*.json`), 15 of the 18 short lines that were whole at their first piece ended a sentence ("No way.", "Definitely.", 没错。, "Sure.", "Yes.", 不是。, "How much?", "When?", "Really?") and 3 ended on a comma ("Yeah,", 好， twice); of the lines that went on, none did except 可以。, which Gemini revised to 可以， 17 ms later. So, with no voice activity for its end (`liveFeed.ts`, `shortInSpeech`):

- a first piece that already ends its sentence (。？！.?!…) and is within the S2 limits is a short line and is held like any other, until it is decided, its text reopens (可以。 → 可以，, placed at that piece) or grows past S2, or the hold's 1.2 s pass;
- a first piece with no sentence end (a comma included) is still being said and is placed at once, as in round 5;
- voice heard past `ack.maxSpeechMs` before the phone cut the reading still makes the line long (`SpeechTrack.of` now reports how long it was heard before the cut).

The blind sets write most lines with no mark, which is not what Gemini gives, so they are played both ways: as written, and with Gemini's closing mark (a full stop, every sixth line a comma, the rate of the recorded runs; `holdMeasure.test.ts`, `transcribed`). With the phone speaking (`bun test src/app/__tests__/holdMeasure.test.ts`), before is round 5's feed on the same harness:

| With the phone speaking | Replies in pieces: held, wait median / worst | Blind: real turns held, median / worst | Blind: reactions held | Blind reactions placed as turns (written; marked) | Real turns placed as reactions | Blind reactions whose voice is heard (marked) |
| --- | --- | --- | --- | --- | --- | --- |
| Round 5, no check | 3 of 28, 218 / 328 ms | 0 of 96 | 8 of 80 | 59; 59 | 0 | 45 of 80 |
| Round 6, no check | 3 of 28, 218 / 328 ms | 0 of 96 | 8 (written), 19 (marked) of 80 | 59; 50 | 0 | 45 of 80 |
| Round 5, check at p50 | 7 of 28, 256 / 496 ms | 7 of 96, 624 / 624 ms | 39 of 80 | 41; 41 | 0 | 27 of 80 |
| Round 6, check at p50 | 8 of 28, 256 / 496 ms | 7 (written), 15 (marked) of 96, 624 / 624 ms | 39 (written), 72 (marked) of 80 | 41; 12 | 0 | 7 of 80 |
| Round 6, check at p90 | 8 of 28, 256 / 496 ms | 7 (written), 15 (marked) of 96, 819 / 819 ms | 39 (written), 72 (marked) of 80 | 41; 12 | 0 | 7 of 80 |

- **Replies:** no reply waits longer than before. The one more held is 可以，我明天上午都在家。, held 17 ms between Gemini's 可以。 and 可以，. A reply whose first piece is a whole short sentence and whose next piece comes a second later ("好。" … "好。我明天去买。") is held until that piece, at most the 1.2 s hold; none occurs in the recorded runs.
- **Real turns** held with a check wait for its answer (624 or 819 ms), as they do when the phone is silent (18 of 96 in the first table); their voice wait is unchanged (60 / 0 / 0 ms at p50, 255 / 69 / 0 ms at p90) and none is lost. No real turn is placed as a reaction in any row.
- **The 12 reactions still placed as turns with a check:** 6 carry Gemini's comma (好好，, 哎哟，, 那可不，, 可怜，, 好吧，, 真行，), which by shape cannot be told from "Sure," going on; 2 are turns by their own form (how nice, 离谱), as in every row; 4 (好家伙啊, 哎呀呀, 对的对的, 有意思啊) reach the 1.2 s cap because the holder going on is not heard under the phone's voice either and the engine's S4 comes with the holder's next transcript, after the cap. With no check the rest are turns by rule S7, as when the phone is silent.
- **Tests** (`liveSession.test.ts`): a marked reaction under the phone held and placed as the acknowledgement, with the owner's next lines after it; a marked line reopened 17 ms later; a marked line that grows; a comma line placed at once; a line heard 1.3 s before the phone cut it; a marked line cut while short, held then placed at the cap. The first four fail on round 5's feed.
- Not measured: how often Gemini puts the mark on a real phone in a real room (the recorded runs are macOS voices replayed into the simulator), and the engine giving the feed voice activity under the phone's voice (R6-TALKOVER's talk-over detection would; the feed does not depend on it).

Not measured: real voices in a real room (the recorded runs are the probe's macOS voices replayed into the simulator), the meter's readings on a device (the harness models them from the clips' timelines), the real engine and app together on the simulator (no key this round), and a meaning check slower than about 1.2 s, which places the line as a turn.

**Reactions with no meaning check (round 4).** 45 of the blind sets' 80 reactions are still shown and voiced as turns with no check (aha, awesome, 厉害了, 可怜, oof …). The 20 short real turns that are no reaction by their form either ("her phone died", "next door", 外卖到了, 房东来过 …) are said in exactly the same behaviour in these sets (mid-statement, the holder going on), so no behaviour or timing signal separates them there; a line that repeats the holder's last words does not occur among the 45; and a rule that would call an evaluative word a reaction ("awesome", 吓人) is a list of words by another name. Nothing safe was found, so this stays: with no check such a line is a turn, and the cost is that its text and voice are not taken out of the conversation. The Latency page shows when the check cannot answer (Reaction check: No key, Quota used up, Offline, Rate limited, Key refused).

**Test set** for the core owner. Each reaction is said by the other side in two contexts: **D**, in the middle of a statement the turn-holder continues straight after; **Q**, right after a question, and the asker waits. Expected: **D → acknowledgement, Q → turn** for every line in the first two lists. Then the third list, where the expected result is written.

- **English (44):** yeah · yep · yes · mm-hm · uh-huh · right · right, right · totally · definitely · hundred percent · agreed · exactly · true · for sure · wow · oh wow · really? · no way · seriously? · that's crazy · oh no · oh my god · damn · nice · cool · okay · got it · I see · makes sense · fair enough · haha · no kidding · are you kidding · sure · of course · same · me too · ugh · oh · interesting · that sucks · good for you · oh nice · wait, really?
- **Chinese (44):** 嗯 · 嗯嗯 · 对 · 对对对 · 是的 · 是啊 · 好 · 好的 · 行 · 没错 · 真的吗 · 真的假的 · 不会吧 · 我去 · 哇 · 天哪 · 啊 · 哦 · 哦哦 · 原来如此 · 这样啊 · 是吗 · 对啊 · 可不是 · 就是 · 确实 · 有道理 · 太好了 · 厉害 · 牛 · 哈哈 · 不是吧 · 好吧 · 明白 · 懂了 · 了解 · 当然 · 肯定 · 一样 · 我也是 · 天啊 · 太惨了 · 服了 · 绝了
- **Real turns, whatever the context (18):** "no." after 你明天在家吗？ · "at six" after 几点？ · "Tuesday" · "two hundred?" (the asker answers it) · "yeah, but I think we should call him" (grows) · "wait, what did he say?" (the speaker stops to answer) · "no, the other one" · "the blue one" · "I already paid" · 不在 after "are you home?" · 六点 · 在 · 两百块？ · 对，但是我觉得应该再打一次 (grows) · 等一下，他说什么？ · 不是这个 · 我已经付了 · 好啊 after 你要吃吗？
- **Measure:** per language, the share of D lines recognised as acknowledgements; the share of Q lines and real turns kept as turns (this is the one that must be near 100%); and how often the judgement changed the behaviour guess. Record each line in the house, not synthesised; synthetic voices are already known to be mistranscribed (live-engine §9).

### 11.12 What the builders must change

**Learning core (`src/core`):**

- A **turn side** decided at a turn's first chunk: by language today (`'roommate'` for Chinese speech, `'owner'` for English); by speaker once recognition exists. It never changes within a turn, and it sets the lead line (10.17).
- **Which line was said**, per chunk (`said: 'zh' | 'en'`), from the script of its first word that is not an embedded run. It sets the anchor (the said line) and which session's text fills the other line.
- **Embedded runs vs switches** (11.7): a run of the other script under 3 Latin words or 4 Han characters is embedded; a longer one is a switch and closes the open chunk before it.
- **Width in ems** in the chunker (11.4).
- **Two aligners in time order:** EN's text fills the English line of chunks said in Chinese; ZH's text fills the Chinese line of chunks said in English.
- **Acknowledgement detector** (11.11): signals S1–S5 with the `ack` tokens; placement at the close of the chunk it fell in; merging into one line per gap; growth into a turn; never on a reply to a question. The background meaning check, which may only upgrade after placement. The household prior. A unit-test set built from the 106 lines in 11.11.
- **Production events:** a Chinese word the owner said (case 2 and, with speaker recognition, case 4) is recorded as a successful recall; the word sheet's fact line "You said it, 9:42 PM".
- **Participation rule** (11.9): speech with no owner turn or acknowledgement within 2 minutes either side is not counted as heard at home and gives no spotlight candidates.
- No spotlight on Ting's own translations into Chinese (case 3).

**Kit (`src/ui/transcript/`):**

- `TranscriptChunk` takes the side (lead line) and `said` (the anchor).
- `Word.tsx`: a Latin run is one box in the system Latin face at its line's size and weight, with U+2009 thin spaces against Han; tap opens the sentence.
- A new `AckLine`: text and language; 20/25 `inkQuiet` (English) or 24/32 `inkTertiary` (Chinese); 12 above, 16 below; at the 20 edge; tap opens the word or phrase sheet.
- Feed: chunks ordered by opening time across turns (case 6). Two open chunks can both be in focus.

**Live screen:** the ear-row reason "Paused while another app plays sound" with the paused control, driven by E3.

**Tokens (`src/theme/tokens.ts`):** `ack: { maxSpeechMs: 1200, maxZh: 4, maxEn: 4, gapMs: 700, resumeMs: 1000, habitAfter: 3, habitStretch: 1.5, en: t(20, 25), zh: t(24, 32), above: 12, below: 16 }`; `switchRun: { latinWords: 3, hanChars: 4 }`; `participation: { windowS: 120 }`.

### 11.13 What the engine and core owners are asked to change

| | Change | Why | Exact ask |
|---|---|---|---|
| **E1** | Source text per script, not per utterance | A mixed utterance, a switch inside a turn and two people at once each lose one language today | Stop choosing one session's input transcript per utterance. Emit every input-transcription piece with its `language` (from `ScriptFamily`), its session and its timestamp, and let the core merge the two sessions' pieces by script and time (dropping a piece that repeats what the other session already gave in the same script). Keep the per-utterance pick only as the fallback when a piece's script is unknown |
| **E2** | Do not voice a translation to the person who said it (needs speaker recognition) | Case 3: the roommate hears her own English back in Chinese. Case 4: the owner hears their own Chinese back in English, over the reply | Once utterances carry a speaker id, add `mute(session, utteranceId)` (or a rule in the output plan): mute ZH for English said by a roommate, and EN for Chinese said by the owner. Keep both transcripts. Until then, record the behaviour as known |
| **E3** | Report an audio-session interruption as a paused state with a reason | Case 7: another app's audio stops Ting silently | On `AVAudioSession.interruptionNotification` began, emit state `paused` with `issue: 'otherAudio'`; on ended with `.shouldResume`, restart and emit `listening`. Android: audio-focus loss, the same events |
| **E4** | Check EN on English sentences that contain one Chinese word | Case 2: "Can you get me some 酱油?" may come back to the owner in English | Probe it with a recorded sentence. If EN voices it, drop EN audio for utterances whose source is mostly Latin script (a `ScriptFamily` share over 0.7) |
| **E5** | Hold, then drop or release, the voice of a possible acknowledgement | Case 9: a translated "yeah" talks over the speaker | Add `holdVoice(utteranceId)` and `releaseVoice` / `dropVoice` (the switching tier's hold already keeps audio in the voice's own memory). The core calls `holdVoice` for any short utterance inside the other side's speech (S1–S3) and decides within `ack.resumeMs` + 200 ms. Expose voice-activity segments per utterance (start, end) so S3 and S4 can be measured; the 15 Hz level events can serve until then |

## 12. A whole paragraph

Owner, 2026-12-07, on the one size: "but make sure you account for what happens if the person is speaking a whole paragraph" (their original requirement: "they could be telling me paragraphs").

At the one size about three chunks fit, so a long turn without a pause is the hard case. With the lead-line rule it is harder still: the line the owner reads (the English) arrives about 2 s after the Chinese, and it sits at the top of its chunk, so it is the first part to leave. It was designed by simulating one paragraph on the real layout every 0.1 s.

### 12.1 The paragraph and the timing model

Lin answers the owner's "What happened?" with 11 sentences in one breath: 175 characters, 16 chunks, about 42 s (the washing machine broke, the landlord did not answer, someone comes at ten, can the owner let him in, last time it cost two hundred). The words, the chunk breaks (the chunking rule's own output, with the 20-em cap), the English and the timings are in `build.mjs` (`PARA_WORDS`, `PARA_EN`, `PT`).

| Model value | Used | Source |
|---|---|---|
| Speech pace | 4.8 characters a second; 0.15 s after a comma, 0.35 s after a sentence | A natural Mandarin pace is roughly 4–5 characters a second (the brief) |
| Chinese text on screen | 0.9 s after the word is spoken; final 0.3 s later | live-engine §1: input text first appears 0.8–1.6 s after the speaker starts; a word is final once the next text arrives or 300 ms pass (10.3) |
| English text | word by word, 2.0 s behind the speech it translates | live-engine §1: output text 1.2–1.8 s after speech starts, in batches about once a second; the brief: about 2 s |
| Reading | 15 characters a second, at least 1.5 s | Subtitle guidance for adults is about 15–20 characters a second (BBC: 160–180 words a minute; Netflix English: 20 characters a second); cited from memory, not re-checked. The low end is used because the owner is also listening |
| English height before it arrives | 4.2 English characters per Han character, 25 a line at 28 pt | measured on this paragraph's own translations |

There are two ways to judge whether a chunk's English can be read before it leaves:

- **Subtitle model (used for the rule):** the English is read as it arrives. It must stay in the clear area until the later of 1 s after its last word and its full reading time counted from its first word. This is its **read-by** time.
- **Strict model (reported):** the full reading time counted only after the last word.

### 12.2 The storyboard (`live-para-01` … `live-para-11`)

| Frame | At | Being said (on the rest line) | Its English (the lead, above it) | Earlier chunks (said tone) | Dissolving into the top edge |
|---|---|---|---|---|---|
| `live-para-01-t4` | 4 s | chunk 1 (two Chinese lines) | arriving, two lines ("…the washing machine" + "broke") | none | the owner's "What happened?" |
| `live-para-02-t8` | 8 s | 3 (衣服和水全在里面。) | arriving ("with" + "the clothes") | 1 (spotlight 洗衣机), 2 | nothing |
| `live-para-03-t12` | 12 s | 5 (他一直没接。) | arriving ("and" + "he") | 3, 4 (spotlight 房东) | 2 |
| `live-para-04-t16` | 16 s | 6 (two lines, with 王先生 and 十点) | arriving, three lines | 4, 5 | 3 |
| `live-para-05-t20` | 20 s | 8 (没办法在家…) | **not yet: its line reserved** | 6, 7 | up to 5 |
| `live-para-06-t24` | 24 s | 10 (如果你在的话，) | first words | 8, 9 | 7 (spotlight 开会) |
| `live-para-07-t28` | 28 s | 12 (修好了你…) | reserved | 10 (spotlight 帮), 11 | 9 |
| `live-para-08-t32` | 32 s | 13 (spotlight 中午) | arriving | 11, 12 | 10 |
| `live-para-09-t36` | 36 s | 15 (这次…) | reserved | 13, 14 | 12 |
| `live-para-10-t40` | 40 s | 16 (要是他还要…) | reserved | 14, 15 | 13 |
| `live-para-11-pause` | 44.1 s | the pause: the whole turn at full ink | complete | 14, 15, 16, and the gloss 收钱 under 16 | everything before 14 |

In every frame the eye has one place to go: the white English line nearest the rest line, with the Chinese being said under it or just below. Two chunks sit above in the said tone, and older ones go out of focus into the top edge.

### 12.3 Measured (`checks/para-measure.json`)

The real layout at every 0.1 s, placed by the rule in 12.4. "Clear" means the chunk's top (its English) is below the 72 pt edge band. "On screen" means its bottom has not left the top of the area. "Top at open" is in the 631 pt area, where the rest line is 359.

| Chunk | Chinese | Opens (s) | Top at open (pt) | English first / done (s) | Clear for (s) | On screen for (s) | English clear after its last word (s) | Reading needs (s) | Read by (s) | Subtitle model | Strict model |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 跟你说，今天下午洗衣机又坏了。 | 1.1 | 158 | 2.4 / 4.9 | 5.7 | 9.5 | 1.9 | 3.7 | 6 | yes | no |
| 2 | 我洗到一半它就停了， | 4.3 | 259 | 5.5 / 7.1 | 6.3 | 7.9 | 3.5 | 2.3 | 8.1 | yes | yes |
| 3 | 衣服和水全在里面。 | 6.6 | 359 | 7.5 / 8.9 | 5.6 | 9.9 | 3.3 | 2.7 | 10.1 | yes | yes |
| 4 | 我给房东打了三次电话， | 8.4 | 359 | 9.6 / 11.3 | 7.4 | 11 | 4.5 | 2.3 | 12.3 | yes | yes |
| 5 | 他一直没接。 | 10.6 | 359 | 11.7 / 12.5 | 5.9 | 9 | 4 | 1.5 | 13.5 | yes | yes |
| 6 | 后来王先生发微信说明天上午十点找人来修。 | 12.2 | 359 | 13.1 / 16.8 | 7.4 | 10.4 | 2.8 | 5.2 | 18.3 | yes | no |
| 7 | 可是我明天上午要去公司开会， | 16.5 | 359 | 17.5 / 19.9 | 6.1 | 9.3 | 2.7 | 3.5 | 20.9 | yes | no |
| 8 | 没办法在家等。 | 19.6 | 359 | 20.2 / 21.3 | 6.2 | 8.2 | 4.5 | 1.6 | 22.3 | yes | yes |
| 9 | 你明天在家吗？ | 20.7 | 359 | 21.9 / 22.9 | 5.1 | 9.4 | 2.9 | 1.7 | 23.9 | yes | yes |
| 10 | 如果你在的话，能不能帮我开一下门， | 22.6 | 359 | 23.6 / 26.5 | 5.4 | 9.5 | 1.5 | 2.8 | 27.5 | yes | no |
| 11 | 让他进去看看？ | 25.8 | 359 | 26.8 / 27.9 | 6.3 | 9.9 | 4.2 | 2 | 28.9 | yes | yes |
| 12 | 修好了你给我发个消息就行， | 27.8 | 359 | 28.6 / 30.8 | 7.5 | 10.5 | 4.5 | 2.7 | 31.8 | yes | yes |
| 13 | 我中午回来再洗。 | 30 | 359 | 31.1 / 32.4 | 5.7 | 9.3 | 3.3 | 2.8 | 33.9 | yes | yes |
| 14 | 对了，上次修的时候他收了我们两百块， | 32 | 359 | 33 / 36.2 | 7.3 | stays | 3.1 | 3.5 | 37.2 | yes | no |
| 15 | 这次应该不用钱，因为才过了一个月。 | 35.7 | 359 | 36.6 / 39.6 | stays | stays | stays | 3.7 | 40.6 | yes | yes |
| 16 | 要是他还要收钱，你就说等我回来跟他说。 | 39.3 | 359 | 40.2 / 43.7 | stays | stays | stays | 4.2 | 44.7 | yes | yes |

- **Each chunk stays clear for 5.1–7.5 s and on screen for 7.9–11 s.** Its English stays clear for 1.5–4.5 s after its last word, and 3.9–6.7 s after its first.
- **All 16 meet the subtitle model.** Under the strict model five would fall short: chunk 14 by 0.4 s, chunk 7 by 0.8 s, chunk 10 by 1.3 s, chunk 1 by 1.8 s, and chunk 6 (78 characters of English) by 2.4 s. For those, the owner reads as the words arrive, and the same English is in their ear.
- **The newest chunk opened on the rest line at 14 of 16 openings.** Chunks 1 and 2 opened higher, because a conversation starts at the top. The read-by guard never had to lower it in this run.
- **Tried and rejected:** a guard on the strict model (with the Chinese leading, before the lead-line rule) pushed the newest chunk to the floor in 8 of 16 openings, low on the screen. The subtitle model keeps it near the centre and still readable. If the owner finds the English leaving too soon on the phone, the one value to change is `read.cps` (15 → 12), which makes the guard act more often.

### 12.4 The layout rule (replaces the rest-line rule of 10.7 for Live)

At each chunk's opening, the column is placed **once**:

1. **Target:** the new chunk's top (its reserved lead line) on the rest line, 272 above the bottom of the area (y 359 of 631, 57% down). Its said line sits one lead line under it.
2. **Read-by guard:** every earlier chunk whose English is still being read at this moment (its read-by time is later than now) must stay clear of the top edge band. Chunks whose English is still arriving count at their **predicted** English height (4.2 English characters per Han character, 25 a line), so their growth cannot push them out early. If the rest line would push one of them into the band, the new chunk opens lower, just low enough.
3. **Floor:** never lower than 116 above the bottom. That leaves room under the new chunk's top for its reserved lead line (35), 4, two lines of Chinese (68) and 8. If even the floor cannot keep a chunk clear, it goes into the edge (it did not happen in the measured run); the owner can scroll.
4. **Never down, never mid-growth:** the column moves up only at a chunk's opening, and when a lead line above the newest said line gains a line (10.17). Then everything above the said line moves up together by that line. The said line never moves.
5. **At the pause,** the tail is shown whole: if the last chunk and its gloss would pass the bottom, the column moves up just enough. In the measured run it did not need to.

### 12.5 The advance

- **One calm step per chunk.** When a chunk opens, the column moves up once to its new place: one programmatic scroll of the transcript's own scroll view, 280 ms on `glide`, starting on the frame the chunk's first word is laid out. Older text leaves by moving up into the soft top edge, where it goes out of focus and into the black. The edge does that, not an animation. There is no continuous crawl, no line-by-line creep, and no movement of the chunk being said. Nothing already shown re-breaks; a closed chunk never changes (10.3).
- **The other movement is a lead line filling in.** When a lead line gains a second line, everything above the said line moves up by one line, at once, as in 10.5. It happens about once a chunk, always above where the eye rests.
- **Faster than a comfortable step rate.** A sentence end always closes its chunk, however soon after the chunk opened (round 2: the earlier 1.2 s minimum open time, `advance.minOpenS`, put two sentences in one chunk, `live-03`, and Live then split differently from History; it is removed). "好。行。没问题。我来。" said in two seconds is four chunks. The stager opens each only after the one before has finished (`src/app/stage.ts`), so steps never stack: they queue.
- **MOTION.md rule 3 says nothing slides.** A scroll of the scroll view's content is the same movement as the owner's own scroll, not a view sliding, but **the motion owner should add `chunkAdvance` to MOTION.md** as the one sanctioned programmatic scroll (Reduce Motion: instant). The earlier `chunkAdvance` of 300 ms (10.11) becomes 280 ms.

### 12.6 Long sentences (`live-para-15`, `-16`, `-17`)

| Case | Mockup | Result |
|---|---|---|
| A 34-character sentence with **no punctuation and no pause** | `live-para-15-run-on` | The cap cuts it at 19 + 15 characters: 我跟你说那个新来的室友他每天晚上都很晚 / 回来而且回来以后还要洗澡吹头发。 The break falls between 很晚 and 回来, mid-phrase. That is the honest worst case. In real speech the 450 ms pause rule closes at a breath first, and Gemini usually punctuates. Each part's English is three lines |
| **Six short clauses** in one sentence | `live-para-16-clauses` | Three chunks, each closed at the first comma after 8 characters: 周六我们先去超市， / 买完菜回来，你洗菜， / 我切肉，小王做饭，吃完一起打扫。 The name 小王 sits mid-chunk, plain |
| **Numbers, a name and a code** mid-sentence | `live-para-17-numbers-names` | "Amy 说她 12月3号 早上 7点45 的航班，" / "从 JFK 起飞。" Each Latin or digit run is one box with thin spaces, counted by width; the first chunk is 18 ems |

### 12.7 Reading back while the paragraph goes on (`live-para-12-reading-back`)

- The owner scrolls up at 24 s to re-read chunk 6. The rest line lets go, every chunk comes to full ink, and new chunks keep appending below **without moving what the owner is reading** (10.8).
- **"Latest" shows that more has arrived:** it reads "**4 new**" (the chunks opened since the owner scrolled; tabular figures, `en.button`, with arrow.down), counting up while the speaker goes on, and plain "Latest" when nothing new has arrived. It sits on the listen control's axis, outside the scroll area, crisp.
- **The return** is unchanged (10.8): tap it and the newest chunk glides to the rest line; or it returns on its own when the owner has let go, the newest chunk is on screen and 3 s pass.

### 12.8 After the paragraph (`live-para-11-pause`)

- **At the pause** (1.5 s of silence) the whole turn comes to full ink and the column holds still. The tail fits, so nothing moves.
- **The gloss** goes under the Chinese of the chunk holding the most recent spotlight, the one on screen (收钱, chunk 16).
- **One spotlight on screen at a time, so a paragraph gets several.** Within one turn, a new spotlight may be chosen at a sentence end once the previous spotlight's chunk has left the clear area. In this paragraph that gave six (洗衣机, 房东, 开会, 帮, 中午, 收钱). Each new one was chosen with its predecessor's chunk 83–220 pt above the top of the area. A short turn still has one (section 3 unchanged). The earlier spotlights' glosses are kept and show in History, under their chunks.
- **Reviewing the whole paragraph in one step:** scroll up, and every chunk is at full ink. Or open the conversation in History, at the same size, from the top, with every gloss.

### 12.9 The same from the owner, and an acknowledgement inside it

- **The owner's paragraph** (`live-para-13`): the Chinese leads and arrives about 2 s after each English chunk, into its reserved line. The same placement rule applies with the roles swapped; the Chinese read-by times use 15 characters a second, counting each Han character as 3.
- **An acknowledgement inside Lin's paragraph** (`live-para-14-ack`): the owner's "oh no · seriously?" sits between chunks 5 and 6, placed when chunk 6 opened. It counts in the placement rule like any other height.

### 12.10 What the builders must change

- **Tokens:** `rest: { fromBottom: 272, floor: 116 }` (the floor is new; `fromBottomTable` and `minFraction` go); `read: { cps: 15, minS: 1.5, takeInS: 1.0 }` (with English at 4.2 characters per Chinese character, `READING.enPerHan` in the core); `advance: { durationMs: 280, curve: 'glide' }` (`minOpenS` removed in round 2).
- **Core:** each chunk's read-by time (subtitle model) and predicted lead height; the spotlight rule "one on screen at a time" (it needs to know when a chunk leaves the clear area, which the feed reports); (the 1.2 s minimum open time in the chunker was built and later removed, round 2).
- **Feed:** the placement in 12.4 at each chunk opening (target, guard, floor, never down); one scroll per opening; the said-line anchor while lead lines fill; the tail at the pause; "Latest" with the count of new chunks.
- **Prove it on the simulator:**
  1. Add this paragraph to `DemoLiveEngine` as a scripted conversation, with the timings of the model (`PT` in `build.mjs`: word times, English 2 s behind). Better still, use a real probe recording of a roommate's long turn.
  2. Run Live in the demo and record the screen with the device recording tool. Cut a filmstrip at 4, 8, … 40 s and at the pause, and compare it frame by frame with `live-para-01` … `live-para-11`.
  3. Log each chunk's on-screen top and its English's top with timestamps from the layout (one line per layout pass), and run the same measurement as `checks/para-measure.json`. Pass:
     - every chunk meets its read-by time;
     - the newest chunk's top is within 4 pt of the rest line, except where the guard applies;
     - between openings, nothing moves except a lead line filling in above the said line;
     - no chunk ever re-breaks.

### 12.11 The English under each clause, built (round 4)

The owner asked for short chunks, each with its own translation directly under it. On the built paragraph the English used to slip by a clause (10.4: "a look? Once it's fixed," under 让他进去看看？). With the English broken only where its own clauses end (10.4), the paragraph reads, on the design's timing, on 20 variations of it, and in both recordings (`built/motion/after7-voices-para-{dark,light}.mp4`, Release, fixture `voices-para`, 31–39 s; strips `after7-voices-para-*-strip.jpg`):

| Chinese | English over it |
|---|---|
| 你明天在家吗？ | Will you be home tomorrow? |
| 如果你在的话，能不能帮我开一下门， | If you are, could you open the door for me and let him in to take a look? |
| 让他进去看看？ | (none of its own: its English ends the line above; since round 4B it sits as the next line of the Chinese above) |
| 修好了你给我发个消息就行， | Once it's fixed, just send me a message, |
| 我中午回来再洗。 | and I'll come back at noon and wash again. |

The 16 chunks: 0 with English off a clause in both recordings and in every timing tried; the 15 English lines hold exactly their chunks' English (the old rule, on the design's timing: 5 chunks off a clause, 9 of 16 right). The cost is one chunk with no English line of its own where the translator made one sentence of two Chinese clauses; the owner hears it in the voice and reads it in the line above.

**Where that chunk sits (round 4B).** In the round 4 recordings 让他进去看看？ stood alone a chunk gap (28) below 如果你在的话，能不能帮我开一下门，, the same distance as a new chunk, with nothing over it: it read as a chunk whose English had gone missing, a stray line (`built/motion/after7-voices-para-dark.mp4`, 33–36 s). The owner asked for small chunks with the translation as the primary line over what was said; a said line with no primary over it breaks that reading. It belongs to the chunk above: one English sentence over two Chinese clauses. So a chunk the translator joined to the one before (`joined` in the core, `continues` on the kit's chunk) now sits as the next line of the said line above (line boxes touching, as a wrapped line of one chunk), not a chunk gap below it (`TranscriptTurn`). Not when an acknowledgement line or the spotlight's gloss stands under the chunk above: then the chunk gap stays, so the line never reads as part of them.

Nothing shown moves for it: Live draws a chunk's said line only once both its lines are done, and the core decides `joined` before that. Checked on every timing the alignment check tries (`bun tools/reveal-check/align.ts`, which now counts a chunk whose `joined` changes after its said line would show as moved text: 32 joined chunks over the 20 variations, 0 changed; since round 5B, 20 joined, all of them 让他进去看看？, 0 changed) and in Live's pipeline with the stager (`bun tools/reveal-check/simulate.ts`: 1 continuation, 0 changed after the chunk showed). Recorded in both appearances (Release JS bundle in a copy of the Release app, simulator "Ting Motion", fixture `voices-para`, 67 s from launch: `built/motion/after8-voices-para-{dark,light}.mp4`, strips `after8-voices-para-*-strip.jpg`); before and after at the same moment, dark then light, in `built/motion/continuation-r4b-before-after.png`. `measure.ts` on the full recordings (20 frames a second, 3–64 s): in the transcript text below the name line, 0 layout shifts, 0 changed text, 0 partly revealed words in both; at most one word starting per frame; the column's step after the joined chunk still dips the text's brightness by 4–5 %, recovered within 0.6 s (36.2 s dark, 36.8 s light), as in round 4 (36.0 s, 36.65 s). The light run also has a 5 % flash at 8.2 s, while the name line above is changing (8.0 s), which round 4's light run did not show; it was not looked into further.

The recordings, measured as in `docs/MOTION.md` ("The whole paragraph with voices"), are in that section.

## 13. Holding and pressing at the one size

Owner, 2026-12-07: "also make sure hover effects for when your pressing and holding dont look weird and too close to other things".

### 13.1 The held word's band

The finger is on the glass, so whatever answers a hold must sit where the finger is not. An adult fingertip's contact is about 10 mm wide (an approximation, not re-checked). On an iPhone 14, 1 pt is 0.166 mm, so that is about 60 pt (the mockups draw 64). The finger comes from below.

- **The band.** The held line opens a **64 pt** band above itself, top to bottom: 8 clear of the line above (its line box), the peek row of 32 (the pitch line 5, 2, then text at 20/25), then **24** clear of the held line's box. On a roommate's 24 pt Chinese line, the peek's bottom is 41 pt (6.8 mm) above the centre of the held glyph, where the finger touches; on the owner's 34 pt lead line, 47 pt. Either way it is above the fingertip, not under it. On a roommate's chunk the band opens between the English lead and the Chinese, so the English moves up with everything above it.
- **The peek row:** the respelling (20/25, with pitch lines; `accent` for New and Heard, `ink` otherwise); pinyin beside it in Both mode (17/25, `inkTertiary`); 12; the meaning in this sentence (20/25, `inkSecondary`). If it does not fit on one row in 350 pt, the meaning takes a second row and the band is 89 for that hold. The band's height is fixed for the whole hold, set by the widest word on the held line, so sliding never changes it.
- **Two texts never share a place.** The band is real space: the lines above the held line move up by it (at once, a layout change; MOTION.md), so the peek sits in clear black. Nothing below moves. The neighbouring chunks never recede or blur to make room.
- **Sliding** along the line moves the peek word by word: the old peek goes out (`peekOut`, 140 ms), then the new one resolves (`aid`). The band does not move and nothing jumps; only the peek's content and its x change. A selection haptic marks each new word.

### 13.2 Every position (`touch-01` … `touch-05`)

| Position | Rule | Mockup |
|---|---|---|
| **The first holdable line on screen**, near the soft edge | The peek opens in the band above it, which may lie over the soft edge. **The peek is drawn above the soft edge** and is never faded or blurred. The clear area starts 72 pt into the area and the band is 64, so the room is always there. A line that is itself inside the edge band (partly faded) first scrolls down until it is clear (220 ms `glide`), then opens | `touch-01-hold-top` |
| **The last line above the controls** (the newest chunk's Chinese) | The band opens above the held line, between it and its English. The controls and anything below are untouched; the finger covers only empty space under the newest chunk | `touch-02-hold-bottom` |
| **A word at the far left** | The peek starts at the word's first character (x 20) | `touch-03-hold-left` |
| **A word at the far right, or broken across a line end** | The band opens over the line holding the word's first character; the peek is pulled left until it ends at the right margin (x 370) | `touch-04-hold-right` |
| **A two-line Chinese line** | Hold on its first line: the band opens above it (under the English). Hold on its second line: between its two lines. Either way only that one line's band opens | `touch-02`, `touch-04` |
| **A word in the owner's own Chinese** (their lead line, 34 pt) | The same band and peek; the band opens above the Chinese, so the previous turn moves up | `touch-05-hold-owner` |
| **The status area, the ear row, the screen edges** | The peek never leaves the transcript area (y 87 and below, x 20 to 370), so it never reaches the ear row (8 above the area) or the status bar | all |

### 13.3 Pressed states

The owner rejected scale anywhere (MOTION.md rule 2), and a 10% white layer on black is only 1.21:1, so a press is shown **by shape and by ink together**. The pressed element's content goes to full `ink` if it was not already, and the state layer has the element's own shape. That is two cues; neither is a size change. The layer arrives in 90 ms and leaves over 280 ms (`press`).

| Element | Pressed look | Shape, padding | Never touches |
|---|---|---|---|
| **A word in the transcript** (tap, on its way to the sheet) | the held word's **2 pt `ink` underline** under exactly its characters, at once on touch-down. On release the sheet opens, and the underline stays while the sheet is open, marking which word it is about | no layer: a layer behind white glyphs is invisible on black, and a padded one would cover the next character (words have no gaps) | the neighbouring characters; the line below (the underline is 1 pt inside the line box) |
| **A chunk's English** (tap, the sentence) | text to `ink`; layer over its lines | lines' bounds, 8 past each end, 4 above, **0 below** (the Chinese is 4 under it); radius 10; x stays within 12–378 | the Chinese under it, the chunk above |
| **An acknowledgement line, a gloss line** | the same as the English | the same | |
| **Sound pair** (play, play slowly) | a **44** circle, centred on the glyph, not the hit area | the two glyphs are 52 apart, so the two circles are 8 apart | each other |
| **Icon button** (Learn, ⋯, back, search) | circle 48 in a 56 hit area, 44 in 48 | centred on the glyph | the listen control (8 away) |
| **Quick view toggle** | a 44 circle on the glyph; its bar is outside it | | the next toggle (64 apart) |
| **Listen control, pills** | `pressedOnPrimary` over the control's own shape (radius 32 or 20) | no halo, nothing outside the shape | the icon buttons beside it |
| **Text button** ("Latest", "Fix", "Mark known") | text to `ink`; a capsule, label bounds + 12 each side, 40 tall, centred in the 48 hit area | | the bar or sheet edge |
| **Menu row** | the layer fills the row inside the menu's 8 inset, radius 12 | rows are 52 and touch, but only one is ever pressed | the menu's edge (8) |
| **List row** | the layer from x 8 to 382, the row's height, radius 12 | 12 outside the text edge, 8 from the screen edge | the screen edge |
| **Grade bar** (Again, Hard, Good, Easy) | a 56-tall capsule within its own quarter | the quarters are 8 apart | its neighbours |

Mocked: `touch-06-press-word`, `touch-07-press-english`, `touch-08-press-sound-pair`, `touch-09-press-menu-row`, `touch-10-press-grade`.

### 13.4 What the builders must change

- **Tokens:**
  - `readingAid.peekBand` 27 → **64**.
  - Add `peek: { above: 8, row: 32, below: 24, text: t(20, 25), pinyin: t(17, 25), gap: 12, twoRow: 89 }`.
  - `press.circle: 44`; `press.englishPad: { x: 8, top: 4, bottom: 0, radius: 10 }`; `press.rowInset: 8`, `press.rowRadius: 12`.
- **`TranscriptLine`:** the band, with its height fixed per hold; the peek layer above `SoftEdges`; the clamp to the column; the pre-scroll for a line inside the edge band; the underline on touch-down for a tap.
- **Every pressable in the kit:** the content-to-`ink` cue plus the layer in the shape in 13.3. Remove any remaining press scale (DESIGN-SYSTEM 9 said 0.96; MOTION.md already removed it).

## 14. Quick view: one-step toggles for the transcript's layers

Owner, 2026-12-07: "also to make ui simpler we can have toggle buttons to hide or show things such as transliteration, color highlighting, etc".

### 14.1 Which layers get a toggle

Three, named by role, not by language. Fewer is better: each is a layer the owner may reasonably want on or off for a whole conversation, and that the app cannot decide for them.

| Toggle | Symbol | What it switches | Default | Why it earns a toggle |
|---|---|---|---|---|
| **How it sounds** | `abc` | one respelled line under every Chinese line (a roommate's secondary line, the owner's lead line) | off | The owner asked for spellings ("I also want transliterations"), then found an aid on every word unreadable. A full line is the right amount for a learning session, and too much for an ordinary evening. Only the owner knows which evening it is |
| **Word marks** | `highlighter` | the spotlight colour, the practising dots, and the gloss at the pause | on | For a calmer screen, or to see whether they can spot the word on their own. The **gloss goes with it**: it explains the spotlight, and with the colour off it would name a word the owner cannot find |
| **What was said** | `quote.bubble` | the secondary line: a roommate's Chinese, the owner's English | on | Off, the screen is translations only: English for the owner, Chinese for the roommate. That is the simplest Ting can be, for an evening of just talking. The learning layer lives on that line, so it goes with it, and the other two toggles then have nothing to act on in a roommate's chunk |

**Testing yourself (hiding the English) is not a toggle.** Under the lead-line rule the English is the owner's primary line, so hiding it would contradict the rule; testing belongs in Learn, which already hides the meaning until asked.

**What the "etc" should not include:**
- speaker names (already automatic);
- the said tone and the soft edges (layout, not layers);
- the spelling style (a choice made once; it stays in Settings, 14.4);
- text size (the iPhone's setting);
- the voice in the ear (that is the translation itself);
- the reply suggestion (it appears only after a question, rarely).

If the owner asks for another layer, it joins this row; it does not get a new place.

### 14.2 What each looks like (`live-33`, `live-34`, `live-35`)

- **How it sounds, on** (`live-33-sound-on`, a whole paragraph): under each Chinese line, 2 below it, one line of that line's respelling, words separated by a space, with a pitch line over each syllable. 17/22, `inkTertiary`, one step quieter in said chunks (`inkQuiet`). It never sits over each word, so the characters stay evenly set, and it wraps like any line. In a roommate's chunk it sits under the Chinese, at the bottom of the chunk; in the owner's, under the Chinese lead, above their English. The peek, the gloss and the sheet are unchanged.
- **Word marks, off** (`live-34-marks-off`): every word plain; no dots; no gloss. Holding a word still colours its respelling by state, and tapping still opens the sheet.
- **What was said, off** (`live-35-said-off`): a roommate's chunks are their English only; the owner's are their Chinese only; still 28 between chunks and 56 between turns. Holding and tapping words work on the owner's Chinese; a roommate's words are one step away in the sentence sheet (tap the English).

### 14.3 Where they live

- **A row at the top of the ⋯ menu** on Live (`live-32`, `live-11`), and at the top of a History conversation's ⋯ menu (`history-05`). It is one step from the screen, never permanently on it, and it is where Live already keeps everything that is one step away (the route, Search, Phrases, History, Settings).
- **The row:** 56 tall, three toggles across the menu's inner width (64 apart), glyph 22. **On:** the glyph in `ink` with a 16 × 2 bar 6 under it. **Off:** the glyph in `inkQuiet`, no bar. That is two cues (tone and the bar), readable in greyscale, with no label. Each is a switch for VoiceOver ("What was said, on").
- **A tap toggles at once and the menu stays open**, so several can be set in one visit; a tap outside closes it. The transcript re-lays out behind the menu at once, with the newest chunk's said line held where it is. A layout change is allowed because the owner touched something (principle 3). In `live-32` the transcript already shows the menu's states.
- **Rejected places:**
  - a tap on the transcript's empty area: hidden, with no visible state, and it conflicts with closing a peek and with scrolling;
  - a permanent row: it breaks the first principle;
  - Settings only: more than one step, and away from the conversation.

### 14.4 Defaults, persistence, and one place for each choice

- **Defaults** are the calm ones: How it sounds off, Word marks on, What was said on.
- **The choices persist** on the device and apply everywhere the transcript appears: Live and History's conversations. The word sheet, Search and Learn are unaffected.
- **Settings › Reading aid becomes Settings › Spelling** (Sound it out, Pinyin, Both). It chooses how every spelling is written (peek, gloss, sound line, sheet, suggestion), and no longer decides whether anything shows. Showing lives only in the quick view. So each choice has exactly one place.

### 14.5 Effect on layout

With How it sounds on, a roommate's newest chunk is taller under its top: reserved lead 35, 4, two Chinese lines 68, up to two sound lines of 24 (2 + 22 each), 8. So the floor of 12.4 is **164** while it is on. The rest line stays at 272. History is unaffected (no rest line).

### 14.6 What the builders must change

- **State:** `view: { sound: false, marks: true, said: true }` in app storage, read by Live and History. `readingAid` (the setting) is renamed `spelling` and keeps its three values; a stored `none` reads as Sound it out.
- **Kit:**
  - `QuickViewRow`: three `IconToggle`s with the bar; SF Symbols `abc`, `highlighter`, `quote.bubble`.
  - `Menu` gains an optional top row and a "stays open" mode for it.
  - `TranscriptChunk` takes `view`: a `SoundLine` (17/22, the respellings of that line's words, with pitch lines) under each Chinese line when sound is on; no spotlight, dots or gloss when marks are off; no secondary line when said is off.
- **Live:** the ⋯ menu's first row is the quick view; then the route row, Search, Phrases, History, Settings. **History:** the conversation's ⋯ menu gets the same row above Rename and Delete.
- **Settings:** the Reading aid screen becomes Spelling (`settings-07`; the screen is otherwise unchanged).
