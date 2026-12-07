# Native iOS glass: trial and recommendation

Owner, 2026-12-07: "think about if we want to use native ios glass design or not (NO native android ui)".

**Recommendation: no glass. Keep the flat tonal surfaces. The trial switch stays in the code, off.**

## What was tried

`DEV_GLASS` in `src/app/devLaunch.ts` (development builds only, `false` by default) renders these surfaces in Apple's Liquid Glass (`nitro-ui-glass`, `LiquidGlassView`, effect `regular`, following the app's appearance):

| Surface | Flat (shipping) | Glass (trial) |
|---|---|---|
| ⋯ menu (`MenuSurface`) | `raised` fill, radius 20 | glass panel, radius 20 |
| Word sheet (`SheetSurface`) | `raised` fill, top radius 28 | glass panel, top radius 28 |
| "Latest" | bare text button | the button on a glass capsule |
| Bottom bar Learn and ⋯ | bare icons | each on a 56 pt glass circle |

The listen control stays the white primary in both.

Captures: simulator "Ting Motion", iPhone 14 size, iOS 27.2, 2026-12-07. Flat is on the left of each `*-compare.png`.

- `live-11-menu-open-compare.png`: the menu over the transcript
- `live-12-scrolled-back-compare.png`: "Latest" and the bar while scrolled back
- `sheet-01-word-compare.png`: the word sheet
- `scroll-flat.mp4` and `scroll-glass.mp4`: scrolling the transcript with "Latest" showing (7 s each)

## Where glass helps and where it hurts

- **There is almost nothing for it to refract.** Glass earns its keep by showing coloured, moving content through a lens. Ting's page is true black with white text. Over black, the menu and the sheet read as a slightly lighter, slightly uneven grey, close to the flat `raised` tone. On the sheet, the lens edge makes a soft light smear at the bottom near "Mark known" and Save.
- **The bottom controls never have content behind them.** The transcript ends above the bar (the rest line and the soft bottom edge keep text away from it), so in the recording nothing passes behind "Latest", Learn or ⋯. Glass there only adds a capsule and two grey circles. That breaks the design's rules: "secondary buttons on black: bare icon or text" (DESIGN-SYSTEM section 2) and "no box around each item" (minimal UI).
- **Text through the menu.** Where the menu covers the transcript, the lens lets the lines under it show faintly through the panel. That is the "two texts in the same place" the motion rules forbid, and it lowers the rows' contrast.
- **Motion.** Interactive glass brightens under the finger and its lens moves with what is behind it. It is a second, system-owned motion language beside the strict blur-in-place one (`docs/MOTION.md`).
- **Where it could help later:** with the light theme (white page, black text) the sheet and the menu would sit over brighter content, and glass would separate them better than a flat grey. Worth retrying once the light scheme exists, on the sheet and the menu only.

## Fallback (if it is ever turned on)

- **iOS before 26**, or a build with `UIDesignRequiresCompatibility`: `isLiquidGlassSupported` is false, and `GlassSurface` draws the flat surface. No other code path exists.
- **Android**: always flat. No Material or Android system surface replaces it (owner: "NO native android ui").

## How it is built

`src/ui/Glass.tsx` (`GlassSurface`, `startGlassTrial`, `isGlassTrial`). The kit imports only `nitro-ui-glass`'s types, because the package reads a native value when imported, which unit tests cannot load. `App.tsx` passes the view in when `__DEV__ && DEV_GLASS`. To retry: set `DEV_GLASS = true`, then reload.
