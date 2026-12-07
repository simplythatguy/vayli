# Ting UI kit

The shared components every Ting screen is built from. Source: `src/ui/`. Spec: `docs/DESIGN-SYSTEM.md` (sections 4–13). Values come from `src/theme/tokens.ts`; the kit writes no colour of its own.

```ts
import { Pill, ListenControl, TranscriptTurn, Sheet } from '../ui'
import { Gallery } from '../ui/Gallery' // development screen, not in the barrel
```

## Contents

1. [Rules every component follows](#rules-every-component-follows)
2. [Transcript](#transcript)
3. [Components](#components)
4. [Accessibility: what the native step must add](#accessibility-what-the-native-step-must-add)
5. [Icons: what the native step must add](#icons-what-the-native-step-must-add)
6. [Haptics and Reduce Motion: what the native step must add](#haptics-and-reduce-motion-what-the-native-step-must-add)
7. [Deviations from the design system](#deviations-from-the-design-system)
8. [Token gaps](#token-gaps)
9. [Verification and what to check on a device first](#verification-and-what-to-check-on-a-device-first)

---

## Rules every component follows

**Press feedback (section 9).** Every pressable control shows two cues: scale to 0.96 and a 10% state layer (white on black, black on the white primary). Both are applied to the native view from the gesture callback, so a press never re-renders React. `src/ui/press.ts`:

| Mode | Recognizer | Behaviour | Use for |
|---|---|---|---|
| `'hold'` (default) | one `LongPressGestureRecognizer`, `minimumPressDuration = 0` | Pressed on touch-down; action on release; nothing on cancel. Optional `onLongPress` after 0.5 s. | Bars, sheets, fixed controls |
| `'tap'` | `TapGestureRecognizer` (+ a 0.5 s long press if `onLongPress`) | The pressed state flashes for 0.15 s when the tap lands | Rows inside a scroll view, so a drag that starts on a row still scrolls |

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

**Accessibility.** Every component takes an `a11y` prop or derives a label (`IconButton` requires `label`). See [Accessibility](#accessibility-what-the-native-step-must-add).

---

## Transcript

The most important component in the app. `src/ui/transcript/`.

### Transcript input

Structural and minimal, so an adapter from the learning core is a field copy (`src/ui/transcript/types.ts`):

```ts
type WordMark = 'new' | 'heard' | 'practising' | 'known'

interface AidSyllable { respelling: string; pinyin: string; tone: number } // tone 1–4, 5/0 neutral

interface LineWord {
  id: string              // stable for the life of the line, also while partial text is revised
  text: string            // the Chinese glyphs
  state: WordMark | null  // null: particle, number, Latin, punctuation (drawn white, never long-pressable)
  aid?: readonly AidSyllable[]
  isPartial: boolean
  trailing?: string       // punctuation after the word ("，"), drawn beside it, never underlined
}

interface TranscriptLineData {
  id: string
  source: 'roommate' | 'owner' // owner turns show English first, then the Chinese
  speaker?: string             // shown only when set (set it on a change of speaker)
  words: readonly LineWord[]
  english: string              // final English
  englishPartial?: string      // still-revising tail, drawn in inkQuiet
  startedAt: number
  endedAt?: number
}
```

Adapter from `src/core` (`LiveLine.getSnapshot()` returns `{ words: WordView[] }`; `WordView` has `start`, `text`, `kind`, `state`, `readings: { pinyin, respelling, tone }[]`):

```ts
function toLineWords(lineId: string, words: readonly WordView[], isPartialFrom: number): LineWord[] {
  const out: LineWord[] = []
  for (const w of words) {
    if (w.kind === 'punct' && out.length > 0) {
      const prev = out[out.length - 1]!
      out[out.length - 1] = { ...prev, trailing: (prev.trailing ?? '') + w.text }
      continue
    }
    if (w.kind === 'space') continue
    out.push({
      id: `${lineId}:${w.start}`, // start offsets of kept tokens do not change while the tail is revised
      text: w.text,
      state: w.state,
      aid: w.readings.length > 0 ? w.readings : undefined,
      isPartial: w.start >= isPartialFrom,
    })
  }
  return out
}
```

Keep the produced `LineWord` objects when a word did not change (the core's `LiveLine` already reuses unchanged `WordView` objects; cache by `WordView` identity). The kit also compares fields, so new-but-equal objects cost a comparison and nothing else.

### Components

| Component | What it draws |
|---|---|
| `TranscriptTurn` | Speaker name, Chinese line and English in the order the language decides; `turnContentEqual(a, b)` for `List`'s `isContentEqualByType` |
| `TranscriptLine` | A wrapping row of word boxes. `variant`: `'live'`, `'suggestion'`, `'sentence'` (word sheet) |
| `EnglishLine` | English with the partial tail in `inkQuiet` |
| `Suggestion` | The reply suggestion: lightbulb only, quiet aid over every word, play button. Screen-reader label "Suggested reply" |
| `PitchLine` | One tone stroke, `size: 'ruby'` (10 × 5) or `'large'` (16 × 8) |
| `RespelledSyllables` | Respelling syllables joined by "-", a pitch line centred over each. For the word sheet and speaking cards |

```tsx
const onWordPress = useCallback((word: LineWord, line: TranscriptLineData) => openSheet(word, line), [])
const onWordLongPress = useCallback((word: LineWord) => core.markKnown(word.text), [])

<TranscriptTurn line={line} mode={readingAidSetting} onWordPress={onWordPress} onWordLongPress={onWordLongPress} />

// Feed: one List row per turn.
const feed = createListDataSource<{ turn: TranscriptLineData }>({
  isContentEqualByType: { turn: (a, b) => turnContentEqual(a.data, b.data) },
})
const renderers: ListRenderers<{ turn: TranscriptLineData }> = {
  turn: ({ item }) => <TranscriptTurn line={item.data} mode={mode} onWordPress={onWordPress} onWordLongPress={onWordLongPress} />,
}

// Word sheet sentence:
<TranscriptLine words={line.words} mode="none" variant="sentence" highlightId={word.id} onWordPress={retarget} />

// Word sheet reading:
<RespelledSyllables syllables={word.aid.map((s) => ({ text: s.respelling, tone: s.tone }))} ink={color.inkSecondary} size="large" type={readingAid.inline} />
```

### Layout rules it implements

| Rule (design system) | How |
|---|---|
| Word marks (5) | `wordAppearance()` in `layout.ts`: New accent + aid; Heard accent; Practising white + dotted underline; Known white; partial `inkTertiary`, no marks |
| Band reserved above every line (6) | Sound it out 25, Pinyin 18, Both 41, None 8 (`readingAid.band`, pitch room included); word box = band + glyph line (65 / 58 / 81 / 48) |
| Respellings shown as given, no accents (6, owner 2026-12-07) | `aidContent()` passes the string through; tone is a `PitchLine` above each syllable |
| Pitch line (6) | Tone 1 flat at the top, 2 rising, 3 dip, 4 falling, neutral nothing; stroke 1.5 at 10 × 5, centred over its syllable, 2 above the letters. Pinyin mode: no pitch lines |
| Aid wider than word (2, 13.7) | The aid is centred over the glyphs (`alignSelf: 'center'`); when wider, the column takes its width and the glyphs keep their start, so the extra falls after the word. `planWordBox()` states the rule; in `__DEV__` the word checks native frames against it and warns on a mismatch |
| Sized once, never shrinks (principle 3) | A New word lays out its aid from the first frame, invisible while partial. After each layout the word reads its glyph-and-aid column's native width (`getFrame`) into a ref (`nextLock`) and renders the column with `minWidth` = that width while its text and mode are unchanged, so punctuation after the word holds its place too (found in the motion recordings: the lock used to be on the outer box and the full stop jumped). When it turns Known the aid is removed and the width holds |
| Touch area (2) | Each word box is the full line-box height and carries half the 6 pt word gap as padding on both sides; the line row has `marginHorizontal: -3`. Boxes touch, wrapped lines touch, the whole line is covered |
| Tap, long press (5) | Tap opens the sheet (every final word). Long press 0.5 s marks a learnable, not-yet-Known word known and plays the selection haptic. Partial words are not tappable |
| Dotted underline (5) | 2 pt dots at a 5 pt pitch, centred under the glyphs only, in the bottom 2 pt of the glyph line |
| Motion (`docs/MOTION.md`) | A word mounting in a live turn resolves from blur 4 / 20% (legible at 34 ms) on its own `MotionView`; a revised partial refocuses; partial → final and state changes cross-fade that word's layer; the aid resolves and its pitch lines draw in; practising dots draw in. Nothing moves. Off for ended turns (`endedAt` set) unless `animateArrivals` |

### Hot path

NitroUI renders React on the main thread, and captions update several times a second. The design:

- **Stable keys.** Words are keyed by `id`; turns by line id.
- **Three memo levels.** `TranscriptTurn` (field comparison, `turnContentEqual`) → `TranscriptLine` (word-by-word field comparison) → `Word` (its own fields, aid compared syllable by syllable). Appending or revising the tail re-renders the tail words only; earlier words bail out before rendering.
- **No re-render from callbacks.** Each line hands its words one stable events object that reads the latest callbacks through a ref, so a parent passing new lambdas never reaches the words. Pass `useCallback` callbacks to `TranscriptTurn` anyway, or every turn re-renders (their words still bail out).
- **No extra commit to lock widths.** The lock is read in a layout effect after NitroUI's synchronous layout (`resetAfterCommit` solves layout before layout effects run) and stored in a ref. It is used on the next render that needs it.
- **No per-update allocation storms.** Pitch-line geometry for every tone and size is computed once at module load. Gesture recognizers are created once per word, the first time it is tappable. `aidContent` is memoised per word. Single-line labels use `iosRenderer="core-text"`, which the NitroUI guide recommends for text that changes often.
- **English tail.** NitroUI `Text` has one colour, so English is one `Text` per word, keyed by position and memoised; only revised words re-render.

**How it was verified** (`src/ui/__tests__/transcript-hot-path.test.tsx`): the real `TranscriptLine` and `Word` run under React's own reconciler (the renderer's `react-reconciler`, same React instance) with a host config that records every native view created and every `commitUpdate`, the two calls NitroUI's host config turns into native work. NitroUI's native modules are replaced by plain host types. The test asserts:

1. Appending a partial word creates exactly one word's 6 views (box, motion body, column, band, glyph wrapper, glyph) and sends **0** updates to the 5 earlier words.
2. Revising the partial tail (打 → 打扫), then finalising it, sends **0** updates to earlier words.
3. Changing one word from New to Known updates only that word; it is the same native view (not remounted), its aid is gone, and its `minWidth` equals the width the layout pass reported.
4. Re-rendering with equal but new word objects sends **0** updates and creates **0** views.
5. Changing the reading-aid mode re-lays out the line (the owner asked for that).
6. A word arriving in a live line carries the caption entrance (blur 4, opacity 0.2, 0.2 s), the same object for every word, and earlier words receive **0** motion calls.
7. Words of a saved line carry no entrance.
8. Finalising and a state change cross-fade that word only.

Mutation check: with `Word`'s comparator replaced by `() => false`, tests 1–3 fail with 26, 26 and 20 updates to earlier words. Restored, all pass. This proves React-level work, not frame time on a device: profile a Release build in Instruments (see the last section).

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

```tsx
<Pill label={saved ? 'Saved' : 'Save'} toggled={saved} onPress={toggleSave} />
<Pill label="Checking" icon="paste" loading />
```

### IconButton (13.3)

`icon`, `label` (required), `onPress`, `hit` (48 | 56), `glyph` (24), `color`, `badge` (spoken as "Learn, 12 due"), `disabled`, `toggles` (selection haptic), `active` (keeps the pressed circle, e.g. ⋯ while its menu is open).

```tsx
<IconButton icon="learn" label="Learn" hit={56} badge={due} onPress={openLearn} />
```

### TextButton (13.4)

`label`, `icon`, `iconSize` (18–22, default 20), `onPress`, `tone` (`'action'` ink, `'escape'` inkSecondary), `disabled`, `pressMode`.

```tsx
<TextButton label="Mark known" tone="escape" onPress={markKnown} />
```

### ListenControl (13.5)

| Prop | Type | Notes |
|---|---|---|
| `state` | `'listening' \| 'paused' \| 'connecting' \| 'reconnecting' \| 'action'` | From the engine, never from the control's own toggle |
| `levels` | `number[] \| number` | 0–1 per bar; bars move by native `setFrame`, the bars themselves never re-render |
| `subscribeLevels` | `(set) => unsubscribe` | Preferred at display rate: the engine pushes levels straight to the bars, no React render |
| `actionLabel`, `actionIcon` | | `'action'` state: "Add your key" / key, "Allow microphone" / mic |
| `onPress` | | |

Paused morphs to an outline with radius 20 (`listenMorph`, critically damped). Bars rise at once and fall over 160 ms. Connecting and reconnecting show the five dots carrying the waiting wave (no spinner); each state change refocuses the content (`docs/MOTION.md`, "Listen control").

```tsx
<ListenControl state={engine.state} subscribeLevels={engine.onLevels} onPress={engine.toggle} />
```

### EarStatus (13.6)

`mode` (`'split' | 'englishOnly' | 'both' | 'demo'`), `ownerEar`, `englishActive`, `chineseActive` (per-ear output activity from the engine), `onPress` (opens Settings at the ear choice).

### Sheet, SheetSurface (13.8)

`Sheet`: `visible`, `onClose`, `children`, `label`. Render it last inside a full-screen container. Closes on drag down past 25% or faster than 800 pt/s, scrim tap, or handle tap. `SheetSurface` is the panel alone.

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

`Menu`: `visible`, `items: { key, label, icon?, destructive? }[]`, `onChoose(key)`, `onClose`, `right`, `bottom` (the menu's corner, 8 above the trigger). Outside tap closes it; there is no scrim.

```tsx
<Menu visible={open} items={MORE} onChoose={go} onClose={() => setOpen(false)} right={space.margin} bottom={barTop + 8} />
```

### ListRow (13.10)

`title`, `titleLang` (`'zh'` uses `zh.row`), `subtitle`, `value`, `chevron`, `selected` (makes it an option row: selected is white, medium, with a check; unselected `inkQuiet`), `leadingIcon`, `trailing` (a `Switch` or `Segmented`), `disabled`, `onPress`, `onLongPress`. Rows press in `'tap'` mode so lists scroll.

```tsx
<ListRow title="Reading aid" value="Sound it out" chevron onPress={open} />
<ListRow title="Pinyin" value="xièxie" selected={mode === 'pinyin'} onPress={() => setMode('pinyin')} />
```

### Segmented (13.11)

`options: { value, label }[]`, `value`, `onChange`. One check slides between options; every option reserves the check's room, so labels never move.

### Switch (13.12)

`value`, `onChange`, `label` (the row title), `disabled`.

### TextField (13.13)

`label`, `placeholder`, `defaultValue`, `onChangeText`, `error`, `supporting`, `trailingIcon`, `trailingLabel`, `onTrailingPress`, `focused`, `inputRef`.

```tsx
<TextField label="API key" defaultValue={masked} trailingIcon="reveal" trailingLabel="Show key" error={rejected ? 'Google rejected this key. Paste a new one.' : undefined} />
```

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

## Accessibility: what the native step must add

NitroUI 0.4.0 exposes no accessibility API: no label, role, state or announcement on any view (checked in `node_modules/nitro-ui-renderer/src/specs/View.nitro.ts`; the only accessibility code in the package is `UILabel`'s own text and a splash window's `accessibilityViewIsModal`).

**What the kit does now.** It uses NitroUI's documented extension point: `ViewPropsExtension` ("Props other packages add to every component through declaration merging", `ViewPropSetters.ts`). `src/ui/a11y.ts` declares these props on every host view, and `a11yProps(a11y)` is the one place the kit maps its `A11y` model onto them. The renderer skips a prop that has no setter (`updatePropsOnView` in `NitroRendererHostConfig.ts`), so they cost nothing today.

| Prop | Type | UIKit | Android |
|---|---|---|---|
| `accessible` | `boolean` | `isAccessibilityElement` | `importantForAccessibility = YES` |
| `accessibilityLabel` | `string` | `accessibilityLabel` | `contentDescription` |
| `accessibilityRole` | `'button' \| 'toggle' \| 'header' \| 'text' \| 'image' \| 'link' \| 'adjustable' \| 'progress' \| 'switch' \| 'search' \| 'tab' \| 'none'` | `accessibilityTraits` (`.button`, `.header`, `.staticText`, `.image`, `.link`, `.adjustable`, `.updatesFrequently` for progress, `.toggleButton` on iOS 17+) | `AccessibilityNodeInfo.className` (`Button`, `Switch`, `ProgressBar`…) and `setHeading` |
| `accessibilityState` | `{ selected?, checked?, disabled?, busy?, expanded? }` | `.selected`, `.notEnabled`, `accessibilityValue` "on/off" for checked | `isSelected`, `isChecked`/`isCheckable`, `isEnabled` |
| `accessibilityValue` | `string` | `accessibilityValue` | `stateDescription` |
| `accessibilityHint` | `string` | `accessibilityHint` | `tooltipText` / hint |
| `accessibilityElementsHidden` | `boolean` | `accessibilityElementsHidden` | `importantForAccessibility = NO_HIDE_DESCENDANTS` |
| `accessibilityViewIsModal` | `boolean` | `accessibilityViewIsModal` | `accessibilityPaneTitle` + hide siblings |
| `accessibilityLiveRegion` | `'polite' \| 'off'` | post `UIAccessibility.Notification.announcement` with the label when it changes | `accessibilityLiveRegion = POLITE` |

**The native step** (per the `nitro-ui-missing-api` skill, which prefers a small patch to the package that owns the capability, saved with the package manager so it survives a clean install):

1. Patch `nitro-ui-renderer` with `bun patch nitro-ui-renderer`:
   - Add to `View.nitro.ts` (the base `View` spec every host view inherits): `setAccessibility(props: AccessibilityProps): void`, where `AccessibilityProps` is a struct of the nine fields above (all optional).
   - Implement it in the shared Swift `View` protocol extension (sets the `UIView` properties above) and the Kotlin base view (sets `contentDescription` etc. and an `AccessibilityDelegateCompat` for role and state).
   - Register one prop setter per field in `viewPropsSetters` (`ViewPropSetters.ts`) that batches into `setAccessibility`. Because each component spreads `viewPropsSetters` at registration (`View.ts`, `Text.tsx`, `Image.tsx`…), the setters must be added in the package source, not at app runtime.
   - Run `bun run nitro-ui prepare` (Nitrogen regenerates the bindings) and rebuild both platforms.
2. Focus: when a sheet opens, post `.screenChanged` with the sheet; when it closes, post `.screenChanged` with the tapped word's view (section 12). Expose `focusAccessibility(): void` on `View` for that.
3. Check with the issue tracker (github.com/margelo/nitro-ui/issues) for the same gap before or after patching; the skill asks for owner approval before opening an issue.

Labels the kit already produces: words "红烧肉, hóng shāo ròu, new word" (pinyin, not the respelling); the listen control "Listening"/"Paused" with a toggle role; Learn "Learn, 12 due"; ⋯ "More"; ear status "English in your left ear, playing. Chinese in the right ear, quiet"; back "Back"; progress "Review progress" with value "4 of 18"; the sheet handle "Close"; the suggestion "Suggested reply". Partial words are hidden from the screen reader. The snackbar and field errors are polite live regions; the transcript is not (section 12).

---

## Icons: what the native step must add

Section 11: every icon is a real SF Symbol on iOS and the matching Material Symbol on Android. No hand-drawn or approximated glyphs.

**Today (iOS).** `Icon` loads `ImageFactory.loadFromSymbol(name)` (Swift: `UIImage(systemName:)`) once per symbol, caches it, and draws it in an `Image` with `resizeMode="contain"` and `style.tintColor`. These are real SF Symbols. The tint makes `CustomImageView` render the image `.alwaysTemplate`, which is **monochrome**: the earbuds (`airpodpro.left`, `airpodpro.right`, `airpodspro`) draw in one colour instead of hierarchical (white body, grey tip). The `rendering="hierarchical"` prop is already passed by `EarStatus`.

**Today (Android).** `loadFromSymbol` throws on Android. `Icon` reserves the icon's box and draws nothing. No stand-in glyph is drawn anywhere.

**Native addition for hierarchical symbols (iOS)** — patch `nitro-ui-renderer` (same `bun patch` route as above):

```ts
// specs/Image/ImageFactory.nitro.ts
static loadFromSymbolConfigured(
  symbolName: string,
  options: { pointSize: number; weight?: 'regular' | 'medium' | 'semibold'; rendering: 'monochrome' | 'hierarchical'; color: number },
): Image
```

```swift
let config = UIImage.SymbolConfiguration(pointSize: pointSize, weight: weight)
  .applying(rendering == "hierarchical"
    ? UIImage.SymbolConfiguration(hierarchicalColor: UIColor(rgba: color))
    : UIImage.SymbolConfiguration(paletteColors: [UIColor(rgba: color)]))
guard let image = UIImage(systemName: symbolName, withConfiguration: config) else { throw … }
return try HybridImage(uiImage: image.withRenderingMode(.alwaysOriginal))
```

The `Icon` component then calls it for `rendering="hierarchical"` and passes no `tintColor` (a tint would flatten it again). Configuring the point size also gives the symbol its optical size instead of a scaled 17 pt symbol.

**Android.** Bundle the matching Material Symbols (Outlined, weight 400, as SVG, which the build converts to VectorDrawables) in `src/assets/icons/` under the `tokens.icon` keys, and load them through `Image` with `tintColor` when `Platform.OS === 'android'`. The pairs, for the coordinator to confirm: back `arrow_back_ios`, learn `menu_book`, more `more_horiz`, phrases `format_quote`, history `schedule`, settings `settings`, search `search`, close `close`, play `play_arrow`, replay `volume_up`, slower `slow_motion_video`, mic `mic`, micOff `mic_off`, stop `stop`, retry `replay`, check `check`, suggestion `lightbulb`, earLeft/earRight `earbuds` (Material has no left/right earbud), route `earbuds`, alert `warning`, key `key`, trash `delete`, latest `arrow_downward`, reveal `visibility`, conceal `visibility_off`, paste `content_paste`, forward `chevron_right`. Not bundled now: the files must come from Google's Material Symbols release, and Android is only a build target until the iPhone build runs.

---

## Haptics and Reduce Motion: what the native step must add

One app-local Nitro module (`bun run nitro-ui module SystemFeedback`) with:

```ts
export declare class SystemFeedback extends HybridObject {
  constructor()
  haptic(kind: 'selection' | 'success' | 'warning'): void      // UISelectionFeedbackGenerator / UINotificationFeedbackGenerator
  isReduceMotionEnabled(): boolean                                // UIAccessibility.isReduceMotionEnabled
  addOnReduceMotionChangedListener(cb: (on: boolean) => void): ListenerSubscription
  contentSizeCategoryScale(): number                              // for text scaling, section 6
}
```

Wire it once at startup: `setHapticDriver((k) => feedback.haptic(k))`. Reduce Motion is already done: `Modules/MotionKit` reports it and `src/ui/motion/native.ts` wires it. No component changes.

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
| 13.13 `en.body` `ink` text, `inkQuiet` placeholder | Text and placeholder use the system label colours | `TextInput` has no colour, font or placeholder-colour props. Run the app in dark appearance (`Appearance.setColorScheme('dark')` in `App.tsx`) so text is white; the placeholder is then the system's tertiary label, close to but not exactly `inkQuiet`. Font size is UIKit's default 17, which equals `en.body` |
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
2. **SF Symbol sizing.** Symbols are scaled into their box with `contain`; check optical size and vertical centring in pills, the ear row (16) and list rows. Earbuds will be monochrome until the hierarchical addition lands.
3. **Word box and aid alignment.** The `[ui] word box off plan` dev warning fires if native layout breaks the aid rule. Check 冰箱 (aid wider) and 红烧肉 in all four modes, and that the band heights match the mockups.
4. **Dotted underline vertical position.** Placed at the bottom 2 pt of the 40 pt glyph line; depends on where UIKit puts glyphs inside `lineHeight`.
5. **Caption simulator** (Transcript section, "Simulate captions"): earlier words must not move as words arrive, turn final and change colour.
6. **Meter bars** move by native `setFrame`; a later layout pass could reset them if the layout engine re-delivers their frames.
7. **Spinner** (MaskedView quarter cut) and its rotation smoothness between the 120° steps.
8. **Press in scroll views.** Rows use tap mode and should scroll when dragged; fixed controls use the zero-duration long press, which may block a scroll that starts on them.
9. **Sheet and menu entrances**, scrim darkness (#666 text behind), and sheet drag versus inner scrolling.
10. **TextField** text colour on black (needs dark appearance).
11. **Performance:** profile a Release build with Instruments (Time Profiler + Animation Hitches) while the caption simulator runs, per the `nitro-ui-performance` skill.
