# Ting motion

How everything in Ting moves, and what never moves. Tokens live in `src/theme/tokens.ts` (`ease`, `choreo`, `press`, `wave`, and the older `motion` springs). The primitives are in `src/ui/motion/`, the native effects in `Modules/MotionKit/`, and `src/ui/MotionLab.tsx` plays every choreography below. Recordings and filmstrips are in `docs/design/motion/`.

The owner asked for motion that feels "very beautiful … prestigious and modern and futuristic and for all audiences", with "no slop basic fades, pops, any animation that looks like powerpoints", and suggested "clean blurs that fade in". Their first priority is still delay: every ms counts.

---

## 1. Principles

1. **Light resolving out of black.** Things arrive by coming into focus: blur and opacity resolve together, like a lens pulling focus. They leave by defocusing. Nothing flies in.
2. **Optical, not physical.** Ting uses focus, soft masks and depth by defocus. It does not use bounce, overshoot, a scale-up from nothing, wiggle, confetti, a side slide for list items, or spinning. No plain linear fade is used on its own; an opacity change always travels with focus, a wipe or a colour change.
3. **Text is readable at once.** Live text is legible on its second or third frame (34 ms on the curve) and sharp by 200 ms. A reveal never holds a word back.
4. **What is on screen never moves.** A word arriving, revising, settling or changing state moves no other word, and never moves itself. Live text has no translation and no scale.
5. **Every animation says what happened.** Arriving means "new". Refocusing means "this changed". A cross-fade in place means "this is now something else". A wipe from left to right means time (a pitch line, a trace, playback). Depth means "the thing in front is what you are dealing with now".
6. **Calm curves.** Every curve settles without overshoot. Most of the change happens early, then a long soft tail: the eye gets the information first and the polish after.
7. **Native path only.** Every frame of every animation runs in Core Animation (the iOS render server) or Android's animators. React renders once per change, never per frame. A busy main thread cannot stutter an animation.
8. **Reduce Motion keeps the meaning.** Blur, movement, scale and wipes are dropped; what remains is an opacity or colour change of at most 200 ms, or an instant change for live text.

---

## 2. Tokens

### Curves (`ease`, cubic Bézier, none overshoots)

| Token | Control points | Used for |
|---|---|---|
| `resolve` | 0.16, 1, 0.3, 1 | Arrivals: text, content, statements. About 75% done at a fifth of the duration |
| `glide` | 0.32, 0.72, 0, 1 | A surface moving into place: the sheet, cards, the menu, depth |
| `settle` | 0.2, 0, 0, 1 | A change in place: ink, fill, a wipe, a press |
| `depart` | 0.4, 0, 1, 1 | Exits only: gathers speed and is gone |
| `linear` | 0, 0, 1, 1 | Time itself: playback progress |

### Choreography (`choreo`; seconds, points)

Each step has a look (where an arrival starts, or where a departure ends), a duration, a curve, an optional delay and a stagger between siblings.

