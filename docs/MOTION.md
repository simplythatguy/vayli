# Ting motion

How everything in Ting moves, and what never moves. Tokens live in `src/theme/tokens.ts` (`ease`, `choreo`, `press`, `wave`, `softEdge`). The primitives are in `src/ui/motion/` (`Reveal`, `Swap`, `Depth`, the `step*` functions), the native effects in `Modules/MotionKit/`, and `src/ui/MotionLab.tsx` plays the choreographies. Recordings are in `docs/design/built/motion/`.

The owner asked for motion that feels "very beautiful … prestigious and modern and futuristic and for all audiences", with "no slop basic fades, pops, any animation that looks like powerpoints", and suggested "clean blurs that fade in". After seeing the first version run they rejected it (2026-12-07): "the current animation right now is slop, its not clean and aesthetic with the blur vision i was going for, text overlaps each other, has weird powerpoint zoom effect". This document is the stricter language that answer requires. Their first priority is still delay: every ms counts.

---

## 1. The rules

1. **One arrival gesture: the blur resolve.** Content comes into focus where it rests: blur and opacity together, short, with no movement and no scale. It leaves by going out of focus. There is no other way for anything to appear or disappear. Live text uses the same gesture one whole word at a time (section 3, "How text arrives").
2. **No scale and no zoom, anywhere.** Nothing grows, shrinks, zooms or pops: not entrances, not exits, not presses, not the page behind a sheet (it recedes by defocus and dim only). A test fails if any step scales or translates (`src/ui/__tests__/motion-timing.test.ts`).
3. **Nothing slides.** No view moves along the screen as an animation: no sheet sliding up, no menu growing from a corner, no check gliding between options, no peek gliding along a line, no card sliding sideways. The same test scans the kit's sources for any scale or translation call (the Switch handle's size is its state, 13.12, and is one exception). **The one named movement exception is `chunkAdvance`** (calm transcript 12.5): when a new chunk opens, the transcript steps up once, 280 ms on `glide` (or one of the two other step styles in section 3). It is the same movement as the owner's own scroll: the whole column moves as one and nothing moves against its neighbours. It only ever moves up, never while a chunk grows, and under Reduce Motion it is instant. It lives in `src/ui/motion/chunkAdvance.ts`, the only kit file the scan allows a translation in, and a test pins it (up only, 280 ms, `glide`).
4. **Two pieces of text are never visible in the same place at the same time.** Every replacement is either one element refocusing in place (the old content is gone in the same frame and the new one resolves), or strictly out-then-in: the old content goes fully out of focus (opacity 0) before the new content begins (`Swap`). No cross-fade of overlapping glyphs, nothing arriving over something still leaving, no row passing through its neighbour. A colour cross-fade is allowed only when the glyphs themselves did not change.
5. **Calm: few things at once, no cascades.** Siblings arrive together, not one after another; no stagger reads as a run of pops. (Pitch lines and tone traces still draw in time order, left to right, because that is the direction the voice moved.)
6. **Text is readable at once.** Live text is legible on its second or third frame (34 ms on the curve) and sharp by 200 ms. A reveal never holds a word back.
7. **What is on screen never moves.** A word arriving, revising, settling or changing state moves no other word, and never moves itself.
8. **Native path only.** Every frame runs in Core Animation (the iOS render server) or Android's animators. React renders once per change, never per frame.
9. **Reduce Motion keeps the meaning.** Blur is dropped; what remains is an opacity change of at most 200 ms, or an instant change for live text.

### What changed on 2026-12-07 (the owner's rejection)

| Was | Now | Why |
|---|---|---|
| Centred statements arrived from 102% scale (`message`) | Resolve in place, no scale | "weird powerpoint zoom effect" |
| The menu grew from 97% out of the ⋯ corner, rows in a 30 ms cascade (`menu`, `menuItem`) | The panel and its rows resolve in place together | zoom; cascade of pops |
| The word sheet slid up from below and fell away; dragging moved it | It resolves in place and goes out of focus; a downward swipe closes it without moving it | sliding |
| Review cards: the answered one shrank to 97% while the next grew from 103%, overlapping (`recede`, `advance` with a 0.1 s delay) | No scale; the next card is mounted only after the answered one is gone (`ReviewSessionScreen.onGrade` waits for `recede`) and resolves at once (`advance` has no delay) | zoom; overlapping text |
| Every press scaled to 0.97 | The 10% state layer only | zoom |
| The segmented check slid between options | The old check goes, the new one resolves in its option's slot | sliding |
| Staggered arrivals (`message`, `screenContent`, `row`, `answer`, `wordInOrder`, `sheetContent`, `menuItem`) | No stagger | cascade of pops |
| Colour cross-fades ran even when the glyph changed in the same frame (old and new glyph overlapping) | A rewritten glyph refocuses in place; the colour cross-fade runs only on unchanged glyphs | overlapping text |
| The listen control's new label refocused from 35% opacity | From 0 (in place, the old label gone in the same frame) | a ghost of the change |
| Proposed: the held word's peek gliding to the next word (`peekMove`) | `peekOut` then `aid`: the old peek is gone before the new one resolves | sliding; overlap |
| Proposed: the transcript rescale at 35% opacity | Out to 0, re-laid out unseen, back in focus | overlapping text during re-layout |

---

## 2. Tokens

### Curves (`ease`, cubic Bézier, none overshoots)

| Token | Control points | Used for |
|---|---|---|
| `resolve` | 0.16, 1, 0.3, 1 | Arrivals: text, content, statements. About 75% done at a fifth of the duration |
| `glide` | 0.32, 0.72, 0, 1 | Depth (the page receding behind a sheet or menu) |
| `settle` | 0.2, 0, 0, 1 | A change in place: ink, fill, a wipe, a press |
| `depart` | 0.4, 0, 1, 1 | Exits only: gathers speed and is gone |
| `linear` | 0, 0, 1, 1 | Time itself: playback progress |

### Choreography (`choreo`; seconds)

A step has a look (where an arrival starts, or where a departure ends), a duration, a curve and an optional delay. Looks carry only `opacity`, `blur` and the `reveal` wipe: never scale or translation.

| Step | Look | Duration | Curve | Delay |
|---|---|---|---|---|
| `caption` | opacity 0.2, blur 4 | 0.2 | resolve | (no longer used for live text: words resolve natively, section 3) |
| `said` | opacity 0, blur 5 | 0.34 | resolve | a closed chunk's said line, its acknowledgement, a new turn's speaker line |
| `translation` | opacity 0.2, blur 3 | 0.2 | resolve | |
| `revise` | opacity 0.6, blur 2.5 | 0.16 | resolve | |
| `final` | cross-fade (unchanged glyph only) | 0.2 | settle | |
| `mark` | cross-fade (unchanged glyph only) | 0.36 | settle | |
| `aid` | opacity 0, blur 3 | 0.28 | resolve | 0.06 |
| `aidLeave` | opacity 0, blur 3 | 0.3 | settle | |
| `gloss` | opacity 0, blur 6 | 0.42 | resolve | |
| `peekOut` | opacity 0, blur 3 | 0.14 | depart | |
| `rescale` / `rescaleIn` | opacity 0, blur 6 | 0.18 / 0.36 | depart / resolve | |
| `swapOut` / `swapIn` | opacity 0, blur 6 | 0.16 / 0.28 | depart / resolve | |
| `pitch` | reveal 0 (wipe) | 0.3 | settle | 0.1, then 0.07 per syllable in time order |
| `underline` | reveal 0 | 0.42 | settle | |
| `suggestion` | opacity 0, blur 8 | 0.6 | resolve | |
| `sheet` / `sheetLeave` | opacity 0, blur 10 | 0.36 / 0.24 | resolve / depart | |
| `depth` | blur 5, black 40% | 0.44 | glide | |
| `menuDepth` | none (13.9: no scrim; the page stays sharp, live-11) | 0.3 | glide | |
| `sheetContent` | opacity 0, blur 8 | 0.4 | resolve | 0.1 |
| `menu` / `menuItem` | opacity 0, blur 8 / 6 | 0.28 / 0.26 | resolve | |
| `menuLeave` | opacity 0, blur 6 | 0.18 | depart | |
| `snackbar` | opacity 0, blur 6 | 0.32 | resolve | |
| `message` | opacity 0, blur 12 | 0.5 | resolve | |
| `leave` | opacity 0, blur 10 | 0.22 | depart | |
| `screenContent` | opacity 0, blur 8 | 0.42 | resolve | 0.12 |
| `row` | opacity 0, blur 6 | 0.3 | resolve | |
| `answer` | opacity 0, blur 10 | 0.5 | resolve | 0.22 (after the front is gone) |
| `recede` | opacity 0, blur 14 | 0.32 | depart | |
| `advance` | opacity 0, blur 14 | 0.48 | resolve | none: mounted once `recede` has finished |
| `trace` | reveal 0 | 0.5 | settle | 0.09 per syllable in time order |
| `count` | | 0.9 | resolve | |
| `wordInOrder` | opacity 0, blur 10 | 0.5 | resolve | 0.25 |
| `stateChange` | opacity 0, blur 6 | 0.3 | resolve | |

