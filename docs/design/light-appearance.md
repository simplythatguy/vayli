# Ting in light appearance

Owner, 2026-12-07: "make it responsive to device theme so if device is light mode then background is white text is black, vice versa (colors now)".

Ting follows the phone's appearance (Settings › Display & Brightness › Light, Dark or Automatic). It never forces either one. The dark appearance is the design as it was: a true black page, white ink and one marigold accent. This document specifies the light appearance: a white page, black ink, and every other role re-derived for a white page rather than inverted. It also specifies the app's material for both appearances (owner, 2026-12-07: "give buttons and menus like a transparent + blur effect but not too strong, very subtle").

Nothing about layout, size, weight, spacing or timing changes with the appearance. Only colour changes, together with the five things listed in section 4 that depend on it.

Evidence:
- `docs/design/mockups/light/`: every chosen mockup in light (100 screens), rendered by `build.mjs --scheme=light`.
- `light/options/`: the candidates compared for each decision below.
- `light/pairs/`: dark and light side by side.
- `light/material-dark/`: the dark screens that carry the material.
- `light/checks/`: greyscale and squint renders, and `contrast.json`, the computed table in section 9.

---

## 1. The light scheme

Every value is a role. Components name the role, never a colour. "Same contrast" means the light value has the dark value's WCAG ratio against its own page, to within 0.05.