| Step | Look | Duration | Curve | Delay / stagger |
|---|---|---|---|---|
| `caption` | opacity 0.2, blur 4 | 0.2 | resolve | 0 / 0 |
| `translation` | opacity 0.2, blur 3 | 0.2 | resolve | 0 / 0 |
| `revise` | opacity 0.6, blur 2.5 | 0.16 | resolve | |
| `final` | cross-fade | 0.2 | settle | |
| `mark` | cross-fade | 0.36 | settle | |
| `aid` | opacity 0, blur 3 | 0.28 | resolve | 0.06 |
| `aidLeave` | opacity 0, blur 3 | 0.3 | settle | |
| `pitch` | reveal 0 (wipe) | 0.3 | settle | 0.1 / 0.07 |
| `underline` | reveal 0 | 0.42 | settle | |
| `suggestion` | opacity 0, blur 8 | 0.6 | resolve | |
| `sheet` | (panel moves) | 0.44 | glide | |
| `sheetLeave` | | 0.3 | depart | |
| `depth` | blur 5, black 40% | 0.44 | glide | |
| `menuDepth` | blur 4, black 25% | 0.3 | glide | |
| `sheetContent` | opacity 0, blur 8 | 0.4 | resolve | 0.1 / 0.035 |
| `menu` | opacity 0, blur 8, scale 0.97 | 0.3 | resolve | |
| `menuItem` | opacity 0, blur 6 | 0.26 | resolve | 0.04 / 0.03 |
| `menuLeave` | opacity 0, blur 6, scale 0.98 | 0.18 | depart | |
| `snackbar` | opacity 0, blur 6 | 0.32 | resolve | |
| `message` | opacity 0, blur 12, scale 1.02 | 0.56 | resolve | 0 / 0.08 |
| `leave` | opacity 0, blur 10 | 0.22 | depart | |
| `screenContent` | opacity 0, blur 8 | 0.42 | resolve | 0.12 / 0.04 |
| `row` | opacity 0, blur 6 | 0.3 | resolve | 0 / 0.025 |
| `answer` | opacity 0, blur 10 | 0.5 | resolve | 0 / 0.035 |
| `recede` | opacity 0, blur 14, scale 0.97 | 0.32 | depart | |
| `advance` | opacity 0, blur 14, scale 1.03 | 0.48 | resolve | 0.1 |
| `trace` | reveal 0 | 0.5 | settle | 0 / 0.09 |
| `count` | | 0.9 | resolve | |
| `wordInOrder` | opacity 0, blur 10 | 0.5 | resolve | 0.25 / 0.07 |
| `stateChange` | opacity 0.35, blur 6 | 0.3 | resolve | |

Scale never starts more than 3% from rest (1.02 to 1.03 reads as a lens settling focus, 0.97 as stepping back). Tests enforce this, the curve bounds and the caption timing (`src/ui/__tests__/motion-timing.test.ts`).

### Press, wave and springs

- `press`: scale 0.97 and the 10% state layer arrive in 90 ms and leave over 280 ms (`settle`). The state layer fades rather than snapping.
- `wave`: the waiting signal. Light travels across a row of dots every 1.4 s, from 30% to full and back. It replaces every spinner.
- `motion` (older springs, kept for callers): every damping ratio is now 1, so nothing bounces. `listenMorph` is 0.42 s critically damped (it was 0.6, a visible bounce).

---

## 3. Choreography

Times are from the moment the change reaches the screen.

### Live caption: a word arriving

- **What moves.** The new word only: from a soft blur of 4 pt at 20% opacity to sharp, over 200 ms on `resolve`. Legible at 34 ms (blur under 1.5, opacity over 0.75), on its third frame at 60 Hz. Recorded: the first frame is a dark soft shape, the third is readable, sharp by about 85 ms (`docs/design/motion/cap_word.jpg`).
- **What never moves.** Every other word. The arriving word itself has no translation and no scale. Its box is laid out on its first frame, the same as without motion.
- **Partial text revised** (打 → 打扫): the word refocuses in place from blur 2.5 at 60% over 160 ms.
- **Partial settling to final:** grey cross-fades to its final ink over 200 ms (`settle`). The cross-fade is of the word's own layer, so nothing else is touched.
- **The translation line:** each English word resolves the same way (blur 3, 200 ms) as it arrives; the quiet tail cross-fades to its final grey.
- **Which lines animate.** Only a turn still being spoken (`endedAt` unset). Lines scrolled back into view, History and saved sentences simply are there. `TranscriptTurn` takes `animateArrivals` to override.
- **Many words a second.** Each word animates its own layer; the entrance object is shared by every word (no allocation). The stress run (16 recogniser events a second for a 40-word paragraph) holds 60 fps on the main thread (section 5).
- **Reduce Motion:** text appears whole on its first frame. The final-ink cross-fade stays (colour, not motion).

### Reading aid and pitch line over a New word

