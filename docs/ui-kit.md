# Ting UI kit

The shared components every Ting screen is built from. Source: `src/ui/`. Spec: `docs/DESIGN-SYSTEM.md` (sections 4–13). Values come from `src/theme/tokens.ts`; the kit writes no colour of its own. Colours follow the phone's appearance (`docs/design/light-appearance.md`): see "Appearance" under [Rules every component follows](#rules-every-component-follows).

```ts
import { Pill, ListenControl, TranscriptTurn, Sheet } from '../ui'
import { Gallery } from '../ui/Gallery' // development screen, not in the barrel
```

## Contents

1. [Rules every component follows](#rules-every-component-follows)
2. [Transcript](#transcript)
3. [Components](#components)
4. [Accessibility](#accessibility)
5. [Icons: what the native step must add](#icons-what-the-native-step-must-add)
6. [Haptics and Reduce Motion: what the native step must add](#haptics-and-reduce-motion-what-the-native-step-must-add)
7. [Deviations from the design system](#deviations-from-the-design-system)
8. [Token gaps](#token-gaps)
9. [Verification and what to check on a device first](#verification-and-what-to-check-on-a-device-first)

---

## Rules every component follows

**Appearance.** Ting follows the phone's Light / Dark / Automatic setting and never forces one. Every colour is a role with one value per appearance (`colors.dark`, `colors.light`, `material.dark`, `material.light` in `src/theme/tokens.ts`), and a component reads the active one with a hook from `src/theme/scheme.ts`:

```ts
const c = useColors()      // c.page, c.ink, c.inkSecondary … c.primary, c.onPrimary, c.accent, c.error
const m = useMaterial()    // m.surface, m.sheet, m.control, m.primary, m.edge
const scheme = useScheme() // 'dark' | 'light', for the rare value that is not a colour (sheetDepth)
```

- **How it works.** One JavaScript value, fed by NitroUI's one appearance listener (`followSystemAppearance`, called once in `App.tsx`; iOS reports the appearance only once the first window exists, so App reads it again in its first layout effect, before any frame is drawn). The hooks are `useSyncExternalStore` over that value: the snapshot is a variable read (no native call per render) and it changes only on a flip, so in normal use nothing re-renders because of it. On a flip every component that read a colour re-renders once, memoised ones included, on the same native views. The hot-path test proves it on the transcript: nothing created or remounted, each view updated once, no character's own cross-fade, and the next caption touches only the tail again.
- **The flip is one 360 ms cross-fade** (`choreo.mark`): just before React re-renders, `motionKit.crossfadeWindow` lays a snapshot of the window in the old colours over it and fades it out (iOS). Glyphs do not change, so this is the colour cross-fade `MOTION.md` rule 4 allows. Android has no cross-fade (`crossfadeWindow` is empty there): the activity takes the change in place (`android:configChanges="uiMode|fontScale"`, `MainActivity.onConfigurationChanged`, which sets the window background and system bars again and tells the renderer's appearance listener; the renderer patch re-tints a text field's text, hint, caret, handles and selection), and the same views re-render. NitroUI 0.4.0 recreated the activity instead, and with a pushed screen, the ⋯ menu, a sheet or Search open the recreated window never drew (`DRAW_PENDING`, no frame rendered): a black screen and "Application does not have a focused window" (`docs/design/built/android/m5/`).
- **Layout code speaks in roles, not numbers.** `wordAppearance()`, `stepInk()`, a turn's `base` ink, `wordMark`, `dottedUnderline.color`, `chunkLine.*.ink` and Learn's wall (`wallInk`) are `ColorRole` names; the component that draws resolves them with the colours it rendered with (`c[role]`). So nothing colour-dependent is computed at module load or cached across a flip, and a word's character box can tell a new appearance (same roles) from a mark arriving (new role), so a flip never sets off the per-character cross-fade. In light two roles can share a number (`ink` and `primary` are both black), which is another reason never to compare colours by number.
- **Code outside React** (gesture callbacks) reads the appearance at the moment it runs: `pressedFill()` takes the colours or reads `currentScheme()`. Native views get the resolved number as a prop: `MotionBackdrop` dims toward `dimColor` (the page colour), never a built-in black.
- **The guard.** `src/theme/__tests__/no-literal-colours.test.ts` fails on a literal colour (`0xRRGGBB[AA]`, `'#RRGGBB'`), a direct read of `ref` / `colors` / `material` or their `.dark` / `.light`, a role-valued token used without `c[…]` (colour props also accept strings, so the typechecker cannot catch a role name), or `setColorScheme`, anywhere in `src/ui`, `src/screens`, `src/app`, `App.tsx` and `index.tsx` outside tests. The one allowed file is `src/ui/color.ts` (channel masks and `transparent`). It also checks both appearances carry the same roles and that every role pair in the design's contrast table meets its minimum.
- **The codemod** that moved the app from the old single `color` export is `tools/theme-codemod/codemod.ts` (dry run by default, `--write` to apply, idempotent).

**Press feedback (section 9).** Every pressable control shows a 10% state layer (`color.pressedOnPage`, `color.pressedOnPrimary`) and nothing else: no scale (owner, 2026-12-07: no zoom anywhere). It is applied to the native view from the gesture callback, so a press never re-renders React. `src/ui/press.ts`:

| Mode | Recognizer | Behaviour | Use for |
|---|---|---|---|
| `'hold'` (default) | one `LongPressGestureRecognizer`, `minimumPressDuration = 0` | Pressed on touch-down; action on release; nothing on cancel. Optional `onLongPress` after 0.5 s. | Bars, sheets, fixed controls |
| `'tap'` | `TapGestureRecognizer` (+ a 0.5 s long press if `onLongPress`) | The pressed state flashes for 0.15 s when the tap lands | Rows inside a scroll view, so a drag that starts on a row still scrolls |

On Android a view is long-clickable (TalkBack offers "double-tap and hold to long press") only when it carries a long press with a duration: the renderer patch treats a zero-duration one as a press (`GestureDispatcher.kt`), and `'tap'` mode adds its 0.5 s long press only when there is an `onLongPress`. Checked with TalkBack on the emulator (M5): "More" and a Settings row say "Double-tap to activate" only; a Search recent (long press opens its menu) still offers the hold; a transcript word keeps its 0.35 s hold.

Every pressable takes `forcePressed` for the Gallery.

**Motion (`docs/MOTION.md`).** Ting's motion language and every choreography are specified there; never hand-roll a fade. The primitives (`src/ui/motion/`, exported from the barrel):

- `Reveal`: a container that comes into focus once, when it mounts (`step` from `choreo`, `order` for stagger, `play={false}` to just be there).
- `stepIn`, `stepOut`, `stepTo`, `crossfade`, `setLook`, `setWave`: imperative motion on a `MotionView` ref, from layout effects or gesture callbacks. All respect Reduce Motion and do nothing on non-native hosts (unit tests).
- `Depth`: the page behind a sheet or menu receding (blur and dim).
- `WaveDots`: the waiting signal. `useCountUp`: numbers counting on a `Text` without re-rendering. `useChange`, `usePresence`.
- `MotionViewHost` / `MotionBackdropHost` and `motionKit` (Reduce Motion, frame meter, slow-motion tool) from `Modules/MotionKit`.

All frames run natively (Core Animation on iOS). The older helpers stay for existing callers: `animateSpatial`, `animateEffect`, `animateCurve` (`src/ui/motion.ts`) and `useMorph`; their springs are now critically damped.

**Reduce Motion.** One module-level setting in `src/ui/settings.ts`: `setReducedMotion(bool)`, `isReducedMotion()`, `subscribeReducedMotion(fn)`, `useReducedMotion()`. `src/ui/motion/native.ts` reads the system value from `MotionKit` at startup and follows its change notification.

**Haptics.** `haptic('selection' | 'success' | 'warning')` is a no-op until a native module calls `setHapticDriver(fn)`. The kit already calls it on: word long-press (selection), segment or switch change (selection), toggle icon buttons (selection). Screens call `success` and `warning` themselves (save, session end, connection lost).

**Accessibility.** Every component takes an `a11y` prop or derives a label (`IconButton` requires `label`). See [Accessibility](#accessibility).

---

## Transcript

The most important component in the app. `src/ui/transcript/`. It draws the **calm transcript** (`docs/design/calm-transcript.md`; owner, 2026-12-07: "this is so hard to look at", "make the words smaller", "most words are new so its just a bunch of yellow words"): plain, evenly set Chinese at 24 pt (34 on the table) with no reading aid in the line and no gap between words; at most one spotlight word per roommate turn in the accent; dotted practising words on their first appearance only; a gloss line under the turn at the first pause; the peek over a held word; and turns made of short **chunks**, each its Chinese with its own English.

### Transcript input

`src/ui/transcript/types.ts`:

```ts
interface LineWord {
  id: string              // `${lineId}:${start}`; stable while partial text is revised
  text: string
  state: WordMark | null  // colours only a held word's peek, never the running text
  aid?: readonly AidSyllable[]
  isPartial: boolean
  trailing?: string       // punctuation, drawn in the last character's box
  spotlight?: boolean     // the turn's spotlight: accent
  dots?: boolean          // practising, first appearance in the conversation
  meaning?: string        // meaning in this sentence (the peek)
}

interface TranscriptChunk {   // a sentence, or a clause of a long one
  id: string                  // stable
  words: readonly LineWord[]
  english: string
  englishPartial?: string
  closed: boolean             // a closed chunk never changes again
}

interface TranscriptLineData {
  id: string
  source: 'roommate' | 'owner'
  speaker?: string            // set by the feed: the roommate's first turn (and changes once two have spoken); never "You"
  chunks?: readonly TranscriptChunk[] // when present the turn is drawn chunk by chunk
  words: readonly LineWord[]  // the whole turn (sheet sentence, History, search)
  english: string
  englishPartial?: string
  startedAt: number
  endedAt?: number
  gloss?: { wordId: string; meaning: string } // the spotlight's gloss…
  glossVisible?: boolean      // …shown from the pause after the turn
  stage?: 'beginner' | 'reading' // English close to the Chinese, or stepped down once the owner reads most of it
}
```

The app builds these in `src/app/lineWords.ts` and `src/app/liveFeed.ts` (spotlight, dots, chunks, speaker rule, stage, gloss). A turn without `chunks` is drawn as one chunk (History).

### Components

| Component | What it draws |
|---|---|
| `TranscriptTurn` | Speaker name once per turn, then its chunks: each its Chinese and its own English (`size.chunk.inner`), chunks `size.chunk.between` apart, turns `turnGap` apart; the gloss under the chunk holding the spotlight. Props: `line`, `mode` (the peek's spelling), `onWordPress`, `onPeek`, `onSentencePress` (tap on the English), `onSpeakerPress`, `speakerEditor`, `spacing`, `animateArrivals`, `room` (Live: the empty room under the newest chunk), `holdWord` (development). Owner turns are inset 32 and lead with English. `turnContentEqual` for `List` |
| Speaker recognition (`TranscriptLineData.speakerSlot`, `offerIsMe`; `TranscriptChunk.lead`) | With `speakerSlot` the turn keeps its name line's room at its top and its gap below is that much shorter (the gap still reads 56); the name resolves into the room with `Swap` (out, then in), so a late or changed name moves nothing. `offerIsMe` adds a quiet "This is me" after the name (`onIsMe`). `chunk.lead` names the lead line's language when it is not simply the one not said (a roommate's English leads in English, the owner's Chinese in Chinese) |
| `TranscriptLine` | One box per character in a wrapping row; owns the peek band. Props: `words`, `mode`, `variant` (`'live'`, `'suggestion'`, `'sentence'`), `base` (ink for owner or said text), `hangLast` (the chunk's closing punctuation hangs past the edge), `highlightId`, `onWordPress`, `onPeek`, `live`, `holdWord` |
| `EnglishLine` | English with the partial tail in `inkQuiet`; `ink` and `type` by role and stage |
| `Suggestion` | Lightbulb and the sound pair on one 48 row; the Chinese at 20 pt, plain; one respelled line under it; the English |
| `PeekContent`, `RespelledLine`, `RespelledSyllables`, `PitchLine` | The peek; a one-line respelling (gloss, suggestion); syllables with pitch lines (sheet, cards); one tone stroke |
| `closePeek()`, `isPeekOpen()` | Close the open peek (a scroll, a tap elsewhere) |

### Layout rules it implements

| Rule (design system) | How |
|---|---|
| Plain text, no aid in the line (5, 13.7) | `wordAppearance()`: spotlight → accent; dots → white + dotted; partial → `inkTertiary`; everything else white, whatever its state |
| One box per character (6, 13.7) | `charCells()`; each character a `MotionView` with its glyph `Text`; punctuation in the last character's box, so lines break between any two characters and never start with punctuation. A box never changes size (no width lock needed) |
| Dots (5) | Per character, 2 pt at a 5 pt pitch, inset 2 at the word's two ends so neighbouring dotted words stay apart |
| Tap and hold (13.7) | Each character box carries a tap (the sheet) and a 0.35 s hold (the peek). NitroUI 0.4.0 tap and long-press report no touch location, so a line-level recognizer could not tell which character; the per-box recognizers know. **Slide along the line is not built**: no recognizer reports where the finger is; holding the next word moves the peek instead |
| Peek band (13.7) | The held row's character boxes take a 27 pt top margin (`readingAid.peekBand`): lines above move up, nothing below moves. The peek starts at the word's first character, or ends at its last when the word sits past 55% of the line. Respelling with pitch lines (accent for New/Heard, white otherwise), pinyin beside it in Both, then the meaning |
| Gloss (5) | Word (`gloss.zh`), respelling with pitch lines (`gloss.aid`), meaning (`gloss.meaning`), `gloss.partGap` apart, `size.chunk.gloss` under the chunk's English; inks one step down when the chunk is said |
| One size (owner, 2026-12-07) | Chinese `zh.transcript` 34/46 semibold, English `en.transcript` 24/31; chunk gap `size.chunk.between` 28, turn gap `size.turnGap` 56; no hand/table switch |
| Chunks (calm-transcript 10) | `size.chunk` (`inner` 2, `gloss` 4, `between` 28, `ownerInset` 32); the core decides the chunks (`snapshot.chunks`); a closed chunk is frozen; on Live a chunk arrives by settled reveal (lead words one at a time as the core marks them final, the said line once it has closed; `docs/MOTION.md`) |

### The end of a wrapped Chinese line (round 6)

A wrapped Chinese line never ends with one character alone on its last row (门， 月。 百块， in round 5's recordings). `lineJoins` (`layout.ts`) keeps the line's last two Han characters and its closing mark (CJK and full-width punctuation, curly quotes, the ellipsis) together on a wrap, with flexbox itself: the first character's box reserves the second's glyph width as a right margin and the second takes it back as a negative left margin, so the pair fits on a row together or moves down together. The boxes stay the same views in the same order, so the word reveal and the peek are unchanged.

Nothing shown moves: keeping the pair can only move its first character down, so the pair is kept only if that character is not on screen when the closing mark arrives (in a flowing line, its word's reveal time has not come; in any other line, it has not been drawn), and the decision is made once per pair (keyed by word id, box and character) for the life of the app: a re-created row lays out the same way, and a kept pair keeps its join when the line grows past it. A line with no closing mark yet, a partial word, or a Latin box at the end is left as it is.

Checked: `src/ui/__tests__/keep-line-end.test.ts` (flexbox's row wrap on the boxes: the round 5 cases, every width from 3 to 18 characters, lines that fit unchanged, the decision final either way, a line growing after a kept end, a revised character). On the simulator (**Release**, round 7, both appearances; simulator "Ting Motion", iOS 27.2), fixture `voices-para` recorded from launch for 67 s (`built/motion/after11-voices-para-{dark,light}.mp4`, strips `after11-voices-para-*-strip.jpg`, the line ends `after11-keep-end-strip.png`: dark then light, at 36 s and 48 s): 开一 / 下门，, 我们两 / 百块， and 过了一 / 个月。 end their lines in pairs in both. `tools/reveal-check/measure.ts` at 20 fps from 3 s: in the transcript text below the name row 0 layout shifts, 0 changed text and 0 partly revealed words (each appearance has 1 shift, 1 change, 2–3 partial words and 3 brightness steps, all on the speaker-name row at y 224–226 as the name arrives and changes, the swap the design makes); 0 frames with more than one word starting; word starts p50 200 ms apart. The measured details are in `docs/MOTION.md`, round 7. The Debug `after10` recording this replaces had NitroUI's "2 Warnings" bar over the listen control. Fixture `live-back-stream` (Chinese lead lines growing, round 6): 0 layout shifts, 0 changed text.

**How often the pair is left (round 7).** A line whose first character of the pair is already on screen when the closing mark arrives is left as it is, so it can still end on a lone character. `bun tools/reveal-check/line-end.ts <fixture>` runs Live's pipeline (engine events → feed → stager) on a fake clock, decides every end pair as `TranscriptLine` does, and lays each line out on the 350 pt column: the paragraph (Lin's; her Chinese is the said line, drawn complete once its chunk closed) 16 lines ending on a mark, 16 kept; the back-and-forth 7, 6 kept, 1 left; the paragraph said by the owner in five turns (their Chinese is the lead, growing word by word) 17, 11 kept, 6 left. Lines that end on one character alone: 0 in all three (of all 40, 2 would without the rule, both kept). The late case is common for the owner's growing Chinese (6 of 17) but has not produced a lone character on these fixtures. A lone one needs a line of more than 10 lead characters whose length leaves exactly one on its last row, so about one such long line in ten that is also left. Not changed: deciding earlier needs a guess at the moment the character before the last is laid out, and a wrong guess would end a row one character short somewhere else.

### Hot path

- **Four memo levels**: turn (`turnContentEqual`, chunk by chunk) → chunk (closed chunks never re-render) → line (word by word) → word → character box. Appending or revising the tail re-renders the tail characters only.
- **Stable events**: each line hands its words one events object; callbacks are read through refs.
- **Recognizers created once per character box**, at mount.
- **Verified** in `src/ui/__tests__/transcript-hot-path.test.tsx` under React's own reconciler with a recording host: the line draws only characters (no aid, whatever the state or mode); appending a one-character word creates exactly 2 native views and updates 0 earlier ones; revising the tail creates only the new character and updates nothing earlier; the spotlight arriving updates only that word, in place, at an unchanged 34 pt height; equal-but-new word objects update nothing; changing the spelling mode touches no word; arriving characters share one entrance object and earlier ones get no motion call; saved lines carry no entrance; finalising and the spotlight cross-fade that word only. `Swap` is proved out-then-in in the same file.

---

## Components

All take an optional `a11y` unless noted. Sizes are pt.

### Pill (13.1, 13.2, 14.8)

| Prop | Type | Notes |
|---|---|---|
| `label` | `string` | |
| `icon` | `IconName` | 20 pt, 8 before the label |
| `onPress` | `() => void` | |
| `toggled` | `boolean` | Outlined toggle ("Saved"): radius 28 → 16 with `fastSpatial`, fill → outline with `fastEffects`, check icon |
| `destructive` | `boolean` | `error` fill (delete confirmation only) |
| `loading` | `boolean` | Spinner replaces the icon; pass the "Checking" label yourself |
| `disabled` | `boolean` | No fill, `track` edge, `inkDisabled` label, no press |
| `width` | `LayoutLength` | Default: fills the row (`flex: 1`) |

A filled pill's border is clear, so its pressed fill reaches the edge (a border in the resting fill stayed as a white ring around the pressed grey; round 3). The listen control likewise draws a border only when paused.

```tsx
<Pill label={saved ? 'Saved' : 'Save'} toggled={saved} onPress={toggleSave} />
<Pill label="Checking" icon="paste" loading />
```

### IconButton (13.3)

`icon`, `label` (required), `onPress`, `hit` (48 | 56 | 72), `hitWidth` (a wider hit, e.g. the sound pair's 52 × 48), `glyph` (24), `color`, `badge` (spoken as "Learn, 12 due"), `disabled`, `toggles` (selection haptic), `active` (keeps the pressed circle, e.g. ⋯ while its menu is open), `playback` (`{ durationMs, id }`: a 2 pt line under the glyph draws across at the speed of the audio). Pressed: the 10% state layer only (no scale).

```tsx
<IconButton icon="learn" label="Learn" hit={56} badge={due} onPress={openLearn} />
```

### TextButton (13.4)

`label`, `icon`, `iconSize` (18–22, default 20), `onPress`, `tone` (`'action'` ink, `'escape'` inkSecondary), `disabled`, `pressMode`, `align` (`'start'` default; `'center'` on a centred composition, e.g. "Fix" and "Latest" on Live).

```tsx
<TextButton label="Mark known" tone="escape" onPress={markKnown} />
```

### ListenControl (13.5)

| Prop | Type | Notes |
|---|---|---|
| `state` | `'listening' \| 'paused' \| 'connecting' \| 'reconnecting' \| 'action'` | From the engine, never from the control's own toggle |
| `subscribeMeter` | `(set: (frame: MeterFrame) => void) => unsubscribe` | The engine's meter feed (`MeterFrame`: five band levels 0–1 and `voice`), pushed straight to the bar views: no React render |
| `meter` | `MeterFrame` | One fixed frame (Gallery, fixtures) |
| `actionLabel`, `actionIcon` | | `'action'` state: "Add your key" / key, "Allow microphone" / mic |
| `onPress` | | |

Paused morphs to an outline with radius 20 (`listenMorph`, critically damped). Each bar is its own band; each update eases over one feed interval (`meterFollow`); with `voice` false the bars settle into five still dots (`meterSettle`). Connecting and reconnecting show the five dots carrying the waiting wave (no spinner); each state change refocuses the content (`docs/MOTION.md`, "Listen control").

```tsx
<ListenControl state={view.control.state} subscribeMeter={session.subscribeMeter} onPress={onControl} />
```

### EarStatus (13.6)

`mode`: `'split'` (one AirPod each), `'speaker'` (English in the AirPod, Chinese from the phone), `'turns'` (no AirPods: both from the phone, each after its speaker), `'both'` (the split is impossible), `'demo'`; `'englishOnly'` is the old name of `'speaker'`. `ownerEar`, `englishActive`, `chineseActive` (per-output activity), `onPress` (Settings at the ears), `onCorrect` (shown only when the engine guessed the AirPod count: a centred two-AirPods symbol, 48 hit, "Both AirPods are in"). Live shows the row only when it helps (13.6) inside an always-reserved 32 pt band. AirPods 4 symbols: `airpod.gen3.left/right` for one bud (iOS has no single-bud gen4 symbol), `airpods.gen4` for the pair; `iphone` for the phone.

### Sheet, SheetSurface (13.8)

`Sheet`: `visible`, `onClose`, `children`, `label`. Render it last inside a full-screen container. The panel resolves in place and goes out of focus to leave (no slide); the page behind recedes by defocus and by fading toward the page colour (`Depth`: blur 5 and the page colour at 40% in both appearances; light was chosen on the simulator against 60%, `docs/design/built/light/README.md`), never into a grey layer. Closes on a downward swipe past 25% or faster than 800 pt/s (the panel does not follow the finger), a tap on the page behind, or the handle. `SheetSurface` is the panel alone.

```tsx
<View layout={{ flex: 1 }}>
  {screen}
  <Sheet visible={word !== null} onClose={() => setWord(null)} label={word?.text}>
    <WordSheet word={word} />
  </Sheet>
</View>
```

Content taller than the sheet: wrap it in a `ScrollView` and keep the actions row outside it, at the bottom.

### Menu, MenuSurface (13.9)

`Menu`: `visible`, `items: { key, label, icon?, destructive? }[]`, `onChoose(key)`, `onClose`, `right`, `bottom` (the menu's corner, 8 above the trigger). Outside tap closes it. The panel and its rows resolve together in place (no scale, no corner origin, no cascade).

```tsx
<Menu visible={open} items={MORE} onChoose={go} onClose={() => setOpen(false)} right={space.margin} bottom={barTop + 8} />
```

### ListRow (13.10)

`title`, `titleLang` (`'zh'` uses `zh.row`), `subtitle`, `value`, `chevron`, `selected` (makes it an option row: selected is white, medium, with a check; unselected `inkQuiet`), `leadingIcon`, `trailing` (a `Switch` or `Segmented`), `disabled`, `onPress`, `onLongPress`, `valueWidth` (a fixed, end-aligned width for `value`, so a changing number never moves the row: Latency). Rows press in `'tap'` mode so lists scroll.

Screen reader: a row is one element read "title, subtitle, value" (a value drawn as `trailing` is not read: pass it as `value`). A row with `onPress` also acts for its `trailing` control, which is hidden from the screen reader, so it is one stop on Android too (Settings › Data's switch). A row with `trailing` and no `onPress` is not an element: its title is read, then the control ("Your ear", then Left and Right).

```tsx
<ListRow title="Reading aid" value="Sound it out" chevron onPress={open} />
<ListRow title="Pinyin" value="xièxie" selected={mode === 'pinyin'} onPress={() => setMode('pinyin')} />
```

### Segmented (13.11)

`options: { value, label }[]`, `value`, `onChange`. The check is drawn in the chosen option's own slot and resolves there; it never slides. Every option reserves the check's room, so labels never move.

### Switch (13.12)

`value`, `onChange`, `label` (the row title), `disabled`.

### TextField (13.13)

`label`, `placeholder`, `defaultValue`, `onChangeText`, `error`, `supporting`, `trailingIcon`, `trailingLabel`, `onTrailingPress`, `focused`, `inputRef`, `textAlign` (`'center'`: value and placeholder on the centre line; NitroUI's TextInput has no alignment prop, so the input sizes to its text inside the full-width row and a tap anywhere on the row focuses it), `invalid` (the 2 pt error hairline without the error line, when the screen shows its own message).

```tsx
<TextField label="API key" defaultValue={masked} trailingIcon="reveal" trailingLabel="Show key" error={rejected ? 'Google rejected this key. Paste a new one.' : undefined} />
```

### SoundPair (13.19)

`onPlay(slow)`, `playing` (`{ slow, durationMs, id }`), `label` (what plays, for the spoken names), `ink`, `size` (`'regular'` 52 × 48 hits, glyph 24; `'large'` 72 × 72, glyph 32), `align` (`'start'`/`'end'`: the glyph at the edge, not the hit area, lines up with the text edge, measured from the symbol's drawn width), `disabled`. The app's `src/screens/live/SoundPair.tsx` connects it to the speech service (`useSpeechPair(target)`).

### SoftEdges, useSoftEdges

Soft scroll edges (owner, 2026-12-07): where a scrolling area has content beyond its top or bottom, that content fades into the page colour (`color.page`) over a band (`softEdge.top`/`bottom`) and, on iOS, goes progressively out of focus (one backdrop with a continuous variable blur, `softEdge.blur` 8 pt at the edge falling as (1 − t)² to none; `MotionBackdrop.setEdgeBlur`). Only an edge with content beyond it shows. `const edges = useSoftEdges()`, wrap the scroller in `<SoftEdges edges={edges}>`, pass `edges.onScroll` to its `onScroll` (top edge from the offset), and either `edges.setBottom(beyond)` (a List that knows, like the following transcript) or `edges.setExtent(content, viewport)` (a ScrollView that measured itself). No React render per scroll frame: an edge animates its opacity natively only when it changes. Never wrap the bottom bar or the status bar area. While a held word's peek is open (`claimPeek(owner, close, area)` with the band's window position), only an edge the peek reaches into gives way (`edgesUnderPeek`); the other edge keeps fading what lies beyond it. A peek that does not say where it is lowers both, as before. On an appearance change the fade is recoloured to the new page colour, the edge keeps its strength (its native view is attached through a stable ref), and the blur backdrop is replaced (keyed by appearance: backdrop layers that lived through a trait change drew their edges as hairlines).

### Swap, Reveal (motion)

`Reveal`: content resolves in place the first time it mounts (`step`, `delay`, `play`). `Swap`: replace content strictly out-then-in (`contentKey`; the old content goes fully out before the new is mounted). These, `stepOut` and `Depth` are the only ways screens animate (docs/MOTION.md, section 4).

### Material, MaterialFill, GlassSurface (surfaces)

The app's material (owner, 2026-12-07: "transparent + blur effect but not too strong, very subtle"): a light backdrop blur under a low-opacity tint, from the active appearance's `material` tokens (`useMaterial()`; the tint is that scheme's `raised` / `raisedHigh`, so the solid fallback is the same colour). The 0.5 pt edge: dark draws it on controls only; light on every material shape (a pale panel over white has no edge otherwise; on the sheet only its top shows, the rest is at the screen's edges) (`surface` for the menu, `sheet` for sheets, `control` for floating buttons; `primary` stays solid). `Material` is a surface with its content; `MaterialFill` is the layers alone, for a control that puts its own content and pressed layer above them. Solid where blur is unavailable (Android) or Reduce Transparency is on (`useReducedTransparency`). `GlassSurface` is the switch menus and sheets use: the material, or in development `flat` or Liquid Glass (`DEV_SURFACE`, `docs/design/built/glass/README.md`). `IconButton` and `TextButton` take `surface` to float over content in the `control` material ("Latest", Learn, ⋯).

### QuickViewRow (calm transcript 14)

Three icon toggles for the top of the ⋯ menu: `toggles: { key, label, word, icon, on }[]`, `onToggle(key)`. Each glyph (22) has one word under it (`word`: "Sound", "Marks", "Said"; the glyphs alone could be misread, minimal-ui rule 4); `label` is the VoiceOver name. `quickView` tokens: 76 tall, 72 apart; on = glyph and word in `ink` with a 16 × 2 bar 5 under the word, off = both `inkQuiet`. A switch for VoiceOver. `Menu` takes it as `top` and stays open when it is tapped. The state is `TranscriptView` (`sound`, `marks`, `said`; `transcriptView()` gives the shared object), passed to `TranscriptTurn` as `view`.

### How text arrives: MotionReveal, MotionText, useWordReveal

The one way streaming text appears (`docs/MOTION.md`, "How text arrives"). A Chinese line's character boxes sit in a `MotionRevealHost`; an English line is one native `MotionTextHost` (TextKit, measured in the layout pass; iOS). The whole known text is laid out at once in its final place; with a `reveal` list (`performance.now()` ms per word, from the app's stager, `src/app/stage.ts`) a word shows only from its time, resolving in place (blur 5 → 0 and opacity, 320 ms), started natively at that exact media time. Words have no entrance of their own. `TranscriptLine` and `EnglishLine` take `reveal`; without it the line is simply there. `TranscriptChunk.stage` (`lead` times, `said: { at, step }`) and `TranscriptLineData.speakerAt` carry the stager's plan; `TranscriptTurn` `room` keeps the newest chunk's growth inside its row. `useWordReveal(times, boxEnds?, resolveMs?)` hands times to a native line once per word (`revealMs` on the lines: the said line resolves in `saidMs`, 280 ms). `TranscriptChunk.leadSettled` (how many lead words are final for the chunk, from the core) and `leadVoiceAt` (when each lead word's voice reaches the ear) feed the stager. `measureFronts` / `takeFrontSamples` are for measurement runs only.

**Never a burst** (`docs/MOTION.md`). A word waiting for its time is hidden in its layer's model, not only by its animation's fill (`WordResolve` in MotionKit), and a scheduled arrival on a `MotionView` (the said line's acknowledgements, sound line, speaker name) likewise; the main thread shows it in the model at its time, and a resolve the render server dropped (the row left the window, the app went to the background) is put back on the same clock. `MotionText` gives a word its layer when it is handed over (not at the next layout pass), and a word that still missed its start before it was ever drawn takes the next free slot (120 ms after the word before) instead of showing with others. A time slightly in the past (a row re-created mid-resolve) continues the resolve where it is (`delayOf` returns a negative delay); a time past its whole resolve shows at once (the word was already on screen).

**Touch-down underline** (DESIGN-SYSTEM 13.3). `MotionView.setTouchObserver(listener)` watches a finger on the view without taking the touch (it never recognizes, cancels, delays or prevents anything): `true` once the finger has rested 80 ms (a scroll that starts on a word does not flash it), `false` when it lifts or becomes another gesture. Each Chinese character box registers one; `TranscriptLine` underlines the word from touch-down and keeps it 160 ms after lift so the tap's word sheet takes it over without a blink. Android: not called (the underline comes with the sheet, on release).

### Pressed shapes (calm transcript 13.3)

`usePress({ …, layer })` puts the pressed layer on a smaller view than the hit area: `IconButton` draws a 48 circle in a 56 hit area (44 in 48) centred on the glyph; `TextButton` a 40-tall capsule, label + 12 each side; a chunk's English a layer 8 past each end and 4 above (`press.englishPad`). A word shows the 2 pt underline, which stays while its sheet is open (`pressedWordId`). The spotlight word carries a 1.5 pt marigold underline as its greyscale cue.

### AckLine (11.11)

A chunk's `acks` draw one quiet line after it, 12 below the chunk and 16 above the next: English 20/25 `inkQuiet`, Chinese 24/32 `inkTertiary`, joined with " · ", at most three. Tap: `onAckPress(ack, line)`.

### Snackbar (13.14)

`message`, `actionLabel`, `onAction`, `onTimeout` (6 s, only without an action), `static`. Position it 20 from the sides and 8 above the bar.

### Progress (13.15), Badge (13.16), HeaderRow (13.17), Spinner (13.18)

- `Progress`: `done`, `total`, `label`.
- `Badge`: `count` (hidden at 0, "99+" above 99).
- `HeaderRow`: `title`, `onBack`, `trailing: { icon, label, onPress }`, `insetTop`, `children` (replaces the title, e.g. the search field).
- `Spinner`: `color`, `size` (20), `stroke` (2.5), `delayMs` (200). Draws three dots carrying the waiting wave: nothing spins (`docs/MOTION.md`, "Waiting").

### Icon

`name` (a `tokens.icon` key), `size`, `color`, `rendering` (`'hierarchical'` for earbuds). Hidden from the screen reader by default.

---

## Accessibility

NitroUI 0.4.0 has no accessibility API (checked in `node_modules/nitro-ui-renderer/src/specs/View.nitro.ts`). Round 6 added it in two parts.

**1. The renderer takes props for every view** (`patches/nitro-ui-renderer@0.4.0.patch`, saved with `bun patch`, so a clean install applies it; checked with `git apply --check` against the pristine 0.4.0 source). NitroUI's `ViewPropsExtension` declares props on every component, but the renderer skipped any prop with no setter of the component's own, and each component copies `viewPropsSetters` when it registers, so a setter added later never reached it. The patch adds `registerViewPropsExtension(setters)` and makes `updatePropsOnView` fall back to those setters for a prop the component has no setter for. It is general (nothing in it is about accessibility) and small enough to offer upstream.

**2. MotionKit applies them natively** (`Modules/MotionKit/src/accessibility.ts`, `Accessibility.nitro.ts`, `ios/HybridAccessibility.swift`, `android/.../HybridAccessibility.kt`). `src/ui/motion/native.ts` calls `installAccessibility()` before the first render. A view's props are gathered during a commit and sent once per view after it (`apply(view, props)`); a state object made anew with the same fields is no change. The kit's model is unchanged: `src/ui/a11y.ts` `a11yProps(a11y)` maps an `A11y` onto these props.

| Prop | iOS | Android |
|---|---|---|
| `accessible` | `isAccessibilityElement` | `importantForAccessibility = YES` |
| `accessibilityLabel` | `accessibilityLabel` | `contentDescription` |
| `accessibilityRole` | traits: button and tab `.button`; switch and toggle `.button` + `.toggleButton` (iOS 17+); header `.header`; text `.staticText`; image `.image`; link `.link`; adjustable `.adjustable`; progress `.updatesFrequently`; search `.searchField` | the node's class name (`Button`, `Switch`, `ProgressBar`, `SeekBar`, `EditText`, `ImageView`, `TextView`); header sets `isAccessibilityHeading` (Android 9+) |
| `accessibilityState` | `selected` → `.selected`; `disabled` → `.notEnabled`; `busy` → `.updatesFrequently`; `checked` on a switch or toggle → value "On"/"Off" | `isSelected`, `isCheckable`/`isChecked`, `isEnabled` on the node; "On"/"Off" as the state description |
| `accessibilityValue` | `accessibilityValue` | state description (Android 11+) for a switch, toggle, adjustable, progress or search field; any other value is added to the content description after the label ("Slowest 5%, 1.04 s"), because TalkBack's default order speaks a state before the name |
| `accessibilityHint` | `accessibilityHint` | hint text (Android 8+) |
| `accessibilityElementsHidden` | `accessibilityElementsHidden` | `importantForAccessibility = NO_HIDE_DESCENDANTS` |
| `accessibilityViewIsModal` | `accessibilityViewIsModal`; with a label, a semantic group that names itself when focus enters | pane title (Android 9+) |
| `accessibilityLiveRegion` | `polite`: the label is announced when the view shows and again when it changes, queued behind current speech, focus not moved (`TING_A11Y_ANNOUNCE=1` logs `[A11yAnnounce]`) | `ACCESSIBILITY_LIVE_REGION_POLITE` |

Only what the kit sets is written. A text label is an element with its own traits only once VoiceOver's runtime is loaded, so the applier never writes back values it read before that (the first build did, and would have silenced every text the kit had touched under VoiceOver).

**Focus.** `Sheet` and `Menu` put `modal` on their full-screen layer (the page beside it is its sibling, so VoiceOver skips it; on the panel alone, the page stayed reachable), and `useScreenReaderFocus(layer, panel, open, close)` (`Sheet.tsx`) calls `focusModal(layer)` as they open: what had focus is remembered and focus moves into the layer. As they start to leave (or unmount open) `restoreFocus()` sends focus back to it, the tapped word or the ⋯ button. While leaving, the layer is hidden from the screen reader. Android hides the modal's siblings until it closes.

**Escape (the two-finger scrub).** While a sheet or menu is open, VoiceOver's escape gesture closes it, the same as a tap on the page behind. `useScreenReaderFocus(layer, panel, open, close)` also calls `setEscape(panel, …)` (`Accessibility.setEscape(view: MotionView, onEscape?)`): the panel is a `MotionView`, whose `MotionLayerView` answers `accessibilityPerformEscape()` by calling it. UIKit asks the focused element first and then each view that contains it, so focus anywhere in the panel reaches it; nothing outside the panel can have focus while the layer is modal. It is removed as the layer starts to leave. Android: TalkBack has no such gesture; Back already closes the sheet or menu (`overlayBack.ts`), so the Kotlin side keeps nothing. Checked on the simulator (Debug, "Ting iPhone 14", iOS 27.2) with `TING_A11Y_ESCAPE="<seconds>;<label prefix>"`, a development hook that does what UIKit does (calls `accessibilityPerformEscape()` on the first element with that label, then up its superviews until one returns true) and logs `[A11yEscape]`: on the phrase sheet (`Phrases`, fixture `sheet`) from "Close", `handled by MotionLayerView`, and the dump 3 s later is the Phrases list with no modal group (`a11y/escape-sheet-before.txt`, `escape-sheet-after.txt`); on the ⋯ menu (`live-11-menu-open`) from "History", the same, and the dump after is Live with no modal group (`escape-menu-*.txt`). This shows the handler is reached by that walk, not that VoiceOver's own gesture reaches it (no screen reader on the simulator).

**The transcript** (`TranscriptTurn`, `chunkA11y`). A chunk that has closed and shown its said line is one element: the lead line, then the said line (when "What was said" is on), then the gloss, e.g. "Dumplings, I made them myself. 饺子，我自己包的。" (a comma between parts unless the part already ends on a mark). A chunk still arriving is hidden, so nothing is read word by word while it streams; it becomes readable once, whole. A double tap acts at the chunk's centre.

**Single words of a chunk (round 7, Sol UX-5).** A finished chunk's element carries one custom action per Chinese word on screen, in order, each word once: "Look up 饺子", "Look up 我", … (`chunkA11y` → `A11y.actions` → host prop `accessibilityActions` → `Accessibility.setActions(view, names, onAction)`). Picking one calls the chunk's `onWordPress` with that word, the same handler a tap on the word calls, so it opens the same word sheet (pronunciation, both sound controls, meaning, Mark known, Save). VoiceOver lists them in its Actions rotor (swipe up or down on the chunk); TalkBack in its actions menu. A chunk still arriving is hidden, so it has no actions and nothing is announced word by word. The JS side sends the names only when they change (`sentNames`); new handlers with the same names replace the old ones on the JS side with no native call, and the native callback reads the latest by index. iOS: `UIAccessibilityCustomAction(name:actionHandler:)` on the chunk's view. Android: each name is added to the node as an `AccessibilityAction` with an id from `0x7f7a0000` up, and the view's delegate performs it (`performAccessibilityAction`). Words of the English line have no actions (the English line opens the sentence sheet with a tap; for the screen reader that is not reachable yet). With "What was said" off on a roommate's chunk the Chinese is not drawn, so it has no actions. In the word sheet's sentence, each word is a button ("红烧肉, hóng shāo ròu"), its other character boxes hidden; the word's first box carries `span` (its character count, `A11y.span` → `accessibilitySpan` → `AccessibilityProps.span`), so its focus box covers the whole word, not its first character (round 6's dump had 红烧肉 at 21×30; round 7's Release dump has it at 84×30, its three characters and the comma riding on the last, the same span the screenshot draws, from x 87 to the next word at 171). iOS 17+: `accessibilityFrameBlock` returns the union of the box and its next `span - 1` siblings, read when VoiceOver asks, so it follows scrolling and wrapping; `accessibilityActivationPointBlock` is the first box's centre, which is on the word even when it wraps (a word broken over two rows gets the rectangle around both parts). Before iOS 17 the box stays the first character's. Android: the node's bounds on screen are the same union. The respelling is hidden from the screen reader (it is for eyes, DESIGN-SYSTEM.md 12; the first dump read it as "hoong", "-", "shao", "-", "roh"); the pinyin is read.

**What the dumps are.** They read the view properties VoiceOver reads (element or not, label, value, traits, frame, the order by position), not what VoiceOver speaks and not where its focus goes: VoiceOver was never run. A dump shows that the properties are set; it does not show the experience.

The order a chunk is read in is the order it is drawn, on both sides: a roommate's chunk reads its English (the lead) and then the Chinese said; the owner's reads the Chinese said for them (the lead) and then their English (`src/ui/__tests__/transcript-hot-path.test.tsx`, "the screen reader reads … as drawn", which fails when the label's parts are swapped). Round 7's review read `a11y/live.txt` as "Chinese before the English that leads": the chunks that read Chinese first there are the owner's (好。我们吃什么？ / Sure. What are we having?), whose lead is Chinese.

**Checked on the simulator** (round 6: Debug build, "Ting iPhone 14", iOS 27.2, light appearance; round 7: Live, the streaming paragraph and the word sheet again on a **Release** build, "Ting Motion", light). Launched with `TING_A11Y_DUMP="<seconds>"` (`SIMCTL_CHILD_TING_A11Y_DUMP=12 xcrun simctl launch …`), MotionKit writes the screen reader's view of the key window to `Documents/a11y-<seconds>.txt`: every element in reading order with its label, value, traits and frame; `!` before a control with no label; `UNREACHABLE` for a view with a tap that holds no element; `TING_A11Y_VERBOSE=1` adds every text label met and every subtree left out. An element's custom actions are listed as `actions=[…]`, and its frame is its focus box (a word's `span`). `TING_A11Y_ACTION="<seconds>,<label prefix>,<index>"` picks that custom action of the first element whose label starts with the prefix, by calling its handler as the Actions rotor does, and logs `[A11yAction]` (development only, like the touch self-test: it shows the handler runs, not that VoiceOver's gesture reaches it). Text labels count as elements, as they are under VoiceOver. Dumps: `docs/design/built/a11y/`. In a build with `RECORD_FIXTURE` set, the frame meter's number (top left, "9.99") is one more text element; it is not in the app otherwise.

Round 7, Release: `TING_A11Y_ACTION="8,Dumplings,0"` on `live-18-back-and-forth` logged `Look up 饺子 on "Dumplings, I made them myself., 饺子，我自己包的。": handled` and the dump 4 s later is the word sheet for 饺子 (modal group "饺子", Close, Play 饺子, Play 饺子 slowly, jiǎozi, dumpling, the sentence's words), with 饺子 underlined in the sentence on screen, as after a tap.

| Screen (fixture) | Elements | Without a label | Notes |
|---|---|---|---|
| Live (`live-18-back-and-forth`, Release, round 7) | 7 (+ the frame meter) | 0 | four chunks, each one element, lead line first, with its words as actions ("Look up 饺子" …, 3–5 per chunk); Learn, Listening (value On, toggle), More |
| Live while streaming (`voices-para`, 9 s, Release, round 7) | 6 (+ the frame meter) | 0 | the chunk still arriving is absent (no label, no actions); the finished ones have their actions; the speaker name is a button ("Lin · 6:41 PM, rename"). At 20 s the same: three finished chunks, the arriving one absent |
| Word sheet (`sheet-01-word`, Release, round 7) | 24 (+ the frame meter) | 0 | modal: nothing of the page behind; Close, the word, Play and Play slowly, pinyin, meanings, the speaker line, the sentence's words each as wide as the word (红烧肉 84×30, 不要 42×30, 一点 63×30), its English, Mark known, Save |
| ⋯ menu (`live-11-menu-open`) | 9 | 0 | modal; the three view toggles with On/Off; the five rows |
| Learn review card (`ReviewSession`, `listenRevealed`) | 10 | 0 | Back, Review progress "4 of 20", the card as one element, the sound pair, Again/Hard/Good/Easy. The sound pair says "Play Lin, Sunday": a listening card names whose clip it is, not the text it hides |
| Search (empty) | 2 | 0 | the field (search trait), Cancel |
| Settings (`populated`) | 9 | 0 | Back, the title (header), seven rows with their values |
| First run (`key`) | 6 | 0 | title, the key field, the note, Get a key, Try the demo, Paste key |
| History (`devState: 'populated'`, M4, Release) | 11 | 0 | Back, Search, the title, the day headers; each conversation one button read first line, who and how long, then when ("冰箱里的牛奶是谁的？, Speaker 2 and Lin, 8 min, 9:40 PM"), with a Delete action (the long press). M3's dump had three separate texts per row and no button trait |
| History search (`devState: 'search'`, 牛奶, M4, Release) | 6 | 0 | the field "Search history" (search trait, value 牛奶), Cancel; each result one button read as its time and sentences ("Today, 9:40 PM. 冰箱里的牛奶是谁的？ Whose milk is in the fridge?"). M3's dump had an unlabelled field and 65 elements, the results one word at a time |
| Phrases (`fixture: 'list'`) | 9 | 0 | Back, Search, title, six phrases, each one button ("你好, níhǎo, Hello") |
| Learn home (`fixture: 'queue'`) | 21 | 0 | Back, Search, title, seventeen words as text, "Review 20" |
| Search, English results (`english`, "fridge") | 6 | 0 | the field (search, value), Clear, Cancel, three results each one button with pinyin, meaning and where it was heard |
| Search, Chinese results (`chinese`, 牛奶) | 10 | 0 | the same, seven results |
| Settings › Gemini key | 8 | 0 | Back, title, the field's label, the field (masked value, no traits), the note, Get a key, Remove key, Paste key |
| Settings › Output | 7 | 0 | five modes, each a button with its meaning as the value, the current one selected |
| Settings › Speakers | 4 | 0 | each speaker a button, "Heard today" as the value |
| Settings › Words you know | 9 | 0 | None, HSK 1–6 with counts, the current one selected |
| Settings › Spelling | 5 | 0 | three choices, the current one selected |
| Settings › Data and privacy (M4, Release) | 8 | 0 | "Save audio clips" value "On" [button, toggle]: the row is the switch, and a tap on the row or on the switch toggles it once (checked on the simulator); Saved clips, Delete clips, Conversations, Delete all conversations, the privacy note. M3's dump had the row as text only, no On/Off |
| Settings › Latency (M5, Release) | 11 | 0 | the number and its line, then each row one element read title and value ("Slowest 5%" value "1.04 s"); M4's dump read the titles only |
| Settings › About | 18 | 0 | every credit as text; "CC BY-SA 4.0" a button |

The M3 dumps (2026-12-15) are Debug builds on "Ting iPhone 14" (iOS 27.2, light), one launch per screen with `DEV_LAUNCH`, read 5 s after launch; they read view properties, not what VoiceOver says. The three gaps they showed (the History rows, the History search field and its word-by-word results, the Data page's switch) were fixed in M4 and re-dumped (2026-12-16): Release builds on "Ting Motion" (iOS 27.2, dark), one launch per screen with `RECORD_LAUNCH`, read 6 s after launch. Settings › Latency read its rows by title only (the value was drawn as `trailing`, which the row's element hides); M5 passes it as the row's `value` (`valueWidth` keeps the fixed column), re-dumped in `a11y/settings-latency.txt`.

Views with a tap and no element in them: the system's floating bar (not the app's), Search's empty results area (a scroll view with a tap), an English line scrolled past the top, and the page under a sheet or menu (the backdrop's close-on-tap, hidden by design: Close is the screen reader's way out).

**Not checked.** VoiceOver itself was not run (see "What the dumps are"): not what it speaks, not its escape gesture (the walk UIKit does was replayed, above), nor focus moving into a sheet and back (`focusModal` and `restoreFocus` post `.screenChanged`; no screen reader was on to follow it). Android: run with TalkBack on the emulator in M4 and M5 (driven by touches carrying pressure, `docs/design/built/android/README.md`); an element (`accessible`) is one TalkBack stop, as on iOS (`isScreenReaderFocusable`, `HybridAccessibility.kt`), so text inside it is not a stop of its own, while controls inside it stay their own stops. Android's custom actions: compiled, not run. iOS custom actions: picked by their handler on the simulator (above), not by VoiceOver's rotor gesture.

**What is and is not reachable (round 7).** Accessibility is not complete. Reachable by the screen reader, as the dumps show: every control on the dumped screens with a label (0 without), a finished transcript chunk as one element with its lead line first, each Chinese word of it through its look-up action, an acknowledgement line (a button with its text), the word sheet and its sentence's words one by one, the menu's toggles, the review card, Search's field, Settings' rows, first run. Not reachable: the English line's sentence sheet on iOS (a tap on the English; no action carries it; on Android the English line is a button named by its sentence, which TalkBack had read word by word), the hold-word peek (a 0.35 s hold; the word sheet holds the same and more), the chunk while it streams (by design, until it closes), and the two-finger scrub to close a sheet (`accessibilityPerformEscape` needs a view subclass the renderer does not have; Close is the way out). Not built: `expanded` (no control uses it). Not dumped: Search with results, History, Phrases, Learn's home and the other Settings pages. VoiceOver and TalkBack were never run.

---

## Icons: what the native step must add

Section 11: every icon is a real SF Symbol on iOS and the matching Material Symbol on Android. No hand-drawn or approximated glyphs.

**Appearance.** Symbols are templates tinted with an ink role (default `ink`), so they follow the appearance; nothing ships pre-coloured.

**Today (iOS).** `Icon` loads `ImageFactory.loadFromSymbol(name)` (Swift: `UIImage(systemName:)`) once per symbol, caches it, and draws it in an `Image` with `resizeMode="contain"` and `style.tintColor`. These are real SF Symbols. The tint makes `CustomImageView` render the image `.alwaysTemplate`: one colour. `EarStatus` and the first-run ear step pass `rendering="hierarchical"` for the earbuds (`airpod.gen3.left`, `airpod.gen3.right`, `airpods.gen4`).

**Hierarchical earbuds: checked, nothing to add (M3, 2026-12-15).** These three symbols have a single layer, so hierarchical rendering draws them exactly as monochrome: a solid body with the speaker and microphone cut out, no grey tier. Checked two ways. (1) A renderer patch adding `ImageFactory.loadFromSymbolHierarchical(symbolName, pointSize, color)` (`UIImage.SymbolConfiguration(hierarchicalColor:)`, drawn once into a bitmap so the image view cannot re-tint it) was built and shown on the simulator ("Ting Motion", iOS 27.2, Debug), first-run ear step at 64 pt and the Live ear status at 16 pt, dark and light: pixel for pixel the same shapes as the monochrome symbol (`docs/design/built/motion/earbud-hierarchical-before-after.png`: before left, after right, dark above, light below). (2) AppKit on the Mac, the same symbols at 96 pt: `speaker.wave.2` shows its grey waves in hierarchical rendering, the three earbud symbols do not (`earbud-symbol-layers.png`: hierarchical above, monochrome below). The patch was reverted: it added an API, generated bindings and an Android stub for no visible change. The "white body with grey detail" in DESIGN-SYSTEM.md 11 is not something these symbols draw; the earbuds stay monochrome `ink`. Two things learned on the way, for anyone who tries again: a `UIImageView` drew the configured symbol in its own tint (system blue), and with `hierarchicalColor` merged into a point-size configuration the colour was lost too; `withTintColor(_, renderingMode: .alwaysOriginal)` is what kept it.

**Android.** Bundled: Material Symbols (Outlined, weight 400, SVG from `@material-symbols/svg-400@0.49.0`, Apache 2.0) in `src/assets/icons/material/`, one file per `tokens.icon` key; the build converts them to VectorDrawables. `src/ui/androidIcons.ts` imports them and `Icon` draws them through `Image` with `tintColor` when `Platform.OS === 'android'`. A Material Symbol keeps 2/24 of padding around its ink, so it is drawn at 24/20 of the box (the ink fills the box, as an SF Symbol's does at its point size) and overhangs the box like the iOS symbol. The full key → symbol table is `src/assets/icons/material/README.md`. Choices that differ from the list proposed earlier: back is `chevron_left` (the iOS chevron, not Android's arrow), the filled SF symbols use the filled Material ones (`play_arrow-fill`, `stop-fill`, `cancel-fill` for the field's clear button), the phone is `mobile`. Checked on the API 36 emulator, both appearances (`docs/design/built/android/`). Before this, every Android icon was an empty box.

---

## Haptics, Reduce Motion and text size

Built. Haptics: the Platform module's `HapticFeedback`, wired by `installPlatform()` (`setHapticDriver`). Reduce Motion: `Modules/MotionKit` reports it and `src/ui/motion/native.ts` feeds `setReducedMotion`. Text size: below.

## Text size

Every label follows the phone's text size (iOS Dynamic Type, Android font scale), as one multiplier from `AppEvents` (`docs/platform.md` section 8).

- **The kit's `Text`** (`src/ui/Text.tsx`) is the only `Text` the app uses: NitroUI's own draws fixed points on both platforms. It multiplies `fontSize` (to the half point) and `lineHeight` by the label scale. `src/ui/__tests__/text-size.test.ts` fails on any other import of NitroUI's `Text`; the codemod that moved the app over is one line per file (`import { Text } from '<…>/ui/Text'`).
- **The label scale** (`src/ui/textSize.ts`): the system value within `UI_TEXT_SCALE` (0.82 to 1.7). App sets it before the first render and on every change (`src/App.tsx`). It is a store: each kit `Text` subscribes, so a change redraws every label in place, memoised ones included, with the screen, back stack, open sheet and typed text kept. Code that turns a size into a length (a value column, the menu's width) reads `useUiTextScale()` and `scaled(points, scale)`; never a module-level constant built from a type token.
- **The transcript keeps its own rule** (`TRANSCRIPT_SCALE`, 1.35, `src/ui/transcript/layout.ts`): `TranscriptTurn` and `TranscriptLine` set `TranscriptScope`, inside which the kit's `Text` passes sizes through unchanged (they are already scaled by `scaledType`). So a sheet's sentence line and the listening card's answer follow the transcript, and everything around them follows the label scale.
- **Rows grow, text wraps, nothing is cut.** Heights that hold text are floors (`minHeight`): `HeaderRow` (56; a long title wraps and the back button stays on its first line), `ListRow` (56/72, title, subtitle and value wrap, the value takes at most half the row), `Pill` and `TextButton` (label wraps, centred), menu rows (52), `Segmented`, `EarStatus`, `Badge`. The menu widens with the scale up to the screen's margins (350 on an iPhone 14) and the quick view's words widen their toggles. `SoundPair`'s "No voice" may take more than the pair's width. Settings › Spelling stacks "Both" (respelling over pinyin) above the largest standard size.
- **The cap, 1.7,** is the largest scale at which no screen clipped or overlapped on an iPhone 14 (390 pt wide). Found on the simulator with the system at its largest Accessibility size and the cap stepped down (Debug, then every screen again in Release, dark and light: `docs/design/built/textsize/`). At 2.2 the listen control read "Add your k…", the grade bar "Ag…" and Settings › Spelling broke "Sound it out" letter by letter; at 1.8 the grade bar's "Good" met its fill's rounded edge; at 1.7 everything is whole. On iOS 27 the first Larger Accessibility size is about 1.45 and the largest standard size 1.35, so the cap is reached at the second accessibility size and above.
- **Not scaled:** text typed into a `TextInput` and its placeholder (NitroUI 0.4.0 has no font prop on it), icons, pitch lines and tone traces (drawn shapes), and the native English reveal line (`MotionText`, transcript only).

---

## Deviations from the design system

| Spec | What the kit does | Why |
|---|---|---|
| 13.7 "One tap recognizer per line resolves the tap's x to the nearest word" | One `Tap` and one `LongPress` recognizer per word, created once when the word first becomes tappable; word boxes carry half the word gap as padding so they tile the line | NitroUI 0.4.0 tap and long-press recognizers report no touch location (`TapGestureRecognizer.nitro.ts`), so x cannot be resolved. The coverage rule (section 2) holds |
| Section 9 "Pressed (any control): scale to 0.96" for words | Words show no press state | Scaling a word moves text under the reader (principle 3). Tap opens the sheet at once, which is the feedback |
| Section 5 dotted underline: primary method is a clipped bundled SVG | Fallback method: 2 pt dot `View`s, positions computed from the glyph width (Han is exactly 1 em per character) | Deterministic, no asset-pipeline risk at 2 pt (SVG rasterisation size on iOS is unknown without a device). About 13 views per two-character Practising word |
| 13.11 "`fastEffects` changes the colours" | Option label colours change in one frame; the check slides with `fastSpatial` | `Text.color` is not an animatable native property in NitroUI |
| 13.2 outline colour change | The border colour switches in one frame while the fill and radius animate | `UIView` animation blocks do not animate `layer.borderColor` |
| 13.12 Switch pressed state | Handle grows to 28 (the spec's cue); no separate 10% state layer | The spec's own pressed cue for the switch |
| 13.13 focused field | Focus is inferred from the first selection change and cleared when the keyboard hides; `focused` prop overrides | `TextInput` has no focus or blur events in 0.4.0 |
| 13.13 `en.body` `ink` text, `inkQuiet` placeholder | Text, placeholder and keyboard use the system's label colours and keyboard appearance | `TextInput` has no colour, font, placeholder-colour or keyboard-appearance props. The app follows the system appearance, so the text is black on white and white on black and the keyboard matches the page; the placeholder is the system's tertiary label, close to but not exactly `inkQuiet`. Font size is UIKit's default 17, which equals `en.body` |
| 13.18 spinner "rotating once per 0.8 s" | Three dots carrying a wave of light | The motion language forbids spinning (`docs/MOTION.md`) |
| 14.2 English partial tail in `inkQuiet` mid-line | One `Text` per English word in a wrapping row | `Text` takes one colour. Line breaks fall between words as before; letter spacing is unchanged |
| 13.8 sheet drag | The pan is attached to the whole panel and begins only for a downward drag | A sheet whose content scrolls should keep the scroll view's own pan; check on device |
| Section 2 / 13.7 Han rendering | System font (PingFang SC) via `Text` with no font set | As specified; flagged in section 16.2 |
| Gallery captions | Small `inkQuiet` captions name each sample | Gallery chrome for the coordinator; not part of the design |

---

## Token gaps

`src/theme/tokens.ts` is read-only for this unit. These are missing or stale; the kit holds interim values in one place each:

1. ~~Reading-aid band is stale.~~ Fixed: `tokens.readingAid.band` is 25 / 18 / 41 / 8 and `bandHeight()` no longer adds `PITCH_ROOM`. `docs/design/mockups/build.mjs` still adds its own +7 to the token band (line 34) and must drop it, or the mockups' band doubles.
2. **Pitch line sizes** (10 × 5, stroke 1.5, 2 above; 16 × 8) are not in tokens: `pitchLine` in `layout.ts`. The large stroke (2) and gap (3) are the kit's choice; section 6 gives only the size.
3. **List-row chevron.** Section 13.10 uses a chevron; `tokens.icon` has no `chevron.right`. Interim `forward: 'chevron.right'` in `src/ui/Icon.tsx` (`missingFromTokens`).
4. Component measurements from section 13 that have no token (menu row padding 12 / gap 14, back inset 6, back glyph 22, error icon 18, progress count width 56, chevron 16, lightbulb 15, pill border 1.5, paused listen radius 20) live as named constants at the top of each component file.

---

## Verification and what to check on a device first

**Run:**

- `bun run typecheck`: no errors in `src/ui`. (The command currently exits non-zero because of in-progress `src/core` files owned by another worker.)
- `bun test src/ui`: 58 tests, 4 files: transcript layout and state mapping, control math, the hot-path renderer test above, and the motion rules (`motion-timing.test.ts`: no curve overshoots, every spring critically damped, caption legible within 50 ms with no movement, nothing scales from further than 3%, the Reduce Motion form of every step, counting never passes its value).
- Motion on the simulator: mount `MotionLab` (`registerApp(MotionLab)` from `./ui/MotionLab`); `docs/MOTION.md` section 5 has the measurements and `docs/design/motion/` the recordings. (`package.json`'s `test` script covers only `src/core`; scripts are not this unit's to change.)

**Not run:** nothing was rendered. `bun run nitro-ui test` exists but runs tests inside the app on a simulator or emulator (`--platform ios|android`, with a native build); the simulator and native build belong to another worker during this unit. The Gallery has never been on a screen.

**Check these first on the iPhone simulator** (mount `Gallery` with `registerApp(Gallery)`), most likely to look wrong:

1. **Pitch lines.** Rotated 1.5 pt views: edge aliasing (Core Animation does not antialias a rotated layer's straight edges by default) and the tone-3 joint. If they look jagged, the fallback is one tinted bundled image per tone and size.
2. **SF Symbol sizing.** Symbols are scaled into their box with `contain`; check optical size and vertical centring in pills, the ear row (16) and list rows. Earbuds are monochrome: their symbols have one layer ("Hierarchical earbuds" above).
3. **Word box and aid alignment.** The `[ui] word box off plan` dev warning fires if native layout breaks the aid rule. Check 冰箱 (aid wider) and 红烧肉 in all four modes, and that the band heights match the mockups.
4. **Dotted underline vertical position.** Placed at the bottom 2 pt of the 40 pt glyph line; depends on where UIKit puts glyphs inside `lineHeight`.
5. **Caption simulator** (Transcript section, "Simulate captions"): earlier words must not move as words arrive, turn final and change colour.
6. **Meter bars** move by native `setFrame`; a later layout pass could reset them if the layout engine re-delivers their frames.
7. **Spinner** (MaskedView quarter cut) and its rotation smoothness between the 120° steps.
8. **Press in scroll views.** Rows use tap mode and should scroll when dragged; fixed controls use the zero-duration long press, which may block a scroll that starts on them.
9. **Sheet and menu entrances**, scrim darkness (#666 text behind), and sheet drag versus inner scrolling.
10. **TextField** text colour and keyboard: follow the system appearance (checked in both, `docs/design/built/light/`).
11. **Performance:** profile a Release build with Instruments (Time Profiler + Animation Hitches) while the caption simulator runs, per the `nitro-ui-performance` skill.
