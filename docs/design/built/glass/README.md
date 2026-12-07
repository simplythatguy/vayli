# Surfaces: flat, the app's material, system glass

Owner, 2026-12-07: "give buttons and menus like a transparent + blur effect but not too strong, very subtle". Earlier: "think about if we want to use native ios glass design or not (NO native android ui)".

**The pick: the app's own subtle material** (`src/ui/Material.tsx`, `material` tokens). System glass was evaluated and is kept only as a development comparison.

## What the material is

A light blur of what is behind (MotionKit's `MotionBackdrop`, gaussian, 6 pt) under a low-opacity tint of the surface colour. No shine, no gradient, no refraction. The values come from `material` in `src/theme/tokens.ts`, one set per appearance (`light` is a placeholder until the light scheme is specified).

| Kind | Used by | Tint | Alpha | Blur | Edge |
|---|---|---|---|---|---|
| `surface` | ⋯ menu | `grey10` | 0.86 | 6 | none |
| `sheet` | word, sentence and confirm sheets | `grey10` | 0.93 | 6 | none |
| `control` | "Latest", Learn and ⋯ on the bottom bar (icon buttons that float over content) | `grey17` | 0.78 | 6 | 0.5 pt white at 8% |
| `primary` | the listen control and pills | white | **1 (solid)** | none | none |

**Legibility, worst case** (solid white directly behind, no credit for the blur; sRGB compositing):

| Surface | Text on it | Contrast |
|---|---|---|
| Menu (0.86) | white rows | 11.2:1 |
| Sheet (0.93) | white / `inkSecondary` / `inkTertiary` | 14.2:1 / 8.3:1 / 4.49:1 |
| Control (0.78) | white glyphs and labels | 7.0:1 |

In practice the blur averages bright strokes with the black page, so what is behind is much darker than solid white.

**Fallback:** where the backdrop cannot blur (Android; any device without backdrop blur) or **Reduce Transparency** is on (iOS; MotionKit now reports it and the kit listens), the tint is drawn solid at alpha 1. That is exactly the earlier flat surface.

## Comparison (simulator "Ting Motion", iPhone 14 size, iOS 27.2)

`*-compare.png`: flat | material | system glass, the same frame over the same transcript text.

- `live-11-menu-open-compare.png`, the ⋯ menu with its quick view row
- `sheet-01-word-compare.png`, the word sheet
- `listen-control-alpha-1.png` and `listen-control-alpha-0.94.png`, the primary solid and nearly opaque
- `scroll-flat.mp4` and `scroll-glass.mp4` (earlier), scrolling with "Latest" showing

What the captures show:

- **Menu.** The material softens the line of text behind the panel's edge without smearing it; the rows read exactly as on the flat panel. System glass at its default (`regular`) adds a refracting rim, a brighter lens, and more of the text showing through the panel. Under rule 4 of `docs/MOTION.md` that is two texts in one place, and on a true-black page there is nothing colourful for the lens to show.
- **Sheet.** The material is almost indistinguishable from flat. The one thing behind the sheet's bottom is the white listen control, which shows as a faint glow beside Save; at 0.93 it is barely visible. System glass makes that glow a bright smear.
- **Bottom bar.** The transcript ends above the bar, so nothing scrolls behind "Latest", Learn or ⋯. The material gives them a quiet shape (the owner asked for buttons with the effect). Glass gives them a heavier, shinier one.
- **Listen control.** At 0.94 over black it reads as light grey with a brighter rim, like a disabled control, and nothing ever passes behind it. **Solid chosen**: it stays the one unmistakable action.

**Why not system glass, even at its most restrained:** the `clear` effect drops the tint, so the text behind shows more, not less. The `regular` effect's rim and lens are the "shine" and "refraction" the brief rules out. The material does what the owner asked (transparent, blurred, very subtle) with values the app controls in both appearances, and the same fallback on Android.

## Performance

One backdrop per visible surface; its blur filter is installed only while it shows. The frame meter during a 44 s streaming paragraph (Release, simulator, the bar's two control circles live) reported 0 hitches and 0 dropped frames, p99 16.7 ms (`docs/MOTION.md`, "How text arrives"). Earlier, the soft edges' four backdrop strips cost about 10 hitches in 12 s of fast scrolling in Debug (46 → 36 without them). That was not reduced further, because Release scrolling showed no hitches.

**Not measured:** the menu open over a streaming paragraph in Release. A `live-para-menu` fixture exists for it.

## How to compare again

`DEV_SURFACE` in `src/app/devLaunch.ts` (development builds): `'material'` (the design), `'flat'`, or `'glass'` (Liquid Glass, iOS 26+, through `nitro-ui-glass`, which the kit imports only as types).