When a New word turns final, its aid comes into focus over it (blur 3 → 0, opacity 0 → 1, 280 ms, 60 ms after the glyphs settle). Then each pitch line draws itself left to right, in time order, 70 ms apart per syllable: the voice's movement drawn in the direction it happened. The band was reserved from the first frame, so nothing below or beside moves. In the word sheet and on speaking cards the large pitch lines draw in the same way when the content resolves (`RespelledSyllables drawIn`).

Reduce Motion: the aid fades in over 200 ms with no blur; pitch lines appear drawn.

### A word changing state

New → Heard → Practising → Known. The word cross-fades in place to its new ink over 360 ms: slower than the final settle, so the owner notices their own progress without it being celebrated. When the aid is no longer needed it goes in the same cross-fade. When a word becomes Practising its dotted underline draws in left to right over 420 ms. The word's box and the punctuation after it hold their place (the width lock is on the glyph column; recorded in `marks_strip.jpg`). No burst, no colour flash, no sound.

Reduce Motion: the same cross-fade capped at 200 ms; the dots appear whole.

### Listen control

One object that changes state. The five dots are always the same five views.

| State | Look | Motion |
|---|---|---|
| Listening, silence | white pill, five still dots | none |
| Listening, speech | bars follow the real input level | rise on the next frame, fall over 160 ms |
| Connecting / reconnecting | the five dots carry the waiting wave, label beside them | wave of light, 1.4 s |
| Paused | outlined, radius 20, mic-slash and "Paused" | radius 32 → 20 and fill → none, 420 ms critically damped |
| Action | white, icon and label ("Add your key") | |

Between states the new content refocuses from blur 6 at 35% over 300 ms. There is deliberately no cross-fade here: the row re-centres, and a cross-fade showed the old label as a ghost over the new content (seen in the first recording and removed). Reduce Motion: the content changes in 200 ms of opacity; the shape change is instant; the wave stays (opacity only, and it is the state).

### Word sheet

- **Rising:** the page behind recedes: it defocuses to blur 5 and dims under black at 40% over 440 ms (`glide`), so the transcript is still there, further away. The panel glides up from below without changing shape on the same curve (no overshoot). Its content comes into focus 100 ms later (blur 8 → 0, 400 ms).
- **Saved:** the pill re-rounds 28 → 16 and lets go of its fill (critically damped), and its label and icon refocus in place ("Save" → "✓ Saved"). The word behind the page takes its Practising dots in the same moment.
- **Leaving:** the panel falls away (300 ms, `depart`) while the page refocuses and brightens.
- **Dragging:** the panel follows the finger; released short of the threshold it glides back.
- **Reduce Motion:** the panel fades in and out in place, the page dims without blur.

An earlier draft used blur 10 and black 50%; on the device the transcript nearly disappeared, so it was lowered.

### Menu (⋯)

The same language at a smaller scale. The page behind recedes a little (blur 4, black 25%). The panel resolves out of the corner nearest the ⋯ button (blur 8, opacity 0, scale 0.97 anchored toward that corner, 300 ms), then its rows come into focus 30 ms apart. Choosing a row shows its pressed fill, then the menu defocuses away (180 ms) as the page returns. Reduce Motion: fades, no blur, no scale.

### Moving between screens

What NitroUI 0.4.0 allows: the native stack's push, and `SharedElement` zoom transitions, which use UIKit's interactive zoom on iOS 18 and later (the standard push before that) and a Fragment shared-element transition on Android. It has no hook for a custom stack transition short of patching `nitro-ui-navigation`.

- **Into a conversation (History row → conversation) and Live → Learn:** use `SharedElement` with the row (or the Learn button) as the source, so the destination grows out of what was tapped. This is the one place a thing really continues. iOS 16–17 get the standard push.
- **Settings pages:** the platform push, which the owner already knows from every iPhone app (principle 11 of the design system).
- **Every pushed screen:** its content comes into focus as the push lands, `Reveal step="screenContent"` with `order` per block (120 ms in, 40 ms apart). The push gives direction; the focus gives the "light resolving" character.