Tests (`src/ui/__tests__/motion-timing.test.ts`) enforce: no step scales or translates; nothing staggers (pitch lines and traces excepted); `answer` waits for `leave`, and `advance` adds no wait of its own; every step that takes something away ends at opacity 0; press feedback never scales; no kit source sets a scale or translation; curves never overshoot; caption timing. `src/ui/__tests__/transcript-hot-path.test.tsx` proves `Swap` shows only the old content until it has gone out, then only the new.

### Press, wave, soft edges

- `press`: the 10% state layer arrives in 90 ms and leaves over 280 ms (`settle`). No scale.
- `wave`: the waiting signal. Light travels across a row of dots every 1.4 s, from 30% to full and back. It replaces every spinner.
- `softEdge`: where a scrolling area has content beyond its top or bottom, that content fades into the page colour over a band (`top` 72, `bottom` 48) and, on iOS, goes progressively out of focus: one continuous variable blur, 8 pt at the edge falling as (1 − t)² to none at the band's inner end (`blur` 8; `MotionBackdrop.setEdgeBlur`, a gradient-masked `variableBlur` filter on one backdrop layer). An edge appears or goes over 0.2 s when content starts or stops being beyond it. Round 3 replaced four stacked strips (8 / 4.5 / 2 / 0.5), whose boundaries drew hard lines across large type ("Sure, I'd love some." cut in half in `live-03`); see "Soft edges, measured" below.

---

## 3. Choreography

### How text arrives (the one way)

The owner, on the first live version: "the animation as the text is generating is so glitchy and not smooth". On the continuous front that replaced it (Release recording): "it looks very choppy, maybe should there be a slight delay until it appears visually so it doesnt change the text midway or?", then "it looks weird how it stops mid word … rather than the letters fading in one by one, just the words fade/blur in one by one that way it doesnt look like lag but its intentional", and "the text coming in from the top and sliding down to its place, i dont want that, it should appear where it needs to right away". The rule they offered is the one built: a slight delay, in exchange for text that never changes and never moves (**settled reveal**).

**Whole words, one at a time, in place.** A word (an English word with its punctuation; a Chinese word as the learning core splits it, punctuation riding with it) shows only when it is complete and settled, and comes into focus as one piece: blur 5 → 0 and opacity 0 → 1 together, 320 ms on `resolve` (legible in its first fifth), no movement, no scale. A word is never shown in part, and nothing sweeps through letters.

**An even cadence, not the network's rhythm.** Words go through a short queue (`Cadence` in `src/app/stage.ts`, tokens `transcript.cadence`): each starts at least 200 ms after it is known (`queueMs`), at an even gap that follows the stream's own word rate (eased, 190–450 ms), shortened gently once more than 3 words wait (each further word by 15%), never under 190 ms; past the 2.5 s lag ceiling the gap eases on down, never under 120 ms (see "Never a burst"). **With the voice:** when the engine's voice marks are flowing (docs/live-engine.md §4h) a lead word resolves no sooner than its translated voice reaches the ear, and a final word waits up to 900 ms (`voiceWaitMs`) for its mark before the cadence releases it anyway; without marks (fixtures, a held voice) the cadence alone paces it. Consecutive resolves overlap slightly (320 ms each at ~200–330 ms apart), so the line reads as one steady flow. The native line starts each word at its exact media time on the render server's clock, so a busy main thread does not make the rhythm uneven.

**One thing grows at a time, into empty space** (the stager, `src/app/stage.ts`):
1. A chunk opens with its **lead line** (the translation) only, as the last thing in the column. Its whole known text is laid out at once in its final place, hidden; words resolve into that layout, so a wrap never moves a word that shows. A word is released only once the core says it is final for this chunk (`ChunkLine.settled`, passed as `TranscriptChunk.leadSettled`; docs/learning-core.md "Settled text and display words"); the stager no longer guesses where the aligner could break. The core settles a word only once no break in the translation could still fall before it: breaks are only where the translation's own clauses end (calm transcript 10.4), and when a better break could still arrive the words after the best one so far wait for it at most 900 ms from the first of them (`CHUNK_RULES.align.waitMs`, the same bound as `voiceWaitMs`). On the paragraph in the fake-clock pipeline (`tools/reveal-check/simulate.ts`, voice marks on) that raised a lead word's wait behind its voice from p95 500 / max 790 ms to p95 710 / max 1,200 ms; the bound is reached once, on the words after "…take a look?". On the owner's Chinese lead the screen also waits out the line's last few characters, which the segmenter can still re-split ("我" → "我们"; the core's settled length does not cover that on a translation line yet).
2. When the chunk has **closed** (its translation complete, what was said final), its **said line** resolves under the lead in one beat (as one piece, 280 ms; a quick word-by-word run was tried as `saidStepMs` and is kept as an option), 60 ms after the lead's last word is half resolved. Its acknowledgement line, if any, resolves with it. Nothing below it exists yet.
3. Only once the said line has **fully** resolved does the **next chunk** open: the column's one step (280 ms), then, as the step ends, its first word. So a boundary is four separate moments that never overlap: the lead's last word starts → (220 ms) the said line starts → (280 ms, its whole resolve) the step starts → (280 ms, the whole glide) the next chunk's first word starts.
4. A new turn's speaker line resolves as the step ends, and its first word one beat (200 ms) later.

**Never a burst** (the owner: "just the words fade/blur in one by one that way it doesnt look like lag but its intentional"; never "a burst of five at once"). Nothing releases more than one word at a time: not a chunk closing, the next chunk being ready, the turn ending, a pause, the app coming back to the foreground, a fixture ending. The rest of a chunk queued when it closes keeps the cadence; the said line and the next chunk wait their turn. When the queue falls so far behind that a word would start more than 2.5 s after it was known (`lagCeilingMs`), the gap keeps easing down in proportion, to 120 ms at the least (`catchUpMs`): an even, faster run of single words that catches up. What used to flush, and what stops it now:
- A word waiting for its turn was hidden only by its animation's backwards fill over a visible model value. Anything that makes the render server drop animations (the row leaving the window, the app going to the background) showed every queued word, and the scheduled said line, in one frame: the "rest of the chunk at once" in `after3-stream-para-dark` at 18.4 s. Now the word (`WordResolve` in MotionKit) and a scheduled arrival (`MotionLayerView`: the said line's acknowledgements, sound line, speaker name) are hidden in the model until their time; the main thread shows them in the model at their time; a dropped resolve is put back on the same clock when the view is in a window again or the app returns to the foreground.
- A turn that first appeared already over (a short turn whose final came with its first text, or events that piled up while the app was busy) was passed through unstaged: all of it at once. Every turn that appears after the stager started is now presented.
- The feed is remounted when the system text size changes; a new stager took the turn in progress as "already there". The stager now lives with the session, not the feed.
- A row re-created mid-resolve restarted every word still resolving at the same moment; a word now continues its resolve on its own clock (a negative delay), and words already shown simply show.
- A new turn's speaker name and its first word resolved in the same frame; they are a beat apart.