| Role | Dark | Light | How the light value was found |
|---|---|---|---|
| `page` | #000000 | #FFFFFF | The owner's words |
| `ink` | #FFFFFF | #000000 | The owner's words |
| `inkSecondary` | #C6C6C6 (12.29:1) | **#474747** (9.29:1) | Re-derived; section 2.1. Same contrast (#343434) reads as black on white |
| `inkTranslation` | #ABABAB (9.14) | **#5A5A5A** (6.90) | One step under `inkSecondary` (1.35:1 between them; dark 1.34) |
| `inkTertiary` | #919191 (6.66) | **#666666** (5.74) | Between translation and the floor |
| `inkQuiet` | #777777 (4.69) | **#737373** (4.74) | The floor: the lightest grey that keeps 4.5:1 on white with margin. Inverting #777777 gives #888888, which is 3.54:1 and fails |
| `inkDisabled` | #616161 (3.39) | **#8B8B8B** (3.41) | Same contrast. Exempt from contrast, but still readable as a disabled label |
| `outline` | #777777 | **#737373** | Equals `inkQuiet`, as in dark. 4.74:1 on the page, 4.12:1 on a solid sheet |
| `track` | #353535 (1.71) | **#D6D6D6** (1.45) | Decorative. A light track at the dark track's ratio (#BEBEBE) is a grey bar competing with the progress. The stop dot carries the end, as in dark |
| `raised` | #1B1B1B | **#EFEFEF** | The solid fallback of the surface and sheet material, so it equals their tint (section 6). 1.15:1 on white |
| `raisedHigh` | #2A2A2A | **#E9E9E9** | The control material's tint, and the snackbar's fallback |
| `scrim` | black at 60% | **white at 60%** | Re-defined in both appearances as **the page colour at 60%**: content behind a sheet recedes toward the page and no grey fog appears (section 2.2) |
| `primary` / `onPrimary` | #FFFFFF / #000000 | **#000000 / #FFFFFF** | The primary is the strongest contrast on the page, so on white it is the black fill (section 2.3) |
| `accent` | #E9A23B (9.70) | **#9D5D03** (5.25) | Marigold's hue leaned 7° toward orange and darkened to text contrast (section 2.4) |
| `error` | #FF6B5E (7.52) | **#C5372F** (5.30) | The same coral, darkened at constant hue. White on it is 5.30:1 for the Delete pill |
| `pressedOnPage` | white at 10% | **black at 10%** | Re-defined in both appearances as **`ink` at 10%** (M3's press layer is the content colour) |
| `pressedOnPrimary` | black at 10% | **white at 10%** | Re-defined in both appearances as **`onPrimary` at 10%** |

Rules that hold in both appearances:
- Text on `raised` uses `inkTertiary` or stronger. `inkQuiet` appears on `raised` only at 17 pt or more, or as a graphic (3.85:1 dark, 4.12:1 light).
- No gradients, glows or shadows. Separation is tone, and on white also the material's edge (section 6).
- The accent never fills an area. It appears only as text colour.
- Accent and error are never the only cue: weight, dots, an icon and words carry the same meaning.

## 2. The decisions, with what was compared

### 2.1 The ink ladder: the first step must be wider on white

`light/pairs/09-ladder.png` (`options/said-c-343434-back` against `said-d-474747-back`). The first candidate copied each dark tone's contrast exactly: #343434, #484848, #5C5C5C. On screen the said tone (#343434) is indistinguishable from black. The focus transcript then loses the difference between the chunk being said and the chunks already said, which is its one job.

The reason is optical. On black, white text glows into the dark around it (halation). Stepping white down to #C6C6C6 removes the glow, so a small step in tone reads as a large step. Black on white has no glow to lose, so greys near black all read as black.

So the light ladder is re-derived:
- The first step is wider: 2.26:1 between `ink` and `inkSecondary`, against 1.71:1 in dark. This keeps the same visible recession.
- The floor is fixed: `inkQuiet` at 4.74:1.
- The steps between them are redistributed. Translation and tertiary sit closer together (1.20:1) than in dark (1.37:1). They are never neighbours on one line, so that costs nothing.

### 2.2 What is behind a sheet: the page colour, not black

`light/pairs/10-backdrop.png`. Three candidates were compared:
- **Black at 60%** (the dark rule copied) turns the white page into mid-grey fog. Rejected.
- **Black at 20% with a white sheet** (the stock iOS look) is a grey veil. It also needs a second rule for the same job. Rejected.
- **The page colour at 60%** (chosen). The page stays white; only the content fades toward it, to #999999.

This is the same thing the dark scheme already does: black over a black page dims only the text. One rule now covers both appearances: *the scrim is the page's own colour*. The depth blur from `MOTION.md` (`depth`) is unchanged. On white it turns the faded text into soft grey shapes, not a grey layer.

### 2.3 The primary is the black fill

Every component that assumed "white means primary" changes with `primary`, never with a literal colour:
- the listen control (black, with white meter bars)
- primary pills (Save, Show, Review, Paste key)
- the "Good" grade
- the 96 pt microphone circle
- the badge (a black disc with white digits)
- the switch track when on (black, with a white handle)
- the progress fill and its stop dot

The paused listen control and the Saved toggle stay outlined. Their stroke is `outline`.

Squint check (`light/checks/live-14-pause-squint.png`): as in dark, the solid pill is the heaviest object on the screen. This is by rule (the primary has the strongest contrast). The transcript is the first text the eye reads.

### 2.4 The accent: marigold that survives white

`light/pairs/12-accent.png` and `options/accent-*`. Marigold #E9A23B on white is 2.17:1, too light to read as text. The candidates, each at about 5:1:
- **#996103**: marigold's exact OKLCH hue (72°). Darkened, it reads olive-brown. Rejected.
- **#9D5D03** (chosen): the hue leans 7° toward orange (65°). It stays golden at text contrast, the same move as the system's accessible yellow (Apple's high-contrast yellow sits near 61°).
- **#A35A00**: 12° toward orange. It starts to read as a warning orange, a meaning the accent must not carry. Rejected.

**#9D5D03** measures:
- 5.25:1 on white: text contrast for the 20 pt peek respelling, not only for the 24 pt spotlight.
- 1.77:1 against the line it sits in (`inkSecondary`); dark is 1.27:1.
- In greyscale, #646464 against the line's #474747: 1.57:1, where dark is 1.36:1.

So in both appearances the spotlight in greyscale is told apart by weight (semibold in a regular line) and by its gloss at the pause, and the light one is slightly better (`light/checks/live-04-both-ears-greyscale.png`). Practising dots are drawn in `ink` and survive greyscale in both appearances.

### 2.5 The material on white

`light/pairs/11-material.png` and `options/material-*`.
- **White tint** (the current `material.light` placeholder in `tokens.ts`): over blank page the menu has no surface at all. Rejected.
- **#E2E2E2**: a grey slab. Rejected.
- **No edge**: the menu's lower half lies over blank page and its edge disappears. Rejected.
- **Chosen**: #EFEFEF at 86% with an edge of black at 8%, 0.5 pt. Section 6.

## 3. Weight, size and halation: no change by appearance

White on black reads heavier than black on white: light strokes spread into the dark around them. M3 says the same ("the same text may appear heavier" in dark), and the dark design already keeps large Chinese regular for that reason. The question is whether light should then be one weight heavier, or larger.

Decision: **sizes and weights are identical in both appearances.** Reasons:
1. **A weight change moves text.** Semibold and regular have different advance widths, so a weight change re-breaks lines. iOS Automatic appearance switches at sunset, so the transcript would re-break in the middle of a conversation. That breaks principle 3 ("text never moves under the reader"; a closed chunk never re-breaks). M3's fix is a negative *grade*, which changes weight without changing width. Neither NitroUI nor SF Pro on iOS exposes grade.
2. **The hierarchy is already set by weight.** A semibold lead over a regular secondary line reads the same in both appearances (`light/pairs/02-live-speaking.png`).
3. **The optical difference is handled in tone.** The light ladder's wider first step (2.1) restores the recession that halation gives dark for free.

## 4. What is not a colour swap

1. **Soft edges** (13.24): content beyond an edge goes out of focus and fades into the **page colour**: black in dark, white in light. The same smoothstep curve, bands and blur strips. `SoftEdges` takes `page` from the scheme. A literal black ramp on a white page would show as a dark band.
2. **The page behind a sheet** recedes by depth blur plus the page-colour scrim (2.2). It never shows a grey layer on either page.
3. **SF Symbols**: always tinted with an ink role, never shipped pre-coloured. The earbuds use hierarchical rendering with `hierarchicalColor: ink`: a white body with grey detail on black, a black body with grey detail on white (`light/first-04-ear.png`). UIKit derives the secondary layer from the tint, so no second colour is defined.
4. **Status bar**: the default style, which follows the appearance (white glyphs on black, black glyphs on white). Nothing may set `.lightContent`, and Info.plist must not carry `UIStatusBarStyle` or `UIUserInterfaceStyle`. On Android, set light or dark status-bar icons from the scheme (`WindowInsetsControllerCompat.isAppearanceLightStatusBars`).
5. **Keyboard**: follows the appearance (light keyboard on white, `light/search-01-recent.png`). NitroUI's `TextInput` has no `keyboardAppearance` prop. It follows the system once the app stops forcing dark. The same is true of its text and placeholder colours (`src/ui/TextField.tsx`).
6. **Launch screen**: the empty `UILaunchScreen` dictionary already paints the system background, which is black or white by appearance. Make it explicit with `UIColorName` set to a colour asset `Page` (Any #FFFFFF, Dark #000000), so the launch matches the first frame in both appearances.
7. **Switching while open**: when the appearance changes (Automatic at sunset, Control Centre), every colour changes in place in one 360 ms cross-fade on `settle` (`choreo.mark`). Nothing re-lays out. This is a colour cross-fade of unchanged glyphs, which `MOTION.md` rule 4 allows.

### The motion language, restated for both appearances

"Light resolving out of black" becomes **content resolving out of the page**. Things arrive by coming into focus out of the page colour (blur and opacity together). They leave by going out of focus into it. They change state by cross-fading in place. What is behind a sheet or menu recedes by defocus and by fading toward the page.

Every duration, curve, blur radius and opacity in `MOTION.md` and `choreo` is unchanged. Only the colour an arrival resolves *from* is the page's.

## 5. Token structure

### Shape

Roles keep their names. Each role has one value per appearance. Components read the active scheme, never `ref` and never a literal.

```ts
// src/theme/tokens.ts
export type Scheme = 'dark' | 'light'

/** Reference palettes: raw values per appearance. Nothing outside this block holds a literal colour. */
export const ref = {
  dark: { /* black, white, grey10, grey17 … marigold, coral (as today) */ },
  light: { white, black, grey94: 0xefefefff, grey92: 0xe9e9e9ff, grey84: 0xd6d6d6ff,
           grey28: 0x474747ff, grey36: 0x5a5a5aff, grey42: 0x666666ff, grey48: 0x737373ff, grey58: 0x8b8b8bff,
           amber: 0x9d5d03ff, red: 0xc5372fff },
} as const

/** System roles per appearance (section 1). Both schemes have exactly the same keys. */
export const colors = {
  dark: { page, raised, raisedHigh, scrim, ink, inkSecondary, inkTranslation, inkTertiary, inkQuiet, inkDisabled,
          outline, track, primary, onPrimary, accent, error, pressedOnPage, pressedOnPrimary },
  light: { /* the same keys, the light values */ },
} as const satisfies Record<Scheme, Record<ColorRole, number>>
export type ColorRole = keyof (typeof colors)['dark']

/** The material (section 6), already per appearance in tokens.ts. */
export const material = { dark: { … }, light: { … } } as const
```

- **The hook.** `useScheme()` wraps NitroUI's `useColorScheme()` (from `nitro-ui-renderer`, which re-renders on change) and returns `colors[scheme]` and `material[scheme]`. Every component reads colours through it. Code outside React (MotionKit native views, `SoftEdges`) receives the resolved number as a prop, so native code never assumes black.
- **No literal black or white in components.** A lint (a `bun test` that scans `src/ui` and `src/screens` for `0x000000`, `0xffffff`, `ref.` and `color.`) enforces it.
- **Tokens that reference colours by value must resolve per scheme.** `wordMark.*.ink`, `dottedUnderline.color` and `chunkLine.*.ink` resolve per scheme. `chunkLine` already names roles (`'ink'`), which is the right form; `wordMark` and `dottedUnderline` hold dark numbers today, so they become role names too.
- **Tests that assert dark numbers** become per-scheme. For example, `controls-math.test.ts` expects `withAlpha(color.ink, 0.5)` to be `0xffffff80`.

### Tokens that change name or meaning

| Token | Change |
|---|---|
| `color` | Becomes `colors[scheme]`. The single export goes; `color.x` call sites (about 320, counted by grep) read from `useScheme()` |
| `ref.black`, `ref.white`, `ref.grey*`, `ref.marigold`, `ref.coral` | Move under `ref.dark`. `ref.light` is new |
| `scrim` | Meaning: **the page colour at 60%** (was "black at 60%") |
| `pressedOnPage` | Meaning: **`ink` at 10%** (was "white at 10%") |
| `pressedOnPrimary` | Meaning: **`onPrimary` at 10%** (was "black at 10%") |
| `primary`, `onPrimary` | Meaning: "the one filled control" and "its content". No longer "white" and "black" |
| `raised`, `raisedHigh` | Meaning: **the tone a surface takes off the page**, and the material's solid fallback. In light they are darker than the page. "Raised means lighter" becomes "raised means a tone step from the page" |
| `accent` | Meaning unchanged; the value is per scheme. The comment's "2.17:1 against white" moves to the dark entry |
| `material.light` | Placeholder replaced by section 6's values |
| `wordMark.*.ink`, `dottedUnderline.color` | Numbers become role names |
| `choreo.depth` comment | "blur 5, black 40%" becomes "blur 5, the page colour at 40%" |

## 6. The material, in both appearances

Surfaces (the ⋯ menu, sheets, the snackbar) and floating controls (the bar's and headers' icon buttons, "Latest") are a tint over a light blur of what is behind them. The primary is solid. Text buttons inside content or on a sheet (Mark known, Get a key, Cancel) and the sound pair stay bare: a material disc on each would be a box per item on a surface (MUI 6).

The dark values are the kit's (`tokens.ts` `material.dark`, as the kit worker set them). The light values are this document's.

| Kind | Used by | Dark tint, alpha, blur | Light tint, alpha, blur | Solid fallback |
|---|---|---|---|---|
| `surface` | ⋯ menu, snackbar | #1B1B1B, 0.86, 6 | **#EFEFEF, 0.86, 6** | `raised` |
| `sheet` | word, phrase and confirm sheets | #1B1B1B, 0.90, 6 | **#EFEFEF, 0.90, 6** | `raised` |
| `control` | Learn, ⋯, back, header icons, "Latest" | #2A2A2A, 0.78, 6 | **#E9E9E9, 0.78, 6** | `raisedHigh` |
| `primary` | listen control, pills, the 96 mic | #FFFFFF, 1, 0 | **#000000, 1, 0** | itself |
| `edge` | see below | white at 8%, 0.5 pt, controls only | **black at 8%, 0.5 pt, every material shape** (the sheet: its top edge only) | none |

- **Tint.** In each appearance the tint equals that scheme's `raised` or `raisedHigh`. Over a blank page, the material looks exactly like the flat surface it replaces (dark #171717, light #F1F1F1), and the solid fallback is the same colour.
- **No saturation boost** (iOS materials add one). The app is neutral, and a boosted spotlight passing under the menu would be the loudest thing on the screen.
- **The edge on white.** A pale panel over a white page has no edge where nothing is behind it (`options/material-d-no-edge`). The 0.5 pt black-8% line supplies one. In dark, the tone step is the edge for surfaces, and a white line around a dark panel would glow. The kit keeps its edge on dark controls only.
- **Solid fallback**: alpha 1, no blur, the tint colour. It is used when blur is unavailable (Android before 12), when Reduce Transparency is on, and in Low Power Mode. Section 9's contrast on `raised` and `raisedHigh` is the fallback's contrast.
- **Blur** 6 in both appearances: subtle, as the owner asked. What is behind is softened, not smeared. It is not a substitute for contrast: the rules below hold even with no credit for the blur.

### Text on the material: worst case, computed

Section 9's second table gives, for each kind and appearance, the backdrop colour in three cases:
- over blank page
- over the densest real content, blurred as the material blurs it: the owner's 34/46 semibold Chinese, wall to wall, in `ink`. The darkest (light) or brightest (dark) pixel was measured from a render.
- over solid `ink` (no credit for the blur)

For the sheet, the scrim is included, because a sheet never lies over the page directly. The rules that follow, for both appearances:

| Where | Allowed | Weakest measured | Why |
|---|---|---|---|
| ⋯ menu (`surface`) | text and icons in `ink`. A quieter glyph (quick view "off") uses **`inkTertiary`**, never `inkQuiet` | `ink` 11.2 (dark, solid ink behind), 13.34 (light). `inkTertiary` as a graphic 3.55 / 3.65 | `inkQuiet` falls to 2.50 / 3.01 over solid ink and 2.82 over dense dark text. The menu has no scrim, so full-ink transcript can pass under it |
| Snackbar (`surface`) | message `inkSecondary`, action `ink` | 6.56 / 5.90 | |
| Sheets (`sheet`) | every text role down to `inkTertiary`; `inkQuiet` only for the handle and other graphics | `inkTertiary` 4.99 dark, 4.60 light; `inkQuiet` 3.51 / 3.80 | The scrim fades what is behind before the sheet blurs it |
| Controls (`control`) | glyphs and labels in `ink` only | 7.00 dark, 10.36 light | Controls float over full-ink content |
| Error text | on the page only, never on the material | light sheet 4.25 at worst | Every error in the app already sits on the page; the Delete pill on a sheet is a fill (graphic, 3:1 or more) |

### How the mockups draw it

Headless WebKit does not paint `backdrop-filter` (checked: a test page with two backdrop-blurred panels rendered both unblurred). The soft edges in every earlier mockup show only their fade for the same reason. So `build.mjs` draws the material the way the compositor does: for each material element, a copy of everything beneath it (its own layer removed), blurred with `filter: blur(6px)`, clipped to the element's shape, under the tint. The blur in the light renders is real blur over the real screen content.

## 7. Builders' change list

Specified here, built later by the kit and app workers. This unit changed no app code.

1. **`src/App.tsx`**: delete `forceDark()` and its layout-effect call (`Appearance.setColorScheme('dark')`). Following the system is the default. Call `setColorScheme('auto')` only if something else may have forced a scheme.
2. **`src/theme/tokens.ts`**: section 5's shape. Set `ref.light`, `colors.light` and `material.light` from sections 1 and 6. Resolve `wordMark` and `dottedUnderline` by role. Update the comments in the list in section 8.
3. **A `useScheme()` hook** in `src/ui`, and every component and screen reading colours through it. There are about 320 `color.*` uses in `src/` and 78 files import the tokens (grep, 2026-12-07).
4. **`src/ui/SoftEdges.tsx` and MotionKit's `SoftEdges`**: fade into `page`, passed in, not black.
5. **`src/ui/Sheet.tsx`, `Menu.tsx`, MotionKit `MotionBackdrop`**: the depth dim uses `scrim` (the page colour), not black. Add the material per section 6, including the light edge on surfaces and the solid fallback under Reduce Transparency. Read `UIAccessibility.isReduceTransparencyEnabled` alongside Reduce Motion.
6. **`src/ui/Icon.tsx`**: hierarchical symbols take `hierarchicalColor` from `ink` per scheme. No pre-coloured images.
7. **`src/ui/TextField.tsx`**: correct as it is once dark is no longer forced (text, placeholder and keyboard follow the system). Update its comment.
8. **iOS project**: keep Info.plist free of `UIUserInterfaceStyle` and `UIStatusBarStyle`. Give `UILaunchScreen` a `UIColorName` (`Page`, Any white, Dark black). **Android**: light or dark system-bar icons from the scheme.
9. **Appearance switch while open**: one 360 ms colour cross-fade (section 4.7). Nothing re-lays out.
10. **Tests**: the motion and contrast tests gain a light case. Add a test that every `colors.light` role meets section 9's minimum, and the literal-colour lint from section 5.
11. **`docs/design/mockups/build.mjs`** already renders both appearances. `--scheme=light` writes `light/`, and `--material` writes `light/material-dark/`. When `tokens.ts` carries the light values, replace `LIGHT_COLOR` and `LIGHT_MATERIAL` in `build.mjs` with the token import.

## 8. Places the design text says "black" or "white" but means "page" or "ink"

`docs/DESIGN-SYSTEM.md` is updated in this unit. These files belong to other workers and still read as dark-only. Each phrase should read as the role in brackets:

- **`docs/MOTION.md`**:
  - l.72 and l.135, "blur 5, black 40%" (the page colour at 40%)
  - l.96, "fades into the black" (into the page)
  - l.125, "white pill" (the primary pill)
  - l.129, "white, icon and label" (primary)
  - l.203, "a black layer that dims it" (a page-coloured layer)
  - the headline phrase "light resolving out of black" (section 4 above)
- **`docs/design/calm-transcript.md`**:
  - l.58, 76, 98, 123 and 201, "plain white" (plain `ink`)
  - l.114, "in white, not marigold" (in `ink`, not `accent`)
  - l.173, "(24, white)" (`ink`)
  - l.180, "white otherwise" and "2 pt white underline" (`ink`)
  - l.267, "light resolving out of black" (out of the page)
  - l.297 and l.579, "true black (and white)" (the page and ink; dark appearance)
  - l.377, "Final words are white" (`ink`)
  - l.442, "full-white block" (full-ink block)
  - l.457, 473, 474 and 923, "into the black" and "clean black" (into the page, clean page)
  - l.582, "being said in white" (`ink`)
  - l.593, "on black" (on the page)
  - l.596, "white text on black reads heavier" (true of dark only; section 3 above)
  - l.706 and l.881, "large white type" and "the white English line" (`ink`)
  - l.978, "clear black" (clear page)
  - l.995 and l.999, "a 10% white layer on black" (an `ink` layer at 10% on the page)
- **`src/theme/tokens.ts`** comments:
  - l.14 "white at 38%", l.19 "against white", l.30 "white text under it becomes #666666", l.45 "the white primary fill" and l.58 "plain white": all dark-only; move them to the dark entries
  - l.165–168: the material's contrast note, which counts white behind; the light case is in section 6
  - l.235 "into the black" (into the page)
  - l.345 "light resolving out of black"
  - l.422 "black 40%" (the page colour at 40%)

## 9. Contrast, both appearances

Computed by `build.mjs --scheme=light` into `light/checks/contrast.json`. WCAG 2 ratios. Greyscale uses the CSS `grayscale(1)` matrix. Dark values are read from `tokens.ts`; light values from section 1. "Need" is the minimum for the use: 4.5:1 for text, 3:1 for large text, control edges and meaningful graphics. "n/a" marks a pair that is exempt or not a legibility pair. Every pair with a minimum passes in both appearances.

| Foreground on background | Need | Dark | Ratio | Light | Ratio | Used for |
|---|---|---|---|---|---|---|
| `ink` on `page` | 4.5:1 | #FFFFFF on #000000 | 21 | #000000 on #FFFFFF | 21 | text |
| `ink` on `raised` | 4.5:1 | #FFFFFF on #1B1B1B | 17.22 | #000000 on #EFEFEF | 18.26 | text |
| `ink` on `raisedHigh` | 4.5:1 | #FFFFFF on #2A2A2A | 14.35 | #000000 on #E9E9E9 | 17.3 | text |
| `inkSecondary` on `page` | 4.5:1 | #C6C6C6 on #000000 | 12.29 | #474747 on #FFFFFF | 9.29 | text |
| `inkSecondary` on `raised` | 4.5:1 | #C6C6C6 on #1B1B1B | 10.08 | #474747 on #EFEFEF | 8.08 | text |
| `inkSecondary` on `raisedHigh` | 4.5:1 | #C6C6C6 on #2A2A2A | 8.4 | #474747 on #E9E9E9 | 7.65 | text |
| `inkTranslation` on `page` | 4.5:1 | #ABABAB on #000000 | 9.14 | #5A5A5A on #FFFFFF | 6.9 | text |
| `inkTranslation` on `raised` | 4.5:1 | #ABABAB on #1B1B1B | 7.5 | #5A5A5A on #EFEFEF | 6 | text |
| `inkTranslation` on `raisedHigh` | 4.5:1 | #ABABAB on #2A2A2A | 6.25 | #5A5A5A on #E9E9E9 | 5.68 | text |
| `inkTertiary` on `page` | 4.5:1 | #919191 on #000000 | 6.66 | #666666 on #FFFFFF | 5.74 | text |
| `inkTertiary` on `raised` | 4.5:1 | #919191 on #1B1B1B | 5.47 | #666666 on #EFEFEF | 4.99 | text |
| `inkTertiary` on `raisedHigh` | 4.5:1 | #919191 on #2A2A2A | 4.55 | #666666 on #E9E9E9 | 4.73 | text |
| `inkQuiet` on `page` | 4.5:1 | #777777 on #000000 | 4.69 | #737373 on #FFFFFF | 4.74 | text: the lowest text tone |
| `inkQuiet` on `raised` | 3:1 | #777777 on #1B1B1B | 3.85 | #737373 on #EFEFEF | 4.12 | text at 17 pt or more, and graphics |
| `inkDisabled` on `page` | n/a | #616161 on #000000 | 3.39 | #8B8B8B on #FFFFFF | 3.41 | disabled (exempt) |
| `outline` on `page` | 3:1 | #777777 on #000000 | 4.69 | #737373 on #FFFFFF | 4.74 | control edge |
| `outline` on `raised` | 3:1 | #777777 on #1B1B1B | 3.85 | #737373 on #EFEFEF | 4.12 | control edge on a sheet (Saved) |
| `track` on `page` | n/a | #353535 on #000000 | 1.71 | #D6D6D6 on #FFFFFF | 1.45 | decorative; the stop dot carries the end |
| `onPrimary` on `primary` | 4.5:1 | #000000 on #FFFFFF | 21 | #FFFFFF on #000000 | 21 | pill label, badge digit, meter |
| `primary` on `page` | 3:1 | #FFFFFF on #000000 | 21 | #000000 on #FFFFFF | 21 | pill against the page |
| `accent` on `page` | 4.5:1 | #E9A23B on #000000 | 9.7 | #9D5D03 on #FFFFFF | 5.25 | spotlight word, peek respelling |
| `error` on `page` | 4.5:1 | #FF6B5E on #000000 | 7.52 | #C5372F on #FFFFFF | 5.3 | error text and icon |
| `error` on `raised` | 4.5:1 | #FF6B5E on #1B1B1B | 6.17 | #C5372F on #EFEFEF | 4.61 | error on a solid sheet |
| `onPrimary` on `error` | 4.5:1 | #000000 on #FF6B5E | 7.52 | #FFFFFF on #C5372F | 5.3 | Delete pill label |
| `ink` on `inkSecondary` | n/a | #FFFFFF on #C6C6C6 | 1.71 | #000000 on #474747 | 2.26 | focus step, lead line: being said against said |
| `inkSecondary` on `inkTranslation` | n/a | #C6C6C6 on #ABABAB | 1.34 | #474747 on #5A5A5A | 1.35 | focus step, secondary line |
| `accent` on `inkSecondary` | n/a | #E9A23B on #C6C6C6 | 1.27 | #9D5D03 on #474747 | 1.77 | spotlight against its line (hue and weight carry it) |
| `accent`, greyscale, on `inkSecondary`, greyscale | n/a | #AAAAAA on #C6C6C6 | 1.36 | #646464 on #474747 | 1.57 | greyscale: spotlight against its line; weight and the gloss are the other cues |
| `ink` under the scrim, on `page` | n/a | #666666 on #000000 | 3.66 | #999999 on #FFFFFF | 2.85 | what transcript text behind a sheet becomes |

The material, worst cases. "Behind it" gives the dark / light colour behind the material in that case.

| Material | Behind it | Dark backdrop | ink | inkSecondary | inkTertiary | inkQuiet | error | Light backdrop | ink | inkSecondary | inkTertiary | inkQuiet | error |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| surface | blank page (#000000 / #FFFFFF) | #171717 | 17.93 | 10.5 | 5.69 | 4 | 6.42 | #F1F1F1 | 18.59 | 8.23 | 5.08 | 4.2 | 4.69 |
| surface | densest text, blurred (#C3C3C3 / #444444) | #333333 | 12.63 | 7.4 | 4.01 | 2.82 | 4.52 | #D7D7D7 | 14.59 | 6.46 | 3.99 | 3.29 | 3.68 |
| surface | solid ink (#FFFFFF / #000000) | #3B3B3B | 11.2 | 6.56 | 3.55 | 2.5 | 4.01 | #CECECE | 13.34 | 5.9 | 3.65 | 3.01 | 3.37 |
| sheet | blank page (#000000 / #FFFFFF) | #181818 | 17.76 | 10.4 | 5.63 | 3.97 | 6.36 | #F1F1F1 | 18.59 | 8.23 | 5.08 | 4.2 | 4.69 |
| sheet | densest text under the scrim (#4E4E4E / #B4B4B4) | #202020 | 16.29 | 9.54 | 5.17 | 3.64 | 5.83 | #E9E9E9 | 17.3 | 7.65 | 4.73 | 3.91 | 4.37 |
| sheet | solid ink under the scrim (#666666 / #999999) | #232323 | 15.72 | 9.2 | 4.99 | 3.51 | 5.63 | #E6E6E6 | 16.83 | 7.44 | 4.6 | 3.8 | 4.25 |
| control | blank page (#000000 / #FFFFFF) | #212121 | 16.1 | 9.43 | 5.11 | 3.6 | 5.76 | #EEEEEE | 18.1 | 8.01 | 4.95 | 4.09 | 4.57 |
| control | densest text, blurred (#C3C3C3 / #444444) | #4C4C4C | 8.59 | 5.03 | 2.72 | 1.92 | 3.07 | #C5C5C5 | 12.17 | 5.38 | 3.33 | 2.75 | 3.07 |
| control | solid ink (#FFFFFF / #000000) | #595959 | 7 | 4.1 | 2.22 | 1.56 | 2.51 | #B6B6B6 | 10.36 | 4.58 | 2.83 | 2.34 | 2.61 |

Reading the material table: the roles section 6 allows on each kind pass in every row. The cells under 4.5 belong to roles section 6 keeps off that kind:
- no `inkQuiet` on the menu or controls
- no `inkTertiary` text on controls
- no error text on any material

## 10. Rebuilding

From `Ting/`:

```
node docs/design/mockups/build.mjs --scheme=light <dir containing node_modules/playwright>   # light/, options/, checks/
node docs/design/mockups/build.mjs --material <dir containing node_modules/playwright>       # light/material-dark/
```

Neither touches a dark file. A plain run (no flag) produces the dark set exactly as before: every generated dark HTML was compared byte for byte against the previous script's output.