These are for the screen builders to wire; the kit supplies `Reveal`.

### Review cards

- **Reveal the answer:** the front (the play circle) defocuses away (220 ms, `depart`), then the answer comes into focus block by block: speaker, sentence, English, 35 ms apart (`answer`, 500 ms).
- **Next card:** the answered card recedes, blurring to 14 while it steps back to 97% (320 ms). The next comes forward out of blur, settling from 103% (480 ms). Depth, not a sideways slide. Replaces the horizontal move in design-system section 14.5.
- **Tone result:** per syllable, the owner's trace draws left to right over the dotted target, 90 ms apart; "you: née" under a wrong syllable resolves after its trace; the summary line resolves last.
- **Session end:** the title resolves; its number counts up from 0 (900 ms, `resolve`, ends exactly on the value, never passes it); the learned words come into focus in order, 70 ms apart; the footer's count follows. No confetti, no badge, no sound beyond the success haptic.
- **Reduce Motion:** cross-fades of 200 ms; numbers show their value at once; traces appear drawn.

### Search, saving and sound

- **Results as the owner types:** a result row comes into focus the first time it matches (blur 6, 300 ms, 25 ms apart). A row that keeps matching never replays. A row that stops matching goes at once (results are latency, not theatre).
- **A row saved:** the save glyph refocuses into a check (`stateChange`).
- **Two sound controls:** while a clip plays, a 2 pt line under the glyph draws across at the speed of the audio (`IconButton playback`), linear because it is time. Normal and slow are told apart by how fast the line travels. Reduce Motion: the line shows whole while playing.

### First run and centred statements

The block comes into focus where it sits: the title first (blur 12, scale 1.02 → 1, 560 ms), the supporting line 80 ms later. Moving to the next step, the block defocuses away (220 ms) and the next one resolves in its place. The primary pill does not move. Reduce Motion: 200 ms opacity changes.

### Press

Every pressable: scale 0.97 and the 10% state layer arrive in 90 ms and settle back over 280 ms. Words in the transcript show no press state (scaling text under the reader is forbidden); tapping a word opens the sheet. Reduce Motion: the state layer only.

### Waiting

Nothing spins. `Spinner` (same props as before) draws three dots carrying the wave, the same signal as the listen control while connecting. It still appears only after 200 ms.

---

## 4. Technique and OS support

### iOS (minimum iOS 16; every technique works on 16 and later)

`Modules/MotionKit` is a Nitro module with three hybrid objects:

- **`MotionView`** (a container view the renderer mounts like `View`). Its own layer carries opacity, transform, a Gaussian blur and a soft wipe mask. Animations are `CABasicAnimation`s with the token's Bézier (`CAMediaTimingFunction`), so they run in the render server and keep pace while React renders on the main thread. It plays its `entrance` the first time it is in a window (exactly once per view, so recycled list cells and re-renders never replay), and exposes `setLook`, `animateLook`, `crossfade` (a `CATransition` fade of whatever changes in the same frame) and `setWave`. When a view comes to rest the blur filter and mask are removed, so a resolved word costs nothing extra to draw.
- **`MotionBackdrop`**: a backdrop layer that blurs what is behind it, with a black layer that dims it. Used by the sheet and menu.
- **`MotionKit`**: the system Reduce Motion setting and its change notification (wired into `src/ui/settings.ts` at startup), a display-link frame meter, and a development animation-speed control (window layer speed) for slow-motion review.

**The blur.** iOS has no public API that blurs an arbitrary layer's own content. `MotionView` uses Core Animation's `CAFilter` Gaussian blur on the layer, and `MotionBackdrop` uses `CABackdropLayer`, the same machinery UIKit's visual-effect views and SwiftUI's `.blur` use. Both are reached by name; if either is missing, motion falls back to opacity and wipes, and the backdrop to a plain dim. **Risk:** these are private classes. Ting is a personal build; App Store review can flag the class names. If the app is ever submitted, the fallback is to swap them for public techniques: SwiftUI `.blur` in a hosted text view for words (iOS 16), and `UIVisualEffectView` with an animator for the backdrop (it adds a tint).