The test `never a flush` in `src/app/__tests__/stage.test.ts` follows every word the screen is handed (`RevealTrace`, `src/app/revealTrace.ts`) and fails on two starts in one frame or more than two in 100 ms, on the paragraph, the back-and-forth, a chunk and turn closing all at once, and a 60-word pile-up. The recordings are checked by `bursts` in `tools/reveal-check/measure.ts`.

**The column moves only between chunks.** While following, the newest turn row is at least "its newest chunk's top + the room" tall (`TranscriptTurn` `room`, `REST_ROOM` = 256), and bottom-anchored, so the newest chunk's top sits on the rest line and its growth stays inside the row: the List never re-lays out while a chunk grows. The row grows, and the column steps, only when a chunk opens. List changes are applied without row animation (`replaceData`): an animated update made UIKit slide rows into their new places, which read as text travelling down.

**The step:** the column eases up 280 ms on `glide`, at full ink (the owner chose it: "I want Glide"; the softened and the defocusing variants are gone, recordings `after2-stream-step-*`). The List reaches 320 pt above the transcript area (`OVERSCAN` in `src/screens/live/Feed.tsx`; the area clips it, under the top soft edge), so the rows the List's jump carries past the top are still drawn while the column glides: the top row leaves under the soft edge instead of vanishing in the step's first frame. The next chunk opens only when the said line before it has resolved (all of its 280 ms), so the step never starts while a line is still coming into focus.

**Nothing darkens** (owner: "the black flash after every block is weird, i dont like it, feels laggy"). Stepping through `after2-stream-step-glide` frame by frame at a boundary showed three things changing in the same one or two frames: the chunk just finished dropped from white to the said tone (a 0.2 s ink cross-fade), the turn at the top vanished (the List clipped it at its new offset), and the column began its step; the said line had resolved 130 ms before. Together they read as the whole column blinking darker once per chunk. Now a finished chunk keeps its ink (calm transcript 10.8, superseded), the top row glides away under the edge, and the step is the only change at a boundary. A slow recession (1.6 s, 0.9 s after the next chunk opens) was built and recorded as the alternative; it still overlapped the next step whenever chunks came under 2.5 s apart, so the plain list won.

**Nothing shown changes.** A word whose time has not come can change unseen. If a word already on screen is rewritten, only that word goes out (140 ms) and comes back with its new text; a word that only gains the space before the next word is not a change. Revisions after release on the scripted paragraph and back-and-forth: 0.

**Reduce Motion:** nothing is staged or queued; settled text shows at once, the step is instant. **Android:** the same staging and layout; words with a time simply show (no resolve).

**Never a burst, measured** (Release, iOS simulator; `bursts` in `tools/reveal-check/measure.ts` at 20 frames a second from 3 s; a said line resolving as one piece counts as one start). Recordings `after3-stream-*` (before) and `after4-stream-*` (after):

| | Paragraph, dark | Paragraph, light | Back-and-forth, dark | Back-and-forth, light |
| --- | --- | --- | --- | --- |
| Before: most starts in one frame / in 100 ms | 10 / 10 (18.35 s: 9 lead words and the said line) | 2 / 2 (speaker name with the first word) | 1 / 1 | 1 / 1 |
| Before: largest jump in a lead row's revealed width | 270 pt | 135 pt | 139 pt | 131 pt |
| After: most starts in one frame / in 100 ms | 1 / 1 | 4 / 4 at 12.15 s, a recorder skip* | 1 / 1 | 2 / 2 at 9.70 s, a recorder skip* |
| After: largest jump in a lead row's revealed width | 132 pt (one long word) | 225 pt* | 134 pt | 134 pt |
| After: layout shifts / changed text / row brightness steps | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |

\* **The screen recorder skips.** The release recording build shows the app's own clock in the top corner. At both marked moments it jumps between two consecutive frames that are 50 ms apart in the video (10.28 → 11.03; 7.78 → 8.53): the recorder dropped about 0.75 s and kept its timeline continuous, so words that resolved one by one in that time appear together. Debug logging of the same runs showed every word handed to the native line on time with its own start. Repeated runs of the earlier build showed the same skips at random places, and `after3-stream-para-dark`'s 18.4 s burst has their signature (the recording runs about 3 s behind the app's timeline before it and 1.2 s behind after it). Check a flagged frame against the corner clock before calling it a burst. Every chunk boundary of `after4-stream-para-dark` (14) was stepped through at 15 frames a second: the lead's last word, the said line about 200 ms later, a still moment, the glide over 2 to 3 frames, then the next chunk's first word as the glide ends; nothing at a boundary starts together.

The simulator (`tools/reveal-check/simulate.ts`, the real feed, core and stager on a fake clock) with the core's settled signal (paragraph; before it, the stager's own break guesses): lead word behind its text p50 600 ms, p95 1,000 ms (was 830 / 1,590); the wait to be settled p50 300, p95 700 ms (was 300 / 1,160). With simulated voice marks (each piece heard 600 ms after its text, its mark 220 ms after it): behind the text p50 690, p95 1,080 ms; behind the voice p10 0, p50 90, p95 480 ms (no word ahead of its voice; the median 90 ms is the cadence spacing words that become final together). Back-and-forth: behind the text p50 714 ms; behind the voice p50 114 ms. Shown words revised: 0 on both. Most starts in one 1/60 s frame: 1; in 100 ms: at most 2 (a lead word and the said line).

**Measured before the burst work** (Release, iOS simulator; `tools/reveal-check/measure.ts` on the recordings at 20 frames a second, `tools/reveal-check/simulate.ts` for the delays; recordings `docs/design/built/motion/after2-stream-*`):

| | Before (`after-stream-release`, continuous front) | Paragraph, dark | Paragraph, light | Back-and-forth, dark | Back-and-forth, light |
| --- | --- | --- | --- | --- | --- |
| Layout shifts outside the between-chunk steps | 1 (10 before the step window covered the glide's tail) | 0 | 0 | 0 | 0 |
| Column moves (16 chunks in the paragraph) | 30, of them 19 instant jumps (wraps pushing the column) | 15 glides | 15 | 5 | 5 |
| Shown text that changed | 9 | 0 | 0 | 0 | 0 |
| Partly revealed words | 71 | 0 | 0 | 3* | 3* |
| Word-start interval within a run, p10 / p50 / p90 (ms) | 150 / 200 / 300 | 200 / 200 / 400 | 200 / 200 / 400 | 200 / 250 / 350 | 200 / 200 / 350 |

\* The pixel check splits words at blank columns; Chinese has none between words, so two adjacent Chinese words, one in and one arriving, read as one word half in. Round 3 stepped through all three frame by frame (crops `built/motion/partial-r3-back-*.png`: rows 0.10 s and 0.05 s before the flagged frame, the frame, 0.05 s and 0.10 s after, and 0.7 s later): each is a whole word resolving with the next word not yet started, 还 | 没。, 吃 | 什么？ and 谢谢 | 你！; every character goes from blur to sharp evenly across its width. The tool was fixed, not the app: a blob that arrives unevenly is split at the gaps between its characters, and counts as words resolving one by one (not a partial word) when every character is evenly in across its own width and none is further in than the one before it (`wordByWord` in `measure.ts`). On `after4-stream-back-*` that gives 0 partly revealed words (dark and light). The continuous front it was written to catch (`after-stream-release`) still counts 56 (it counted 71; 15 frames, where the soft front spread evenly over several Chinese characters, now read as characters at different stages).

Delays (the real feed, core and stager on the fixtures' timing model, fake clock; the voice taken as text + 600 ms, the demo engine's measured offset):

| | Paragraph | Back-and-forth |
| --- | --- | --- |
| Lead word behind its text, p50 / p95 | 600 / 1,260 ms | 698 / 1,200 ms |
| … waiting to be settled (could still move chunk) | 300 / 900 ms | 400 / 1,000 ms |
| … in the queue | 280 / 719 ms | 280 / 549 ms |
| Lead word behind its voice, p50 / p95 | 0 / 660 ms | 98 / 600 ms |
| Gap between word starts in a chunk, p50 / p95 | 190 / 400 ms | 320 / 720 ms |
| Said line behind its chunk closing, p50 / p95 | 623 / 1,180 ms | 612 / 800 ms |
| Shown words revised | 0 | 0 |

This table predates round 4's aligner. At commit 67834e6 and after round 5B (which made each chunk's translation its right pair in the owner direction too; calm transcript 10.4) `simulate.ts` gives the same numbers: paragraph, lead word behind its text p50 750 / p95 1,310 / max 1,800 ms, settling 300 / 870 / 1,520, queue 390 / 770 / 1,040, behind its voice 150 / 710 / 1,200, said line behind its chunk closing 520 / 660; back-and-forth, behind its text 800 / 1,200 / 1,280, settling 400 / 1,000 / 1,000, queue 391 / 580 / 749, behind its voice 200 / 600 / 680, said line 618 / 969.

