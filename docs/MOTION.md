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
| Review cards: the answered one shrank to 97% while the next grew from 103%, overlapping (`recede`, `advance` with a 0.1 s delay) | No scale; the next card starts only after the answered one is gone (`advance` delay = `recede` duration) | zoom; overlapping text |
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
| `advance` | opacity 0, blur 14 | 0.48 | resolve | 0.32 (after `recede`) |
| `trace` | reveal 0 | 0.5 | settle | 0.09 per syllable in time order |
| `count` | | 0.9 | resolve | |
| `wordInOrder` | opacity 0, blur 10 | 0.5 | resolve | 0.25 |
| `stateChange` | opacity 0, blur 6 | 0.3 | resolve | |

Tests (`src/ui/__tests__/motion-timing.test.ts`) enforce: no step scales or translates; nothing staggers (pitch lines and traces excepted); `advance` waits for `recede`; every step that takes something away ends at opacity 0; press feedback never scales; no kit source sets a scale or translation; curves never overshoot; caption timing. `src/ui/__tests__/transcript-hot-path.test.tsx` proves `Swap` shows only the old content until it has gone out, then only the new.

### Press, wave, soft edges

- `press`: the 10% state layer arrives in 90 ms and leaves over 280 ms (`settle`). No scale.
- `wave`: the waiting signal. Light travels across a row of dots every 1.4 s, from 30% to full and back. It replaces every spinner.
- `softEdge`: where a scrolling area has content beyond its top or bottom, that content fades into the black over a band (`top` 56, `bottom` 40, placeholders until the design's "Chunks" section) and, on iOS, goes progressively out of focus (three backdrop strips, blur 6 / 3 / 1.5 from the edge in). An edge appears or goes over 0.2 s when content starts or stops being beyond it.

---

## 3. Choreography

### How text arrives (the one way)

The owner, on the first live version: "the animation as the text is generating is so glitchy and not smooth". On the continuous front that replaced it (Release recording): "it looks very choppy, maybe should there be a slight delay until it appears visually so it doesnt change the text midway or?", then "it looks weird how it stops mid word … rather than the letters fading in one by one, just the words fade/blur in one by one that way it doesnt look like lag but its intentional", and "the text coming in from the top and sliding down to its place, i dont want that, it should appear where it needs to right away". The rule they offered is the one built: a slight delay, in exchange for text that never changes and never moves (**settled reveal**).

**Whole words, one at a time, in place.** A word (an English word with its punctuation; a Chinese word as the learning core splits it, punctuation riding with it) shows only when it is complete and settled, and comes into focus as one piece: blur 5 → 0 and opacity 0 → 1 together, 320 ms on `resolve` (legible in its first fifth), no movement, no scale. A word is never shown in part, and nothing sweeps through letters.

**An even cadence, not the network's rhythm.** Words go through a short queue (`Cadence` in `src/app/stage.ts`, tokens `transcript.cadence`): each starts at least 200 ms after it is known (`queueMs`, about how far the translated voice runs behind its text), at an even gap that follows the stream's own word rate (eased, 190–450 ms), shortened gently once more than 3 words wait (each further word by 15%), never under 190 ms. Consecutive resolves overlap slightly (320 ms each at ~200–330 ms apart), so the line reads as one steady flow. The native line starts each word at its exact media time on the render server's clock, so a busy main thread does not make the rhythm uneven.

**One thing grows at a time, into empty space** (the stager, `src/app/stage.ts`):
1. A chunk opens with its **lead line** (the translation) only, as the last thing in the column. Its whole known text is laid out at once in its final place, hidden; words resolve into that layout, so a wrap never moves a word that shows. The translation is append-only; a word is released only once it will stay over this chunk (the aligner can move arriving text to the next chunk only from a clause mark, a cue word or 0.9 of the expected length; the stager stops before the first of those).
2. When the chunk has **closed** (its translation complete, what was said final), its **said line** resolves under the lead in one beat (as one piece, 340 ms; a quick word-by-word run was tried as `saidStepMs` and is kept as an option), 60 ms after the lead's last word is half resolved. Its acknowledgement line, if any, resolves with it. Nothing below it exists yet.
3. Only then does the **next chunk** open: the column's one step, then its first word.
4. A new turn's speaker line resolves with its first word.

**The column moves only between chunks.** While following, the newest turn row is at least "its newest chunk's top + the room" tall (`TranscriptTurn` `room`, `REST_ROOM` = 256), and bottom-anchored, so the newest chunk's top sits on the rest line and its growth stays inside the row: the List never re-lays out while a chunk grows. The row grows, and the column steps, only when a chunk opens. List changes are applied without row animation (`replaceData`): an animated update made UIKit slide rows into their new places, which read as text travelling down.

**The step:** the column eases up 280 ms on `glide`, at full ink (the owner chose it: "I want Glide"; the softened and the defocusing variants are gone, recordings `after2-stream-step-*`). The List reaches 320 pt above the transcript area (`OVERSCAN` in `src/screens/live/Feed.tsx`; the area clips it, under the top soft edge), so the rows the List's jump carries past the top are still drawn while the column glides: the top row leaves under the soft edge instead of vanishing in the step's first frame. The next chunk opens only when the said line before it has resolved (80% of its 340 ms), so the step never starts while a line is still coming into focus.

**Nothing darkens** (owner: "the black flash after every block is weird, i dont like it, feels laggy"). Stepping through `after2-stream-step-glide` frame by frame at a boundary showed three things changing in the same one or two frames: the chunk just finished dropped from white to the said tone (a 0.2 s ink cross-fade), the turn at the top vanished (the List clipped it at its new offset), and the column began its step; the said line had resolved 130 ms before. Together they read as the whole column blinking darker once per chunk. Now a finished chunk keeps its ink (calm transcript 10.8, superseded), the top row glides away under the edge, and the step is the only change at a boundary. A slow recession (1.6 s, 0.9 s after the next chunk opens) was built and recorded as the alternative; it still overlapped the next step whenever chunks came under 2.5 s apart, so the plain list won.

**Nothing shown changes.** A word whose time has not come can change unseen. If a word already on screen is rewritten, only that word goes out (140 ms) and comes back with its new text; a word that only gains the space before the next word is not a change. Revisions after release on the scripted paragraph and back-and-forth: 0.

**Reduce Motion:** nothing is staged or queued; settled text shows at once, the step is instant. **Android:** the same staging and layout; words with a time simply show (no resolve).

**Measured** (Release, iOS simulator; `tools/reveal-check/measure.ts` on the recordings at 20 frames a second, `tools/reveal-check/simulate.ts` for the delays; recordings `docs/design/built/motion/after2-stream-*`):

| | Before (`after-stream-release`, continuous front) | Paragraph, dark | Paragraph, light | Back-and-forth, dark | Back-and-forth, light |
| --- | --- | --- | --- | --- | --- |
| Layout shifts outside the between-chunk steps | 1 (10 before the step window covered the glide's tail) | 0 | 0 | 0 | 0 |
| Column moves (16 chunks in the paragraph) | 30, of them 19 instant jumps (wraps pushing the column) | 15 glides | 15 | 5 | 5 |
| Shown text that changed | 9 | 0 | 0 | 0 | 0 |
| Partly revealed words | 71 | 0 | 0 | 3* | 3* |
| Word-start interval within a run, p10 / p50 / p90 (ms) | 150 / 200 / 300 | 200 / 200 / 400 | 200 / 200 / 400 | 200 / 250 / 350 | 200 / 200 / 350 |

\* The pixel check splits words at blank columns; Chinese has none between words, so two adjacent Chinese words, one in and one arriving, read as one word half in. All three are the owner's Chinese lead resolving word by word (好。/ 我们 / 吃 / 什么？), checked frame by frame.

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

**Brightness** (the luminance check in `tools/reveal-check/measure.ts`: each still row's own ink, p75, followed across every frame pair and across every column step, a change faster than 100% a second or of more than 4% over a step counted; and the brightness of the text below the top edge, a dip or flash of more than 4% that recovers within 0.6 s without new text arriving):

| | Paragraph, dark | Paragraph, light | Back-and-forth, dark | Back-and-forth, light |
| --- | --- | --- | --- | --- |
| Row brightness steps, before (`after2-stream-*`) | 28 (25 with the step) | 26 (23) | 11 (9) | 11 (9) |
| Row brightness steps, after (`after3-stream-*`) | 0 | 0 | 0 | 0 |
| Area dips or flashes, before | 1 | 3 | 1 | 1 |
| Area dips or flashes, after | 0 | 1* | 0 | 0 |
| Layout shifts outside steps / shown text changed / partly revealed words, after | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 3† | 0 / 0 / 3† |

The rejected `focus` step measures 22 row steps and 13 area dips (down to 20% of the text's brightness), so the check sees a blink when there is one. \* A 4% shift at 35.1 s, during a step, from the mix of text changing as a three-line lead glides out of the measured region; frame by frame no row changes tone. † As before: two adjacent Chinese words, one in and one arriving, read as one half-in word.

Frame pacing, Release, the paragraph (48 s): 2,873 frames, 0 hitches, 0 dropped, p99 16.7 ms. With the ⋯ menu's material open over the stream: 7 hitches, 9 dropped, p99 16.7 ms, max 59.5 ms.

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

What NitroUI 0.4.0 permits: `nitro-ui-navigation` presents screens with UIKit's navigation controller on iOS and Fragments on Android. Its stack options are `title`, `headerShown`, `sharedElementId` (UIKit's zoom transition on iOS 18+) and `androidBackTransition` (an interpolator for Android's predictive back gesture: `scale`, `translateX/Y`, `opacity`, `cornerRadius`). There is no option for a custom or fade transition on iOS short of patching the package.

- Ting uses no shared-element zoom (none is wired anywhere; the earlier plan for History → conversation and Live → Learn is withdrawn).
- Pushes use the platform push, the quietest transition the framework offers on iOS. A cross-dissolve through blur would need a patch to `nitro-ui-navigation` (a custom `UIViewControllerAnimatedTransitioning`); not done.
- Each pushed screen's content resolves as it lands (`Reveal step="screenContent"`, all at once).
- First run is its own navigator; finishing it swaps to the app's navigator (a fresh root, no transition), because `navigation.reset` to a one-route stack left the old screen showing on iOS.

### Review cards

- **Reveal the answer:** the front goes out (`leave`), then the answer resolves all at once (`answer`, delayed until the front is gone).
- **Next card:** `Swap`, or `recede` then `advance` (which waits for `recede`). No scale, no slide.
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
- **`MotionBackdrop`**: a backdrop layer that blurs what is behind it, with a black layer that dims it. Used by the sheet and menu.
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

---

## 7. Not good enough yet

- iOS screen pushes are the platform push (a sideways slide); a cross-dissolve through blur needs a patch to `nitro-ui-navigation`.
- The peek band and the gloss change layout at once (NitroUI cannot animate a layout height); rows above jump rather than glide. Nothing overlaps, and nothing slides.
- The soft edges' progressive blur is three stepped backdrop strips, not a continuous variable blur (a private `CAFilter` variable blur would be continuous; not used).
- The private `CAFilter`/`CABackdropLayer` dependency (section 5).
- Android: no backdrop blur, no cross-fade, UI-thread animators; compiled but never run.