**Why not SwiftUI `TextRenderer`.** It needs iOS 18, its animation runs on the main thread (SwiftUI's own display link, competing with React), and each word would need a hosting view. Ting's words are already separate native views, so a per-layer Core Animation effect is cheaper and keeps the "earlier words never re-render" guarantee.

### Android

The same module in Kotlin. Opacity, movement and scale use the view's render properties through `ValueAnimator`s with the token curve (`PathInterpolator`). Blur uses `RenderEffect` on Android 12 (API 31) and later; earlier versions skip it. The wipe is a hard clip that grows left to right (no soft edge). Not yet available on Android: blurring what is behind a view (the backdrop only dims), cross-fades (content changes in one frame) and the animation-speed tool. The animators run on the UI thread, so heavy React work can stutter them, unlike iOS. The Kotlin compiles (the classes were built by an Android debug build on 2026-12-07); it has not been run on an emulator.

---

## 5. Measured

On the "Ting Motion" simulator (iPhone, iOS 27.2, 60 Hz), Debug build with the dev server (a Release build was blocked by another unit's in-progress native code; see the report). The frame meter is a `CADisplayLink` on the main thread, the thread that renders React.

| Run | Frames | Hitches (> 1.5 frames) | Dropped | p50 / p95 / p99 / max (ms) |
|---|---|---|---|---|
| Stress paragraph, full motion, cold (first run) | 132 in 2.3 s | 5 | 6 | 16.7 / 16.7 / 38.4 / 55.8 |
| Stress paragraph, full motion, warm (3 runs) | 137, 137, 138 | 0, 0, 0 | 0 | 16.7 / 16.7 / 16.7 / 16.7 |
| Same, Reduce Motion (no entrances), cold then 2 warm | 135, 138, 137 | 1, 0, 0 | 3, 0, 0 | warm: 16.7 throughout |

The motion adds no measurable main-thread cost: the warm runs are identical with and without it. The cold-run hitches appear in both and come from first mounts in a Debug build. Render-server smoothness was judged from the recordings (60 fps captures, inspected frame by frame).

Time to legible for caption text: 34 ms (computed on the `resolve` curve; the recording shows it readable on the third frame).

---

## 6. Using it

```tsx
import { Reveal, stepIn, stepOut, useCountUp, type MotionView } from '../ui'

<Reveal step="message">…title…</Reveal>
<Reveal step="message" order={1}>…supporting line…</Reveal>
{rows.map((r, i) => <Reveal key={r.id} step="row" order={i}>…</Reveal>)}

const card = useRef<MotionView | null>(null)
const ms = stepOut(card.current, 'recede') // returns its length in ms
```

- `Reveal` plays its entrance once, when it mounts; `play={false}` for content that should just be there.
- `stepIn`, `stepOut`, `stepTo`, `crossfade`, `setWave`: imperative, from layout effects or gesture callbacks; all respect Reduce Motion and are safe on non-native hosts (unit tests).
- `useCountUp(labelRef, value)`: counts a `Text` up by writing its native text each frame; React renders once.
- `Depth`: what is behind a sheet or menu receding.
- Do not set `style.opacity`, `translate*` or `scale` on a `MotionView`; it owns them.
- Never hand-roll a fade: pick a `choreo` step.

## 7. Not good enough yet

- Rows that leave a search result list vanish and the rows below close the gap at once.
- Shared-element zoom between screens is specified but not wired (screen builders own navigation); iOS 16–17 fall back to the plain push.
- Frame pacing was measured on a Debug build in the simulator; a Release build on the iPhone 14 with Instruments (Animation Hitches) is still owed.
- The private `CAFilter`/`CABackdropLayer` dependency (section 4).
- Android: no backdrop blur, no cross-fade, UI-thread animators; compiled but never run.