**Brightness** (the luminance check in `tools/reveal-check/measure.ts`: each still row's own ink, p75, followed across every frame pair and across every column step, a change faster than 100% a second or of more than 4% over a step counted; and the brightness of the text below the top edge, a dip or flash of more than 4% that recovers within 0.6 s without new text arriving; since round 5 such a dip counts only when a row that stayed in the area changed, see "The step after a continuation line, round 5"):

| | Paragraph, dark | Paragraph, light | Back-and-forth, dark | Back-and-forth, light |
| --- | --- | --- | --- | --- |
| Row brightness steps, before (`after2-stream-*`) | 28 (25 with the step) | 26 (23) | 11 (9) | 11 (9) |
| Row brightness steps, after (`after3-stream-*`) | 0 | 0 | 0 | 0 |
| Area dips or flashes, before | 1 | 3 | 1 | 1 |
| Area dips or flashes, after | 0 | 1* | 0 | 0 |
| Layout shifts outside steps / shown text changed / partly revealed words, after | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 3† (0 with the round 3 tool) | 0 / 0 / 3† (0) |

The rejected `focus` step measures 22 row steps and 13 area dips (down to 20% of the text's brightness), so the check sees a blink when there is one. \* A 4% shift at 35.1 s, during a step, from the mix of text changing as a three-line lead glides out of the measured region; frame by frame no row changes tone. † As before: two adjacent Chinese words, one in and one arriving, read as one half-in word.

Frame pacing, Release, the paragraph (48 s): 2,873 frames, 0 hitches, 0 dropped, p99 16.7 ms. With the ⋯ menu's material open over the stream: 7 hitches, 9 dropped, p99 16.7 ms, max 59.5 ms. Re-measured on the after4 build (two runs each, the meter starting at launch): the paragraph 1–2 hitches, 2–4 dropped, max 33–77 ms; with the menu open over it 2 hitches, 3–5 dropped, max 49–85 ms, p99 16.7 ms in all. The menu no longer costs measurably more than the stream alone.

**Names arriving and changing mid-stream** (round 2; Release, simulator "Ting Motion", recordings `after5-voices-para-*` and `after5-voices-back-*`, fixtures `voices-para` and `voices-back-stream`: speaker decisions arrive unsure, then confirmed but wrong, then revised, while the text streams; `measure.ts` at 20 frames a second from 3 s). In the transcript text: 0 layout shifts, 0 changed text, 0 partly revealed words beyond the three of the back-and-forth that are the same in `after4-stream-back-*` (the † above), and no burst. Every other item the check lists is on the name line, whose name is meant to change: "Speaker 2 · 11:03 PM" goes out (`swapOut`) and "Lin · 11:03 PM" resolves in its place (`swapIn`, blur and opacity, no wipe), which the check counts as changed text and, on its small glyphs mid-blur, as partly revealed words (paragraph: 1 / 2 / 8 dark, 1 / 1 / 6 light, all on that one row). One "two words in a frame" in the light paragraph at 9.20 s is the screen recorder: the app's corner clock jumps 5.91 → 6.71 between two consecutive frames. The first back-and-forth recording found a real fault: when "This is me" moved to a newer turn, the whole name line swapped out and in, so an unchanged name blinked (a 33 pt row change); the offer now comes and goes on its own and the name swaps only when it changes (`TranscriptTurn`), re-recorded with 0 shifts. "This is me" leaving the older turn is still counted as one change in the dark run (12% of that row): it moves to the newest named turn by design. Fake-clock version of the same streams: `names arriving and changing mid-stream` in `src/app/__tests__/stage.test.ts` (no turn shown changes side, lead or closed chunk; no burst).

**The whole paragraph with voices, round 3** (Release, simulator "Ting Motion", fixture `voices-para`, recorded from launch for 67 s so the paragraph runs to its end at about 48 s and the frame meter's numbers replace the corner clock; `measure.ts` at 20 frames a second from 3 to 64 s on the full-resolution recordings; the 390 pt copies are `built/motion/after6-voices-para-{dark,light}.mp4`, strips of the whole length at one frame every 4 s are `after6-voices-para-*-strip.jpg`):

| | Dark | Light |
| --- | --- | --- |
| Column moves (glides between chunks) / instant jumps | 14 / 0 | 14 / 0 |
| Frames where more than one word starts; most in any 100 ms | 0; 1 | 0; 1 |
| Word-start interval within runs, p10 / p50 / p90 (ms) | 200 / 200 / 400 | 150 / 200 / 350 |
| In the transcript text: layout shifts, shown text changed, partly revealed words | 0, 0, 0 | 0, 0, 0 |
| On the name line ("11:44 PM" → "Speaker 2 · 11:44 PM" → "Lin · 11:44 PM", which is meant to change) | 1 shift, 1 change, 7 partial, 2 brightness steps | 0, 2, 6, 2 |
| Area dips or flashes | 0 | 0 |

Every item the check lists sits on the name line at y 224–226 (checked frame by frame at 6.7–11.1 s: the time alone, then "Speaker 2" resolves in, goes out, and "Lin" resolves in its place; small glyphs mid-blur read as partial words). Measuring the 390 pt copies instead gives the same picture within the tool's noise at that size: one of the 14 glides reads as a one-frame jump in light (the full-resolution run sees it as a 2-frame glide), one 7% dim during a glide in dark, and one change of 16% of a row at the top of the measured region in dark at 43.55 s.

**The whole paragraph with voices, round 4** (the English broken only at its own clauses, calm transcript 10.4 and 12.11; Release JS bundle in a copy of the Release app, simulator "Ting Motion", fixture `voices-para` through `RECORD_FIXTURE`, recorded from launch for 67 s; `measure.ts` at 20 frames a second from 3 to 64 s on the full-resolution recordings; 390 pt copies `built/motion/after7-voices-para-{dark,light}.mp4`, strips `after7-voices-para-*-strip.jpg`). In both, every one of the 16 chunks has its own clause's English over it, and 让他进去看看？ has none of its own (its English ends the line above); the round 3 recordings had "a look? Once it's fixed," (light) and "take a look?" (dark) there.

| | Dark | Light |
| --- | --- | --- |
| Frame meter (48 s of the paragraph): hitches, dropped frames | 5, 12 | 2, 2 |
| Frames where more than one word starts; most in any 100 ms | 1 (22.80 s: "But I have a" shows whole in one frame, right after a step); 5 | 0; 1 |
| Word-start interval within runs, p10 / p50 / p90 (ms) | 200 / 200 / 350 | 200 / 200 / 300 |
| In the transcript text below the name line: layout shifts, shown text changed, partly revealed words | 0, 0, 0 | 0, 0, 0 |
| On the name line (y 224–227, meant to change) | 1 shift, 2 changes, 7 partial, 1 brightness step | 2, 2, 6, 1 |
| Area dips or flashes | 1 (36.0 s) | 1 (36.65 s) |

Not explained by a cause found: the dark run's one-frame "But I have a" (ordered frames at 20 a second: the step ends, then the four words are there at once, then "meeting" resolves on the cadence). The fake-clock pipeline never starts two words in one frame on the same paragraph, the light run did not, and the dark run's meter counted 5 hitches; a busy main thread handing the native line its word times late would show exactly this, but that is not proven. The two dips are the column's step after 让他进去看看？: the said-only chunk is short, so the step moves a whole lead line into the top edge before the next chunk's first word, about 0.2 s later; frame by frame at 10 a second nothing blinks.

**The whole paragraph with voices, round 4B** (a chunk with no translation of its own sits as the next line of the said line above, calm transcript 12.11; recorded the same way as round 4; 390 pt copies `built/motion/after8-voices-para-{dark,light}.mp4`, strips `after8-voices-para-*-strip.jpg`, before and after at 34.5 s in `built/motion/continuation-r4b-before-after.png`). 让他进去看看？ now follows 如果你在的话，能不能帮我开一下门， as its next line, under the one English sentence that translates both.

| | Dark | Light |
| --- | --- | --- |
| Frame meter (48 s of the paragraph): hitches, dropped frames | 8, 11 | 1, 1 |
| Frames where more than one word starts; most in any 100 ms | 0; 1 | 0; 1 |
| Word-start interval within runs, p10 / p50 / p90 (ms) | 150 / 200 / 350 | 200 / 200 / 300 |
| In the transcript text below the name line: layout shifts, shown text changed, partly revealed words | 0, 0, 0 | 0, 0, 0 |
| On the name line (y 224, meant to change) | 1 shift, 1 change, 4 partial, 2 brightness steps | 0, 2, 4, 0 |
| Area dips or flashes | 1 (36.2 s, with the step) | 2 (8.2 s: the measured area includes the name line while "2:01 AM" resolves into "Speaker 2 · 2:01 AM", a 5 % local change; the whole frame does not flash, its average brightness goes 223.2 → 222.3 steadily over those frames as text arrives; 36.8 s, with the step) |



**The step after a continuation line, round 5** (council round 5, UI-1: "the column step after the joined chunk dims text 4–5 % for 0.6 s"). What dims is not text: it is the measure. Its area brightness is the p75 of every text pixel below the top edge, a mix of white lead lines and grey said lines. The step after 让他进去看看？ is a long one (136 pt): it carries the first line of a three-line white lead ("If you are, could you open") under the top edge, so for the 0.2–0.6 s before the next chunk's first word the grey said lines are a larger share of what is left, and the p75 falls. Followed row by row across that step (every text row of the frame before it, found again after the glide), only the line that went under the edge changed (255 → 42 dark, 255 → 46 light, the soft edge doing its job); every row left below the edge kept its ink within 2 % (dark: 251→251, 207→207, 205→207, 212→212, 202→202, 255→255; light: within 1 %). Frames: `built/motion/step-r5-continuation-{dark,light}.png` (every 0.1 s from 0.15 s before the step: the step, the line going under the edge, the next chunk's first word; nothing else changes tone). Nothing in the app was changed for this: a dim would have to be removed, and there is none.

The check now says so (`measure.ts`): an area dip counts only when a row that stayed in the area changed by more than 4 %; a dip with no such row is reported as a change of mix, with how many rows left. On the round 4B recordings (390 pt copies) that turns the step dips at 36.35 s (dark) and 36.90 s (light) into changes of mix; the light copy keeps two 5 % dips at 16.95 s and 28.85 s, each one row 5 % off at 390 pt (200→210, 203→192), which the full-resolution re-recording below does not show.

Re-recorded (Release JS bundle in the installed Release app, simulator "Ting Motion", fixture `voices-para` through `RECORD_FIXTURE`, recorded from launch for 67 s; `measure.ts` at 20 frames a second from 3 to 64 s on the full-resolution recordings; 390 pt copies `built/motion/after9-voices-para-{dark,light}.mp4`, strips `after9-voices-para-*-strip.jpg`):

| | Dark | Light |
| --- | --- | --- |
| Frame meter (48 s of the paragraph): hitches, dropped frames | not read (the recording's last frame still shows the clock at 49.08 s) | 2, 2 (2,874 frames, p99 16.7 ms, max 33.3 ms) |
| Column moves / instant jumps | 15 / 0 | 14 / 0 |
| Frames where more than one word starts | 1 (21.40 s: 2 words; the corner clock jumps 16.18 → 17.08 between those frames, a recorder skip) | 1 (11.30 s: 3 words; the clock jumps 7.96 → 9.66, a recorder skip) |
| In the transcript text below the name line: layout shifts, shown text changed, partly revealed words, row brightness steps | 0, 0, 0, 0 | 0, 0, 0, 0 |
| On the name line (y 224–227, meant to change) | 1 shift, 2 changes, 4 partial, 1 brightness step | 1, 1, 2, 2 |
| Area dips or flashes (a row that stayed changed) | 0 | 0 |
| Changes of mix (no row that stayed changed) | 1 (38.85 s, the step after the continuation line, 5 %; 5 rows followed, 3 went under the edge) | 1 (35.80 s, the same step, 5 %) |

**Round 7, a new Release build** (the line-end keep of round 6 and round 7's core and engine; `bun run nitro-ui ios --build-only --release`, a Release JS bundle with `RECORD_FIXTURE = 'voices-para'` in a copy of that app, simulator "Ting Motion", recorded from launch for 67 s; `measure.ts` at 20 frames a second from 3 to 64 s on the full-resolution recordings; 390 pt copies `built/motion/after11-voices-para-{dark,light}.mp4`, strips `after11-voices-para-*-strip.jpg`, line ends `after11-keep-end-strip.png`). This replaces the Debug `after10` recording, which had NitroUI's "2 Warnings" bar over the listen control (the two warnings: `[platform] secure store … unavailable in this build`, correct on an unsigned simulator build, and NitroUI's Debug-only `[List] Binding row type "turn" at index 0 took 136.9 ms`; the same bind measured in Release is in the next paragraph).

| | Dark (first launch after install) | Light |
| --- | --- | --- |
| Frame meter (48 s of the paragraph): hitches, dropped frames | 9, 15 (2,862 frames, p99 16.7 ms, max 66.4 ms); a second, warm dark run without recording: 0, 0 (2,878 frames, max 16.7 ms) | 1, 1 (2,877 frames, p99 16.7 ms, max 33.3 ms) |
| Column moves | 14 (`measure.ts`); at 60 fps 14 of 20 pt or more, each over 11 frames or more, at most 41 % of its travel in one frame | 14; at 60 fps 14, at most 36 % in one frame |
| `measure.ts` "instant jumps" | 2 (32.60 s and 37.00 s, 19 pt in one frame) | 2 |
| Frames where more than one word starts; most in any 100 ms | 0; 1 | 0; 1 |
| Word starts, p50 / p90 apart | 200 / 350 ms | 200 / 350 ms |
| In the transcript text below the name row: layout shifts, shown text changed, partly revealed words, row brightness steps | 0, 0, 0, 0 | 0, 0, 0, 0 |
| On the name row (y 224–226, meant to change) | 1 shift, 1 change, 2 partial, 3 brightness steps | 1, 1, 3, 3 |
| Changes of mix | 1 (34.95 s, 6 %, with the step after the continuation line) | 1 (36.35 s, 5 %) |
| Line ends kept in pairs | 下门， 百块， 个月。 | the same |

The "instant jumps" are not jumps. Read at 60 frames a second (a pixel-shift scan of each recording from 3 to 64 s), every column move of 20 pt or more in both recordings is a glide over at least 11 frames (about 230 ms, the step's easing; at most 41 % of a move's travel falls in one frame); the two flagged ones are second steps that begin within about 0.6 s of the step before, after the continuation line 让他进去看看？ and after 修好了你给我发个消息就行，, so at 20 frames a second with 0.3 s after a step left out, `measure.ts` sees only one frame of each. after9 counted 15 and 14 moves and no flagged jump; the double steps are new or newly sampled, and are not a regression the owner would see as a jump.

**The first transcript row's bind, Release** (round 7; NitroUI's `List` warns about it only in Debug, where it took 136.9 ms). Measured by timing the same `flushSync` the warning times, in the renderer's `List.tsx`, temporarily for every bind, then restored: the first row (`turn` at index 0) bound in 20.5 ms on the first launch after install and 4.5 ms on the next two launches; every bind of the paragraph (329–332 per run) p50 2.5, p95 6.0–7.2 ms; the most, 52 ms, 44 ms and 39 ms, all on the first launch after install (rebinding the growing paragraph turn), and at most 11.9 ms on the warm runs (6 of 329 over 8.3 ms). So the 137 ms is Debug's cost (unoptimised React, the development checks); on the first frame of a Release launch the row costs one frame at 60 Hz once caches are warm, and one to two frames on a first launch. Not changed. Measured on the simulator on a Mac, not on the iPhone 14.

**Soft edges, measured (round 3).** `tools/reveal-check/seam.ts` finds a hard horizontal line: a pixel row where the picture changes by at least 6 levels from one row to the next along an unbroken run of at least 150 px (50 pt; gaps of up to 4 px bridged, so it crosses the space between characters but not a whole word gap). On the Live captures' top edge band (rows 140–600 px), before (four strips, Debug): 20 of 35 dark and 9 of 35 light captures have one, at y 344 px, where the 8 pt strip ends. After (one variable blur, Release): 0 of 35 in each appearance. The bottom edge of History (`history-02-conversation`) has none after, in either appearance. The remaining hits in the rest of the screens are drawn lines: the listen control's top, Learn's progress bar, the search field's underline, a reading aid's pitch lines; each is in the same place before and after. While content moves under the edge: the full `voices-para` recordings, top band, every frame at 10 a second (760 dark, 790 light): one hit in dark at 38.3 s, the baseline of "take a look?" crossing the band during a glide (a 155 px run, the blurred line's own lowercase baseline; frames 381–385 show no line), and two in light at 1.6–1.7 s, the home screen's launch animation. Before and after crops at 3x (the top half is before, red line, then after): `built/motion/soft-edge-r3-live-03-top-{dark,light}.png`, `soft-edge-r3-voices-confirmed-top-dark.png`, `soft-edge-r3-live-32-top-light.png`, `soft-edge-r3-history-02-bottom-{dark,light}.png`.

The one large lever left is the settle wait: a stable-prefix signal for the translation (which words will stay over which chunk) from the core would remove most of it.

### The calm transcript

- **The gloss** at a pause (1.5 s of silence after a turn with a spotlight) resolves under its chunk's English (`gloss`, blur 6 → sharp, 420 ms); its pitch lines then draw left to right. Live shows it only when the spotlight is in the newest chunk of the newest turn, where it grows into the empty room below; under any earlier chunk it would push the chunks after it, so there it is left to the sheet and History (`LiveFeed.revealGloss`).
- **A chunk opening** (12.5): the column steps up once (`chunkAdvance`, 280 ms, `glide`). NitroUI 0.4.0 has no programmatic scroll and its List moves its anchor at once, so the step is drawn by putting the list's container back down by the jump, on the same main-thread pass, and letting it glide to rest. Between openings nothing moves (section 3).
- **Holding a word** opens a 64 pt band above its row at once (layout, 13.1), and the peek resolves in it (`aid`); its pitch lines draw in. The soft edges stand down while a peek is open, so a peek near an edge is never faded. NitroUI 0.4.0 cannot animate a layout height, so the band itself does not grow; nothing slides either way. Holding another word: the old peek goes out (`peekOut`, 140 ms) and only then does the new one resolve. Closing: the peek goes out (`aidLeave`), then the band closes.
- **Quick view** (14.3): a toggle re-lays out the transcript at once, behind the open menu, with the newest said line held where it is. A layout change the owner asked for; nothing animates.
- **The ear row** resolves in its reserved band (`snackbar`) and goes out of focus after 4 s (`leave`).
- **Soft edges** fade in and out with the scroll position, natively (no React render per frame).

### Listen control

One object that changes state; the five dots are always the same five views.

| State | Look | Motion |
|---|---|---|
| Listening, nobody speaking | white pill, five still dots (whatever the room noise) | none |
| Listening, speech | each bar follows its own frequency band of the engine's meter feed (about 30 a second, engine-shaped attack and release) | each update eases over one feed interval (34 ms, linear), so updates join into one movement; no envelope, no loop |
| Listening, voice stops | the bars settle into five still dots | 320 ms, ease-out; they rise again with the first syllable |
| Connecting / reconnecting | the dots carry the waiting wave, label beside them | wave of light, 1.4 s |
| Paused | outlined, radius 20, mic-slash and "Paused" | radius and fill change in place (critically damped; no scale) |
| Action | white, icon and label ("Add your key") | |

Between states the new content refocuses in place from opacity 0, blur 6 (`stateChange`); the old content is gone in the same frame.

### Word sheet and menu

- **Sheet:** the page behind recedes by defocus and dim only (blur 5, black 40%, `glide`); the panel resolves where it rests (`sheet`). Leaving, it goes out of focus (`sheetLeave`) while the page refocuses. A downward swipe closes it; the panel does not follow the finger. Retargeting (a word tapped in the sheet's sentence) is `Swap`: the old word goes out, then the new one resolves.
- **Saved:** the pill's radius and fill change in place and its label refocuses; the word behind takes its dots in the same moment.
- **Menu:** the page stays as it is (no scrim, 13.9); the panel and its rows resolve together where they rest (`menu`); it goes out of focus to leave (`menuLeave`).
- **Reduce Motion:** opacity only, the page dims without blur.

### Replacing content (`Swap`)

Any content that is replaced by other content in the same place (a card advancing, a message changing, a result list's contents, a label that is not refocused in place) goes through `Swap`:

```tsx
<Swap contentKey={card.id}>…</Swap>
```

The old content goes out (`swapOut`, 160 ms, to opacity 0); only then is the new content mounted, and it resolves (`swapIn`, 280 ms). Children that change under the same key update in place without animation.

### Moving between screens

What NitroUI 0.4.0 permits: `nitro-ui-navigation` presents screens with UIKit's navigation controller on iOS and Fragments on Android. Its stack options are `title`, `headerShown`, `sharedElementId` (UIKit's zoom transition on iOS 18+) and `androidBackTransition`. It has no option for a custom transition on iOS, and its default is UIKit's sideways push, which the owner rejected ("nothing sliding"; round 1 review, APP 2). So Ting patches the package (`patches/nitro-ui-navigation@0.4.0.patch`, applied by `bun install`; `docs/app-shell.md` "Moving between screens"):

- **Push and back are one in-place change.** The screen on top goes out of focus where it stands (`leave`: opacity 0, blur 10, 220 ms, `depart`), and only then the next screen resolves where it stands (`screenContent`: opacity 0, blur 8 → sharp, 420 ms, `resolve`), the whole screen at once, header included. The two are never on screen together; between them the page colour shows. Nothing moves or scales. `src/ui/__tests__/motion-timing.test.ts` checks the patch's numbers against these tokens.
- **The back swipe.** UIKit's edge swipe slides the screen, so the patch turns it off and adds its own left-edge swipe: the finger takes the screen out of focus (half the screen's width = fully out); let go past 40% or with a flick and the previous screen resolves; let go early and the screen comes back into focus (`swapIn`, 280 ms). Measured only without a finger on the simulator (see `docs/app-shell.md`).
- **Reduce Motion:** opacity only, 80 ms out and 120 ms in.
- Pushed screens no longer wrap their content in `Reveal step="screenContent"` (it resolved the body a beat after the header); the transition resolves the whole screen. Their own inner reveals (rows, centred messages) still play when they mount.
- No shared-element zoom anywhere.
- **Android** keeps the package's own Fragment cross-fade (`fade_in` / `fade_out`, no slide); not yet the blur.
- Recordings: `built/motion/nav-before-*.mp4` (platform push) and `nav-after-*.mp4`, both appearances, every push and back; strips `nav-*-strip.jpg`; `built/motion/nav-check.py` finds each screen change in a recording's native frames and reports sideways movement (10 to 21 shifted frames per change before, 0 after, in both appearances).
- First run is its own navigator; finishing it swaps to the app's navigator (a fresh root, no transition), because `navigation.reset` to a one-route stack left the old screen showing on iOS.

### Review cards

- **Reveal the answer:** the front goes out (`leave`), then the answer resolves all at once (`answer`, delayed until the front is gone).
- **Next card:** `recede`; when it has finished the next card is mounted and resolves at once (`advance`). No scale, no slide.
- **Tone result:** per syllable, the owner's trace draws left to right over the target, in time order.
- **Session end:** the title resolves; its number counts up (900 ms, ends exactly on the value); the learned words resolve together.

### Search, saving and sound

- **Results as the owner types:** rows that keep matching never replay; the list's changed contents go through `Swap` (or new rows resolve with `row`, all together). A row that stops matching must not slide through its neighbours: the list re-lays out at once.
- **A row saved:** the save glyph refocuses into a check in place (`stateChange`).
- **Two sound controls:** while a clip plays, a 2 pt line under the glyph draws across at the speed of the audio (linear: it is time).

### First run and centred statements

The block resolves where it sits, all of it together (`message`, no scale). Moving to the next step, the block goes out (`leave`) and only then does the next one resolve. The primary pill does not move.

### Press

Every pressable: the 10% state layer arrives in 90 ms and settles back over 280 ms, in the element's own shape (calm transcript 13.3: a 48 circle in a 56 hit area, 44 in 48, centred on the glyph; a 40-tall capsule for text buttons; the English's lines + 8 each end, 4 above, radius 10). No scale. A word in the transcript takes its 2 pt underline instead (it stays while its sheet is open).

A filled pill and the listen control have no border in their fill colour: the pressed layer greys the fill, and a 1.5 pt border in the resting white stayed behind as a white ring around it (round 3, found with the touch self-test below). Only an outline that is its own state (the paused listen control, a toggled or disabled pill) is a border.

**Seen without a finger (round 3).** `xcrun simctl` cannot hold a touch, so press and hold states are shown by a development switch in MotionKit: launched with `TING_TOUCH_SELFTEST="x,y,down|hold|tap[,delay]"` (`SIMCTL_CHILD_TING_TOUCH_SELFTEST=… xcrun simctl launch …`), the app takes the gesture recognizers of the view under that point and of every view above it and starts them as a resting finger would: `TouchObserver`s report the finger down, a long press that begins on touch-down begins, and with `hold` the word's 0.35 s long press begins after 0.35 s; `tap` makes the nearest tap recognizer recognize (`Modules/MotionKit/ios/TouchSelfTest.swift`). What it shows is each control's own pressed and held state, drawn by the app's own code; it does not show that a real finger reaches the recognizers, and nothing below the recognizers (hit areas, scroll cancelling) is exercised. Captures, both appearances, beside their mockups: `built/touch/touch-01` to `touch-10` and `built/light/touch-*`; `touch-listen-pressed`. The English line is a tap row (a drag that starts on it still scrolls), so a resting finger shows nothing on it; its layer shows only as the tap lands, for 90 ms, before its sentence sheet opens (`touch-07` is that frame, from `built/motion/touch-07-tap-english-dark.mp4`; in light the layer first shows in the same frame the sheet starts to arrive, and that frame is the light capture). A hold on the line that is still being said steps the column up and opens the band above it; a still taken 1.2 s after the hold caught the column mid-step with some words of the line above not yet redrawn, and the recording of the same hold at 60 frames a second shows no such frame, so the captures are taken 3.5 s after the hold.

### Surfaces (the app's material)

Menus, sheets, "Latest" and the floating icon buttons are a low-opacity tint over a light blur of what is behind (`material`, src/ui/Material.tsx). The blur is static: it never animates, and nothing behind it moves because of it. The menu and sheet still arrive by the blur resolve (rule 1). Reduce Transparency and Android: solid tint.

### Waiting

Nothing spins. `Spinner` draws three dots carrying the wave. It appears only after 200 ms.

---

## 4. For the screens

Use only these: `Reveal` (arrive in place), `Swap` (replace out-then-in), `stepOut` + unmount (leave), `Depth` (what is behind a sheet or menu), `SoftEdges` + `useSoftEdges` (scroll edges), `crossfade` only for a colour change of unchanged content. Never `stepTo` a look with scale or translation, never `setScale`/`setTranslation`, no `SharedElement`, no stagger by `order` (it is now 0 everywhere), and no new content mounted while old content in the same place is still on screen.

---

## 5. Technique and OS support

### iOS (minimum iOS 16; every technique works on 16 and later)

`Modules/MotionKit` is a Nitro module with three hybrid objects:

- **`MotionView`** (a container view the renderer mounts like `View`). Its own layer carries opacity, transform, a Gaussian blur and a soft wipe mask. Animations are `CABasicAnimation`s with the token's Bézier (`CAMediaTimingFunction`), so they run in the render server and keep pace while React renders on the main thread. It plays its `entrance` the first time it is in a window (exactly once per view, so recycled list cells and re-renders never replay), and exposes `setLook`, `animateLook`, `crossfade` (a `CATransition` fade of whatever changes in the same frame) and `setWave`. When a view comes to rest the blur filter and mask are removed, so a resolved word costs nothing extra to draw.
- **`MotionBackdrop`**: a backdrop layer that blurs what is behind it, with a black layer that dims it. Used by the sheet and menu. `setEdgeBlur(blur, fromTop)` gives it instead one continuous blur that falls from `blur` at one edge to none at the other: Core Animation's `variableBlur` filter with a 256-row mask image whose alpha is (1 − t)² (only where `CAFilter` lists that type; otherwise the edge is its fade alone). The soft edges use it.
- **`MotionKit`**: the system Reduce Motion setting and its change notification (wired into `src/ui/settings.ts` at startup), a display-link frame meter, a development animation-speed control (window layer speed) for slow-motion review, and "lying flat and still" from Core Motion's gravity vector (`isLyingFlat`, `setLyingFlatListener`; flat after 2 s face up within about 20° and nearly motionless, not flat after 0.5 s tilted past about 32° or moving; the Android version uses the gravity and linear-acceleration sensors with the same hysteresis). `useLyingFlat()` in the kit reads it for the transcript's table size.

**The blur.** iOS has no public API that blurs an arbitrary layer's own content. `MotionView` uses Core Animation's `CAFilter` Gaussian blur on the layer, and `MotionBackdrop` uses `CABackdropLayer`, the same machinery UIKit's visual-effect views and SwiftUI's `.blur` use. Both are reached by name; if either is missing, motion falls back to opacity and wipes, and the backdrop to a plain dim. **Risk:** these are private classes. Ting is a personal build; App Store review can flag the class names. If the app is ever submitted, the fallback is to swap them for public techniques: SwiftUI `.blur` in a hosted text view for words (iOS 16), and `UIVisualEffectView` with an animator for the backdrop (it adds a tint).

**Why not SwiftUI `TextRenderer`.** It needs iOS 18, its animation runs on the main thread (SwiftUI's own display link, competing with React), and each word would need a hosting view. Ting's words are already separate native views, so a per-layer Core Animation effect is cheaper and keeps the "earlier words never re-render" guarantee.

### Android

The same module in Kotlin. Opacity, movement and scale use the view's render properties through `ValueAnimator`s with the token curve (`PathInterpolator`). Blur uses `RenderEffect` on Android 12 (API 31) and later; earlier versions skip it. The wipe is a hard clip that grows left to right (no soft edge). Not yet available on Android: blurring what is behind a view (the backdrop only dims), cross-fades (content changes in one frame) and the animation-speed tool. The animators run on the UI thread, so heavy React work can stutter them, unlike iOS. The Kotlin compiles (the classes were built by an Android debug build on 2026-12-07); it has not been run on an emulator.

---

## 6. Measured (before the strict language, 2026-12-07; re-measured in section 6.1)

On the "Ting Motion" simulator (iPhone, iOS 27.2, 60 Hz), Debug build with the dev server (a Release build was blocked by another unit's in-progress native code; see the report). The frame meter is a `CADisplayLink` on the main thread, the thread that renders React.

| Run | Frames | Hitches (> 1.5 frames) | Dropped | p50 / p95 / p99 / max (ms) |
|---|---|---|---|---|
| Stress paragraph, full motion, cold (first run) | 132 in 2.3 s | 5 | 6 | 16.7 / 16.7 / 38.4 / 55.8 |
| Stress paragraph, full motion, warm (3 runs) | 137, 137, 138 | 0, 0, 0 | 0 | 16.7 / 16.7 / 16.7 / 16.7 |
| Same, Reduce Motion (no entrances), cold then 2 warm | 135, 138, 137 | 1, 0, 0 | 3, 0, 0 | warm: 16.7 throughout |

The motion adds no measurable main-thread cost: the warm runs are identical with and without it. The cold-run hitches appear in both and come from first mounts in a Debug build. Render-server smoothness was judged from the recordings (60 fps captures, inspected frame by frame).

Time to legible for caption text: 34 ms (computed on the `resolve` curve; the recording shows it readable on the third frame).

---


### 6.1 Measured with the strict language

See the INT-LIVE report and `docs/design/built/motion/` for the frame-meter runs on Live (cold and warm, captions streaming and scrolling) and the before/after filmstrips.

### 6.2 Release checks on the simulator (M3, 2026-12-15)

Release builds (`bun run nitro-ui ios --build-only --release`, with `RECORD_FIXTURE` / `RECORD_LAUNCH` set only for the build and put back after), simulator "Ting Motion" (iOS 27.2, 60 Hz), dark appearance, driven and recorded with agent-device (`record start --scope device --hide-touches`).

**The ⋯ menu open over the stream** (`live-para-menu` against `live-para`, the frame meter's 48 s on the corner of the screen):

| Run | Stream alone | Menu open over it |
| --- | --- | --- |
| First launch after install | 8 hitches, 14 dropped, max 60.1 ms (recording on) | 10 hitches, 14 dropped, max 65.5 ms |
| Warm | 1, 2, max 49.9 ms | 1, 2, max 45.3 ms; again 2, 4, max 59.5 ms |

p50 / p95 / p99 16.7 ms in every run (2,851–2,870 frames). The menu costs nothing measurable over the stream alone; the drops are the first launch after an install (caches cold), in both. The "9 dropped" of round 1 is not seen warm.

**The answered review card** (`ReviewSession`, fixture `listenRevealed`, "Good" held 300 ms by agent-device, recording read frame by frame from the encoder's own timestamps: the mean brightness of the Good button and of the card area). Two runs:

| | Run 1 | Run 2 |
| --- | --- | --- |
| Finger down (the press fill appears) | 2.247 s | 2.228 s |
| Finger up (the fill starts to clear) | ≈ 2.53 s | ≈ 2.55 s |
| The card starts to leave | 2.552 s | 2.568 s |
| The card is gone | 2.842 s | 2.862 s |
| The next card starts to resolve | 3.230 s | 3.222 s |

So in Release the answered card leaves within one frame of the finger lifting and is gone 0.31 s later (`recede` is 0.32 s): the "about 0.4 s after lift" seen in Debug is not there. What is there is **0.36–0.39 s of empty screen** before the next card: `ReviewSessionScreen.onGrade` mounts the next card only once `recede` has finished, and that card's `advance` step then waits its own 0.32 s delay (`choreo.advance` in `src/theme/tokens.ts`, the delay that makes `advance` wait for `recede` when both start together). The wait is applied twice. Not changed here (`ReviewSessionScreen.tsx` and `tokens.ts` are another unit's files; `src/ui/__tests__/motion-timing.test.ts` asserts `advance` delay = `recede` duration): either the screen drops its own wait and mounts the next card at once, or the step's delay goes to 0 for this caller. Recordings: `built/motion/m3-review-leave-release.mp4`.

**Fixed (M4, 2026-12-16): the wait is applied once.** `advance` has no delay any more (`choreo.advance` in `src/theme/tokens.ts`); its two callers, `ReviewSessionScreen.onGrade` and `MotionLab`, already mount the next card only when `recede` has finished, which keeps the two cards strictly out then in. The test now asserts `advance` adds no delay. Measured the same way as above (Release, "Ting Motion", dark, fixture `listenRevealed`, "Good" tapped by agent-device, the card area's mean brightness per frame from the encoder's timestamps; the recorder writes a frame only when the screen changes, so the next card began between the last black frame and the first lit one):

| | Before, run 1 | Before, run 2 | After, run 1 | After, run 2 |
| --- | --- | --- | --- | --- |
| The card is gone | 2.410 s | 2.442 s | 2.453 s | 2.445 s |
| Last empty frame | 2.798 s | 2.780 s | 2.483 s | 2.475 s |
| The next card's first frame | 2.820 s | 2.800 s | 2.495 s | 2.488 s |
| Empty screen | 388–410 ms | 338–358 ms | 30–42 ms | 30–43 ms |

What is left is about two frames: the timer firing, React mounting the card and its first drawn frame. In the frames read (`built/motion/m4-review-next-strip.png`: before above, after below) the answered card is fully gone before the next one starts to resolve, in both builds. Recordings: `built/motion/m4-review-next-before-release.mp4`, `m4-review-next-after-release.mp4`.

**MotionText's squashed first frame.** Round 1 saw a new English line drawn squashed for one frame in Release. The cause was found and fixed in round 2 (`196d3ab`): `FlowTextView` redraws when its width changes, and with `contentMode = .redraw` UIKit stretched the old backing store to the new bounds for the frame before the redraw; it is now `.topLeft`, so a stale frame can only be the same glyphs at the same size. Today's Release recording of `live-para` (`measure.ts` at 60 frames a second, 3–49 s, 2,760 frames): in the transcript text 0 layout shifts outside steps, 0 changed text, 0 bursts; the one "partly revealed word" is on the name row (y 224), which is meant to change. Not proven: a build with `.redraw` put back measured the same (0 / 0, one name-row partial), so on this fixture neither the tool nor the old setting shows the squash, and the check cannot be said to catch it. What stands is the reasoning above (with `.topLeft` the backing store is never scaled) and a clean 60 fps recording.

---

## 7. Not good enough yet

- The back swipe is the patch's own edge swipe; the full-width swipe iOS 26 adds is off (it slides).
- The peek band and the gloss change layout at once (NitroUI cannot animate a layout height); rows above jump rather than glide. Nothing overlaps, and nothing slides.
- The private `CAFilter`/`CABackdropLayer` dependency (section 5).
- Android: no backdrop blur, no cross-fade, UI-thread animators; compiled but never run.
