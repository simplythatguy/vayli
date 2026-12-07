# Material 3 Styles: digest for Ting

Scope: every saved page under `https://m3.material.io/styles` (37 pages: the Styles index plus Color, Elevation, Icons, Motion, Shape, Spacing and Typography). Each page was read in full.

How to read the numbers:

- A number with a page URL next to it is quoted from that page.
- **[token source]** marks a value that sits in a collapsed token widget on the page. The saved text shows only the widget's folder names, not the values. These values come from Material's published token set (Material Color Utilities and the Jetpack Compose `material3` token files). They are not in the saved text. Check them against the live token tables before treating them as final.
- **[computed]** marks a contrast ratio or hex value that was calculated with the WCAG 2 relative-luminance formula and the CIE L\* to sRGB conversion. HCT tone equals L\* for greys with zero chroma.

Coverage gaps:

- `https://m3.material.io/styles/motion/easing-and-duration/applying-easing-and-duration` failed to save (`_status.tsv`: `FAIL short:123`). It is not in the reference folder, so it was not read.
- These pages hold their numbers in collapsed token widgets, so the saved text has no values for them: `styles/color/static/baseline` (all scheme hex values), `styles/typography/type-scale-tokens` (sizes, line heights, weights and tracking), `styles/motion/overview/specs` and `styles/motion/easing-and-duration/tokens-specs` (spring stiffness and damping), `styles/elevation/tokens` (only the level-to-dp table is readable), and `styles/shape/corner-radius-scale` (its values are readable).
- No saved page is empty. `styles/shape/shape-morph`, `styles/color/resources` and `styles/color/dynamic/content-based-source` are short (fewer than 50 lines).

---

## a. Pages read

| # | URL | Takeaway |
|---|-----|----------|
| 1 | https://m3.material.io/styles | Index page. Styles are color, elevation, icons, motion, shape and typography, all set through the theme. |
| 2 | https://m3.material.io/styles/color/system/overview | The color system has 26+ roles, built-in dark theme and three contrast levels (added May 2025). Tone-based surface roles replaced the +1…+5 elevation overlays in Feb 2023. |
| 3 | https://m3.material.io/styles/color/system/how-the-system-works | Source color → 5 key colors → tonal palettes (tones 0–100) → roles. Contrast levels: standard, medium (3:1) and high (7:1). HCT tone sets contrast. |
| 4 | https://m3.material.io/styles/color/roles | Defines all roles: accent, error, surface plus five surface containers, inverse, outline and outline variant, fixed, and dim/bright. Each role has rules for what it pairs with. |
| 5 | https://m3.material.io/styles/color/choosing-a-scheme | Static scheme or dynamic scheme. iOS products are told to use static (baseline) color. |
| 6 | https://m3.material.io/styles/color/dynamic/choosing-a-source | A dynamic source is either user-generated (the wallpaper) or content-based (an image). |
| 7 | https://m3.material.io/styles/color/dynamic/user-generated-source | Wallpaper-based color is Android only. Design with roles, not hex values. Figma Theme Builder steps. |
| 8 | https://m3.material.io/styles/color/dynamic/content-based-source | Color taken from in-app images. Use it in contained areas next to the source image. |
| 9 | https://m3.material.io/styles/color/static/baseline | The baseline static scheme for light and dark. Its token values sit in a collapsed widget (no values in the saved text). |
| 10 | https://m3.material.io/styles/color/static/custom-brand | A static scheme hand-built from brand colors with Theme Builder. |
| 11 | https://m3.material.io/styles/color/advanced/overview | Advanced work comes in three kinds: apply colors, define new colors, adjust existing colors. |
| 12 | https://m3.material.io/styles/color/advanced/apply-colors | Allow at most two color schemes per screen. Never replace semantic colors. Only "on-" pairs are guaranteed 4.5:1 / 3:1. |
| 13 | https://m3.material.io/styles/color/advanced/define-new-colors | A static color yields 4 roles (main, on, container, on-container). A custom role needs a palette, a reference tone for light and dark, its pairings and a contrast check. |
| 14 | https://m3.material.io/styles/color/advanced/adjust-existing-colors | Custom baseline scheme, custom dynamic scheme, color fidelity, harmonization. Do not harmonize brand colors. |
| 15 | https://m3.material.io/styles/color/resources | Material Theme Builder plus four tutorials. |
| 16 | https://m3.material.io/styles/elevation/overview | Elevation can be tone or shadow. Shadows only for protection or interaction. Hover raises an element one level. |
| 17 | https://m3.material.io/styles/elevation/applying-elevation | Six levels (0 to +5). Resting levels are 0 to +3. Tonal difference is the default way to show separation. Scrim is 32%. |
| 18 | https://m3.material.io/styles/elevation/tokens | Level to dp: 0/1/3/6/8/12, with the component at each level. Surface tint is deprecated. |
| 19 | https://m3.material.io/styles/icons/overview | Material Symbols is a variable font with 3 styles and 4 axes (weight, fill, grade, optical size). |
| 20 | https://m3.material.io/styles/icons/designing-icons | 24dp grid, 20dp live area, 2dp padding, keylines, 2dp corners, 2dp / weight-400 stroke. |
| 21 | https://m3.material.io/styles/icons/applying-icons | Axis ranges. Grade −25 for a light icon on a dark background. Optical sizes 20–48dp. 48dp target. Icon at the same size as its text, baseline shifted down about 11.5%. |
| 22 | https://m3.material.io/styles/motion/overview/how-it-works | Physics springs with two schemes (expressive, standard). Tokens come in spatial and effects, each with fast, default and slow speeds. |
| 23 | https://m3.material.io/styles/motion/overview/specs | Table converting springs to web cubic-beziers with durations. Spring composites combine stiffness and damping. |
| 24 | https://m3.material.io/styles/motion/easing-and-duration/tokens-specs | Legacy easing curves and 16 duration tokens (50–1000ms). Still used for transitions, but no longer maintained. |
| 25 | https://m3.material.io/styles/motion/transitions/transition-patterns | Six patterns: container transform, forward/back, lateral, top level, enter/exit, skeleton loaders. |
| 26 | https://m3.material.io/styles/motion/transitions/applying-transitions | Respect reduced motion. Fade out fully before fading in. Keep transitions simple, with no bouncy springs. Use platform defaults for forward/back. |
| 27 | https://m3.material.io/styles/shape/overview-principles | 35-shape library, shape morph, "embrace tension", use abstract shapes sparingly. Added 20/32/48dp radii. Full is now a real token. |
| 28 | https://m3.material.io/styles/shape/corner-radius-scale | 10-step radius scale from 0 to 48dp plus Full. Inner corners. Optical roundness: outer radius − padding = inner radius. |
| 29 | https://m3.material.io/styles/shape/shape-morph | Morphing comes from the shape library API (Compose only). It uses the expressive motion scheme by default. |
| 30 | https://m3.material.io/styles/spacing/overview | 8dp base (space100). Padding, gaps and margins. Prefer padding and gaps over margins. |
| 31 | https://m3.material.io/styles/spacing/applying-spacing | Components map to system tokens. Keep spacing unchanged when text scales to 200%. New tokens follow the multiplier pattern. |
| 32 | https://m3.material.io/styles/spacing/tokens | 19 tokens from space0 to space900 (0–72dp). |
| 33 | https://m3.material.io/styles/typography/overview | 30 styles (15 baseline + 15 emphasized). Language-height support added Aug 2026. |
| 34 | https://m3.material.io/styles/typography/fonts | Roboto, Roboto Flex, Serif and Mono, and Noto Sans as the fallback for 150+ scripts. Fallback order. |
| 35 | https://m3.material.io/styles/typography/type-scale-tokens | Major Second scale (1.125) on a 14 base. Emphasized styles. Brand and plain typefaces. Language heights: Chinese = medium, about 7% taller. Unit conversions. |
| 36 | https://m3.material.io/styles/typography/applying-type | Five roles. Line height 1.2× for large text and about 1.5× for body. Contrast 3:1 large / 4.5:1 small. Text defaults to on-surface. Tabular numbers. Links are underlined. |
| 37 | https://m3.material.io/styles/typography/editorial-treatments | Type can dominate the screen for showcase moments. Use variable axes. Use negative grade in dark mode. Match optical size to type size. |

---

## b. Concrete specs

### Color

**Roles** (https://m3.material.io/styles/color/roles)

- 26 standard roles in 6 groups (primary, secondary, tertiary, error, surface, outline). The diagram shows 45 roles once add-ons are counted.
- Accessible pairs give at least 3:1 contrast. "On" roles are text and icons on their paired fill. "Container" roles are fills and "should not be used for text or icons". "Variant" roles are lower-emphasis versions.
- Surface: `surface` is the default background. `on surface` is text and icons on any surface or container. `on surface variant` is lower-emphasis text and icons.
- Five surface containers: `surface container lowest`, `low`, `surface container` (the default), `high`, `highest`. Default mapping: low for elevated buttons and cards; container for top and bottom bars; high for the FAB and basic dialogs; highest for input labels and switches that are off. Mappings stay the same across breakpoints.
- `surface dim` and `surface bright` keep their relative brightness in both themes. Default `surface` is the dimmest surface in dark theme.
- Inverse roles (`inverse surface`, `inverse on surface`, `inverse primary`) are used for snackbars.
- `outline` marks important boundaries (text field borders) and needs 3:1 against the surface. `outline variant` is for decorative dividers, and only where other elements already give 4.5:1. Do not use `outline` for dividers or cards. Do not use `outline variant` to mark target boundaries unless the target's content meets 4.5:1.
- Error roles are static: they do not change with dynamic color, but they do change between light and dark themes.
- Fixed and fixed-dim roles keep the same tone in light and dark. Avoid them where contrast is needed.

**How tones become a scheme** (https://m3.material.io/styles/color/system/how-the-system-works)

- Tonal palettes contain tones 0, 10, 20 … 100, plus 95, 98 and 99. Tone 0 is pure black and tone 100 is pure white. Chroma tops out at about 120. The example on the page maps tone 40 to `primary` and tone 100 to `on primary` (light theme).
- Surface roles come from the neutral palette. Dark roles are assigned automatically from the same set of roles.
- Examples of tone separation: tones 50 and 98 give 3:1; tones 30 and 98 give 7:1.
- Three contrast levels: **Standard** (default, mixes high and low contrast to cut cognitive load); **Medium** (at least 3:1, "for those who need more contrast, but may experience visual discomfort with higher contrasts from effects like halation"); **High** (7:1, applied to content, not to containers). Each level applies in both light and dark themes.

**Dark scheme tone assignments [token source]** (MCU `MaterialDynamicColors`, standard contrast)

| Role | Dark tone | Grey hex at chroma 0 [computed] |
|---|---|---|
| surface, surface dim | N6 | #131313 |
| surface container lowest | N4 | #0E0E0E |
| surface container low | N10 | #1B1B1B |
| surface container | N12 | #1F1F1F |
| surface container high | N17 | #2A2A2A |
| surface container highest | N22 | #353535 |
| surface bright | N24 | #393939 |
| on surface | N90 | #E2E2E2 |
| on surface variant | NV80 | #C6C6C6 |
| outline | NV60 | #919191 |
| outline variant | NV30 | #474747 |
| inverse surface / inverse on surface | N90 / N20 | #E2E2E2 / #303030 |
| primary / on primary / primary container / on primary container | P80 / P20 / P30 / P90 | (hue-dependent) |
| scrim, shadow | N0 | #000000 |

Two notes on this table:

- The real M3 neutral palette is slightly tinted, so its surfaces are not pure grey. The neutral chroma was raised from 4 to 6, and dark surfaces were "slightly darkened" in Feb 2023 (https://m3.material.io/styles/color/system/overview).
- The default dark surface is tone 6, **not** tone 0. The older M2 dark-theme guidance used #121212 and gave its reasons against #000000 (see section c).

**Contrast requirements**

- Text: 4.5:1 for small text and 3:1 for large text (https://m3.material.io/styles/typography/applying-type; https://m3.material.io/styles/color/advanced/apply-colors).
- Only "on-" pairs are guaranteed. Always apply roles, never raw palette values (https://m3.material.io/styles/color/advanced/apply-colors).
- Custom roles need a palette, a reference tone for light and dark, declared pairings, and a contrast check (https://m3.material.io/styles/color/advanced/define-new-colors).

**Scheme choice**

- "Use static (baseline) color if … Your product is built for iOS" (https://m3.material.io/styles/color/choosing-a-scheme).
- At most two color schemes from different source types on one screen. Do not replace semantic colors such as red for errors (https://m3.material.io/styles/color/advanced/apply-colors).

### Elevation

- Six levels, 0 to +5, at **0, 1, 3, 6, 8 and 12dp**. Resting elements use 0 to +3. Levels +4 and +5 are for interaction states such as hover and drag (https://m3.material.io/styles/elevation/applying-elevation, https://m3.material.io/styles/elevation/tokens).
- Components by level (https://m3.material.io/styles/elevation/tokens):
  - Level 3 (6dp): date and time pickers, modal dialogs, FAB, extended FAB, search.
  - Level 2 (3dp): scrolled app bar, menu, navigation bar, rich tooltip, toolbar.
  - Level 1 (1dp): banner, modal bottom sheet, elevated button, elevated card, elevated chips, modal drawer, modal side sheet.
  - Level 0: buttons (filled, tonal, outlined), button groups, filled and outlined cards, chips, lists, rail, segmented button, slider, split button, tabs, icon buttons.
- Tokens carry no shadow or color. Each platform decides how a level looks. Surface tint is deprecated; use the level tokens (https://m3.material.io/styles/elevation/overview, …/tokens).
- **Tonal versus shadow:**
  - "By default, Material 3's surfaces use tonal difference to indicate separation." Shadows are used only to protect elements on busy backgrounds or to encourage interaction. Overlapping areas must use different color roles (https://m3.material.io/styles/elevation/applying-elevation).
  - Shadows were dropped from the default levels in the change from M2 to M3 (https://m3.material.io/styles/elevation/overview).
  - In dark themes, the separation comes from the surface-container tone steps (N4 → N22), not from shadow.
- Hover or focus raises an element one level, for example FAB 3 → 4 (https://m3.material.io/styles/elevation/overview).
- Scrims use the `scrim` role at **32%** opacity (https://m3.material.io/styles/elevation/applying-elevation).

### Typography

**Structure** (https://m3.material.io/styles/typography/type-scale-tokens, …/applying-type)

- Five roles (display, headline, title, body, label), each in three sizes, giving 15 baseline styles. The expressive update added 15 emphasized styles with "a higher weight and other minor adjustments".
- The scale is Major Second (1.125) on a 14 base.
- Brand typeface for display and headline; plain typeface for body and label. Roboto is the default for both.
- Tokens: `md.sys.typescale.display-large` and `md.sys.typescale.emphasized.display-large`.
- Emphasized styles are for selection, actions, headlines, badges, primary buttons, extended FAB, and selected list or menu items. Components do not use them by default.

**Baseline scale [token source]** (Compose `TypographyTokens` / `TypeScaleTokens`; size / line height in sp, tracking in sp)

| Style | Size / LH | Weight | Tracking |
|---|---|---|---|
| Display L | 57 / 64 | 400 | −0.25 |
| Display M | 45 / 52 | 400 | 0 |
| Display S | 36 / 44 | 400 | 0 |
| Headline L | 32 / 40 | 400 | 0 |
| Headline M | 28 / 36 | 400 | 0 |
| Headline S | 24 / 32 | 400 | 0 |
| Title L | 22 / 28 | 400 | 0 |
| Title M | 16 / 24 | 500 | 0.15 |
| Title S | 14 / 20 | 500 | 0.1 |
| Body L | 16 / 24 | 400 | 0.5 |
| Body M | 14 / 20 | 400 | 0.25 |
| Body S | 12 / 16 | 400 | 0.4 |
| Label L | 14 / 20 | 500 | 0.1 |
| Label M | 12 / 16 | 500 | 0.5 |
| Label S | 11 / 16 | 500 | 0.5 |

- Emphasized styles keep the same size and line height and use a heavier weight. Display, headline, title-large and body emphasized go to 500. Title M/S and label emphasized go to 700 [token source; verify].
- The tracking-to-em formula: tracking px ÷ font size, for example 0.2 / 16 = 0.0125em (https://m3.material.io/styles/typography/type-scale-tokens).

**Readability** (https://m3.material.io/styles/typography/applying-type)

- Line height of about 1.2× for title, headline and display; about 1.5× for body and label.
- Use tabular numbers for values that change, such as clocks.
- Default text color is `on surface`, with `on surface variant` as "a strong alternative".
- Links are underlined and use `primary`, or `tertiary` for less prominent links.
- On iOS and the web, set type with line-height bounding boxes and padding. On Android, measure to the baseline.

**Large display text** (https://m3.material.io/styles/typography/applying-type, …/editorial-treatments)

- Display styles are for "short, important text or numerals".
- Editorial treatments let "type … freely dominate the screen". Their uses are celebrating content, the voice of the user, and bespoke functionality.
- Guard rails: make tokens for each editorial treatment, keep similar moments consistent, do not mix clashing styles, do not use editorial treatments on labels or plain information, and do not mimic personalization theming.
- Very light weights belong only at large sizes. Heavy weights at small sizes hurt reading.
- "When switching between dark and light mode, the same text may appear heavier … Consider using a negative grade to counteract this." Grade changes weight without reflowing the text.
- Match optical size to type size.

**Non-Latin scripts** (https://m3.material.io/styles/typography/type-scale-tokens, …/fonts, …/overview)

- Line height adapts by language-height category. Small (base) covers Latin, Cyrillic, Greek and Hebrew. **Medium (~7% taller) includes Chinese** and is the recommended default. Large (~30% taller) covers Burmese and Telugu. Extra large (~100% taller) covers Nastaliq.
- Components with fixed heights are built for the small category and may not adapt. Ignoring language height leads to overlapping text and broken UI.
- Fallback order: Roboto Flex → Roboto → Noto Sans (150+ scripts). The example shown is Noto Sans Japanese.
- Customizing: change line height and tracking, but avoid changing size. Heavier fonts may need wider tracking, and fonts with tall ascenders and descenders need different line heights.

**Units:** Android uses sp. Web rem = sp/16 (10sp = 0.625rem, 24sp = 1.5rem, 60sp = 3.75rem) (https://m3.material.io/styles/typography/type-scale-tokens).

### Shape

- **Corner scale** (https://m3.material.io/styles/shape/corner-radius-scale): None 0, Extra small 4, Small 8, Medium 12, Large 16, Large increased 20, Extra large 28, Extra large increased 32, Extra extra large 48dp, and Full.
  - There are top, start and end variants, for example "Extra large top rounding".
  - The 20, 32 and 48dp steps were added in May 2025. Full used to be 50% of the component's size and is now its own token (https://m3.material.io/styles/shape/overview-principles).
- Buttons map to Full by default. Asymmetric "inner corners" are used for grouped items such as menus and split buttons.
- **Optical roundness:** outer radius − padding = inner radius, for example 48 − 14 = 34dp. Do not give nested shapes the same radius.
- Do not apply large or Full corners to information-dense components such as cards.
- **Shape library** (https://m3.material.io/styles/shape/overview-principles):
  - 35 shapes. Use them "sparingly", for "mostly visual elements", and not on text-heavy containers.
  - Shapes are "versatile, not semantic". "Be bold and dare to embrace tension" by mixing square and round.
  - Morphing communicates state, progress or the environment.
- **Shape morph** (https://m3.material.io/styles/shape/shape-morph): available through the Compose Shapes API only; "Web is not currently available". It uses the expressive motion scheme by default. The button group and the loading indicator use it.

### Motion

**Physics system** (https://m3.material.io/styles/motion/overview/how-it-works)

- Introduced in May 2025 and replaces easing and duration.
- Two schemes:
  - **Expressive** is "opinionated … should be used for most situations, particularly hero moments". It overshoots.
  - **Standard** is "more functional with minimal bounce … for utilitarian products".
- A spring is defined by stiffness, damping and initial velocity.
- Token form: `md.sys.motion.spring.{fast|default|slow}.{spatial|effects}`. The scheme is chosen at product level, not inside the token.
- **Spatial** tokens animate position, rotation, size and corner radius, and they overshoot. **Effects** tokens animate color and opacity and must not overshoot.
- Speeds:
  - Default: animations covering part of the screen (sheet, expanded rail).
  - Fast: small components (switches, buttons).
  - Slow: full-screen animations.
- Exact values differ by device class (watch, phone, tablet).
- "All component motion is driven by two tokens: expressive fast spatial and expressive fast effects."

**Spring values [token source]** (Compose `MotionScheme`; damping ratio ζ, stiffness k, mass 1)

| Token | Expressive k / ζ | Standard k / ζ |
|---|---|---|
| fast.spatial | 800 / 0.6 | 1400 / 0.9 |
| default.spatial | 380 / 0.8 | 700 / 0.9 |
| slow.spatial | 200 / 0.8 | 300 / 0.9 |
| fast.effects | 3800 / 1.0 | 3800 / 1.0 |
| default.effects | 1600 / 1.0 | 1600 / 1.0 |
| slow.effects | 800 / 1.0 | 800 / 1.0 |

Converted to UIKit `UISpringTimingParameters(mass: 1, stiffness: k, damping: c)` with c = 2ζ√k [computed]:

| Token | c |
|---|---|
| expressive fast spatial | 33.9 |
| expressive default spatial | 31.2 |
| expressive slow spatial | 22.6 |
| fast effects | 123.3 |
| default effects | 80.0 |
| slow effects | 56.6 |

SwiftUI `response` = 2π/√k: 0.222s, 0.322s, 0.444s, 0.102s, 0.157s and 0.222s, in the same order.

**Spring-to-curve conversion (quoted)** (https://m3.material.io/styles/motion/overview/specs)

| Spring | cubic-bezier | Duration |
|---|---|---|
| Expressive fast spatial | 0.42, 1.67, 0.21, 0.90 | 350ms |
| Expressive default spatial | 0.38, 1.21, 0.22, 1.00 | 500ms |
| Expressive slow spatial | 0.39, 1.29, 0.35, 0.98 | 650ms |
| Expressive fast / default / slow effects | 0.31,0.94,0.34,1 / 0.34,0.80,0.34,1 / 0.34,0.88,0.34,1 | 150 / 200 / 300ms |
| Standard fast / default / slow spatial | 0.27, 1.06, 0.18, 1.00 | 350 / 500 / 750ms |
| Standard effects | same as expressive effects | 150 / 200 / 300ms |

**Legacy easing and duration** (https://m3.material.io/styles/motion/easing-and-duration/tokens-specs). "No longer maintained" but still used for transitions.

| Easing | Curve |
|---|---|
| Emphasized | path `M 0,0 C 0.05,0 0.133333,0.06 0.166666,0.4 C 0.208333,0.82 0.25,1 1,1`. CSS and iOS fall back to Standard. |
| Emphasized decelerate | (0.05, 0.7, 0.1, 1.0) |
| Emphasized accelerate | (0.3, 0.0, 0.8, 0.15) |
| Standard | (0.2, 0.0, 0, 1.0) |
| Standard decelerate | (0, 0, 0, 1) |
| Standard accelerate | (0.3, 0, 1, 1) |

| Duration group | Tokens | Example on the page |
|---|---|---|
| Short | 50 / 100 / 150 / 200ms | Selection controls: 200ms, standard easing |
| Medium | 250 / 300 / 350 / 400ms | FAB to sheet: 400ms, emphasized |
| Long | 450 / 500 / 550 / 600ms | Card to full screen: 500ms, emphasized |
| Extra long | 700 / 800 / 900 / 1000ms | Ambient carousel: 1000ms |

**Transitions** (https://m3.material.io/styles/motion/transitions/applying-transitions, …/transition-patterns)

- With reduced motion on: use subtle fades, and disable parallax and shape morph.
- Stable layouts: use skeleton loaders with a subtle pulse that runs from top-left to bottom-right, and fade content in quickly once loaded.
- No jump cuts by default. A jump cut is fine where pure efficiency matters, such as opening a menu.
- Move along one unified direction.
- Fade old content out fully before fading new content in. Never slowly fade a sheet over content.
- "Common transitions should not use overt style effects like bouncy springs."
- Container transform is for hero moments in shallow hierarchies only.
- Forward and back: use the platform default (iOS uses parallax).
- Lateral is for peers such as tabs, with no fade.
- Top level: a quick fade out, then fade in.
- Enter and exit: on iOS, components scale uniformly to enter and fade to exit, and sheets slide without changing shape. Things enter from the edge they belong to (sheets and keyboard from the bottom).

### Icons

- **Sizes** (https://m3.material.io/styles/icons/designing-icons):
  - Standard 24×24dp with a 20×20dp live area and 2dp padding.
  - Optical sizes 20, 24, 40 and 48dp. 20 is for dense layouts. 40–48 suit display or headline type and highlighted primary actions.
  - Keylines: square 18dp, circle 20dp, vertical rectangle 20×16, horizontal rectangle 16×20.
  - 2dp exterior corners and square interior corners. Stroke 2dp (weight 400). Complex icons may use 1.5dp.
- **Axes** (https://m3.material.io/styles/icons/applying-icons):
  - Weight runs from 100 to 700. Use at least 200 at 24dp, and use one weight throughout the app.
  - Fill runs from 0 to 1 and can show a state change (unfilled to filled).
  - Grade: 0 for a dark icon on a light background; **−25 for a light icon on a dark background**; positive grade for an active state.
  - Optical size runs from 20 to 48dp.
- **Pairing with text:**
  - Use the same size and optical weight as the text, and shift the icon's baseline down by about 11.5% of the text size.
  - Target size is 48dp for a 24dp icon, or 40dp for a 20dp icon on desktop.
  - Below 20dp, complex icons and key-action icons need a text label.
  - Navigation items must have labels.
- **Styles:** outlined, rounded and sharp. Rounded "pairs well with … circular elements". Material Icons are legacy; Material Symbols is the default.

### Spacing (also under /styles)

- Base unit space100 = 8dp. Tokens in dp (https://m3.material.io/styles/spacing/tokens):

  | Token | dp |
  |---|---|
  | space0 | 0 |
  | space25 | 2 |
  | space50 | 4 |
  | space75 | 6 |
  | space100 | 8 |
  | space125 | 10 |
  | space150 | 12 |
  | space175 | 14 |
  | space200 | 16 |
  | space250 | 20 |
  | space300 | 24 |
  | space400 | 32 |
  | space450 | 36 |
  | space500 | 40 |
  | space600 | 48 |
  | space700 | 56 |
  | space800 | 64 |
  | space900 | 72 |

- Name new tokens by the multiplier, for example space225 = 18dp.
- Example: the search bar has 24dp margins (12dp when focused), 8dp vertical padding and 8dp gaps.
- Keep spacing unchanged when text scales to 200% (https://m3.material.io/styles/spacing/applying-spacing).
- Set padding and gaps on the parent; avoid margins on children (https://m3.material.io/styles/spacing/overview).

### Related values outside this unit (cited for section c)

- State layers: hover +8%, focus +10%, press +10%, drag +16% (https://m3.material.io/foundations/interaction/states/state-layers). Disabled states do not need to meet contrast requirements (https://m3.material.io/foundations/interaction/states/applying-states).
- On pure black, from https://m3.material.io/blog/android-dark-theme-tutorial: "the default background for apps in dark theme is not black, but instead a dark grey: #121212 … a trade-off between usability vs power savings." Pure black suits "simple" surfaces of "text and simple icons", where "we can adjust the text and icon colors to suit". Against black, "complex colorful … bright imagery" creates high contrast and eye strain. https://m3.material.io/blog/google-fonts-dark-theme says the same: dark grey "can express a wider range of colors, elevations and depths in comparison to pure black".

---

## c. Rules for Ting (proposal)

Ting is true black (#000000) with white as its only complementary colour. Ting is an iOS app, so M3's own advice applies: use a static scheme on iOS (https://m3.material.io/styles/color/choosing-a-scheme), with no dynamic color or wallpaper source. All greys below have chroma 0. That makes them pure neutral, unlike M3's slightly tinted neutral palette.

### Where true black departs from M3, and how M3 says to handle it

1. **Surface tone.** M3's dark `surface` is N6, and its lowest step is N4. M2 used #121212. Ting puts `surface` at T0.
   - M3's reason for grey is that pure black makes **bright, colourful content** too contrasty, and it cannot be re-tinted.
   - M3's stated handling for black is to keep the surface to "text and simple icons" and to "adjust the text and icon colors to suit" (blog above).
   - Ting's screens are text and icons, with no imagery, which is the case M3 says black fits. Rule: no photographs, illustrations or large saturated fills on black.
2. **Separation.** M3 separates surfaces by tone, not shadow, and shadows cannot show on #000000. So every surface that sits above the page steps up in tone. Overlapping areas use different roles, as M3 requires.
3. **Text level.** M3 sets `on surface` to N90 (#E2E2E2, 16.2:1 on its own surface), not pure white. Its medium-contrast level exists for people who get "visual discomfort … from effects like halation". The owner asked for white, so Ting uses #FFFFFF (21:1) for the major text and takes the halation counter-measures M3 gives:
   - Set large type at a lighter weight. M3 says light weights belong only at large sizes.
   - Use a negative grade where the font has one, for example −25 on Material Symbols.
   - Use one weight step lighter than the light-theme equivalent. M3 says "the same text may appear heavier" in dark mode.
4. **Elevation levels.** Without shadows, levels 1–3 must be expressed only by the container tone steps below.

### Colour tokens

Contrast values are [computed] against #000000. A complete matrix follows the table.

| Ting token | Hex | M3 role it replaces | Use |
|---|---|---|---|
| `surface` | #000000 | surface (N6), surface dim, surface container lowest | Page background |
| `surface-1` | #131313 (T6) | surface container low | Bottom sheet, full-screen modal panel |
| `surface-2` | #1B1B1B (T10) | surface container | Pill controls at rest, word card |
| `surface-3` | #2A2A2A (T17) | surface container high | Menu or popover over a sheet; selected pill |
| `surface-4` | #353535 (T22) | surface container highest | Switch track off, slider track |
| `on-surface` | #FFFFFF | on surface (N90) | Live Chinese line, primary labels (21:1) |
| `on-surface-2` | #C6C6C6 (T80) | on surface variant (NV80) | English translation under the transcript, settled lines (12.3:1) |
| `on-surface-3` | #ABABAB (T70) | n/a | Pinyin, speaker names, timestamps (9.1:1; 5.3:1 on surface-4) |
| `hint` | #777777 (T50) | n/a | The one placeholder or suggestion line, on `surface` only (4.69:1; fails 4.5:1 on surface-2 and above) |
| `outline` | #919191 (T60) | outline (NV60) | Focus ring, the hairline under a text input (6.7:1 on black; 3.9:1 on surface-4, which meets the 3:1 boundary rule) |
| `outline-variant` | #474747 (T30) | outline variant (NV30) | Dividers, if any survive minimal-ui (2.3:1, decorative only) |
| `inverse-surface` / `inverse-on-surface` | #FFFFFF / #000000 | inverse roles | The single primary action (white pill, black glyph); snackbars |
| `scrim` | #000000 at 32% | scrim | Under modals. It does nothing over pure black, so use a surface step instead (see Tensions) |
| `error` | one static red, to be defined | error (static) | Errors only. M3 keeps error static and semantic. |
| `accent` | one hue, open (see section e) | primary | At most one. Only where it helps the owner find something. |

Contrast of each text and outline token on each surface [computed]:

| On → | #000 | #131313 | #1B1B1B | #2A2A2A | #353535 |
|---|---|---|---|---|---|
| #FFFFFF | 21.0 | 18.6 | 17.2 | 14.4 | 12.3 |
| #C6C6C6 | 12.3 | 10.9 | 10.1 | 8.4 | 7.2 |
| #ABABAB | 9.1 | 8.1 | 7.5 | 6.3 | 5.3 |
| #919191 | 6.7 | 5.9 | 5.5 | 4.6 | 3.9 |
| #777777 | 4.7 | 4.2 | 3.9 | 3.2 | 2.7 |
| #616161 (38% white) | 3.4 | 3.0 | 2.8 | 2.3 | 2.0 |

Every text token through #ABABAB passes **high contrast (7:1)** on `surface` and `surface-1`, so Ting meets M3's top contrast level by default.

Ratios between neighbouring steps [computed]: 1.13, 1.08, 1.20 and 1.17. M3's default dark steps are 1.04, 1.08, 1.04, 1.15 and 1.17, so Ting's steps are at least as distinct as M3's.

### State layers

These are white overlays on the element's own fill, using M3's state-layer opacities.

| State | Opacity |
|---|---|
| Pressed | 10% |
| Focus | 10% |
| Drag | 16% |
| Hover | 8% (iPad pointer only) |

- Disabled content is white at 38% (#616161). M3 exempts disabled states from contrast rules.
- The selected item gets more ink or weight (on-surface-2 → on-surface, plus the emphasized style), not a filled box. M3 recommends emphasized type for selection. minimal-ui says to mark the active item with ink or weight.

### Type scale

Ting uses pt on iOS. The Chinese line height follows M3's **medium** language-height category: 1.2 × 1.07 ≈ 1.28 for large text, 1.5 × 1.07 ≈ 1.6 for small text, rounded to a 4pt grid.

| Ting style | Script | Size / LH (pt) | Weight | Tracking | M3 basis |
|---|---|---|---|---|---|
| `zh-live` | Han | 40 / 52 | 400 | 0 | Editorial treatment between Display S and M. The live line dominates the screen. |
| `zh-settled` | Han | 28 / 36 | 400 | 0 | Headline M with medium language height |
| `zh-focus` (single word in practice) | Han | 57 / 72 | 400 | 0 | Display L for one short item |
| `pinyin-live` (ruby above `zh-live`) | Latin + tone marks | 16 / 20 | 400 | 0.15 | About 0.4× the Han size. Title M size at regular weight. |
| `pinyin-settled` | Latin | 12 / 16 | 400 | 0.4 | Body S |
| `en-live` (translation under the line) | Latin | 22 / 28 | 400 | 0 | Title L |
| `en-gloss` (meaning in the word card) | Latin | 16 / 24 | 400 | 0.5 | Body L |
| `label` (pill labels, speaker name) | Latin | 14 / 20 | 500 | 0.1 | Label L. Emphasized at 700 when selected. |
| `meta` (time, counts) | Latin | 12 / 16 | 500 | 0.5 | Label M, tabular numbers |

Implementation notes:

- **Fonts.** Han text uses the iOS system PingFang SC. Latin text uses SF Pro (the system font). M3's Roboto → Noto fallback does not apply on iOS. Pinyin needs a font with the tone-mark diacritics (ā á ǎ à, ü); SF Pro has them.
- **Line height.** With ruby pinyin, the line box is the Han line height plus the pinyin line height (52 + 20 = 72pt per live line). Set it with a bounding box and padding, the iOS method in M3's typesetting guidance.
- **Weight.** Weights are at or below M3's because white on black reads heavier (see departure 3).
- **Dynamic Type.** Keep spacing unchanged at 200% text size, as M3 says. `zh-live` should scale with Dynamic Type.

### Shape

| Use | Token | Radius |
|---|---|---|
| Bottom control pills and the primary action | Full | Height ÷ 2 |
| Sheets (top corners) | Extra large top | 28 |
| Popover, menu, word card | Large increased | 20 |
| Element nested in a 20pt container with 8pt padding | Optical roundness | 20 − 8 = 12 (Medium) |
| Text input | None, with a hairline | 0 |

No abstract library shapes on text (M3: "Avoid applying unconventional shapes to text-heavy containers"). Shape morph is optional, only on the listening control, and turned off when reduced motion is on.

### Spacing

- Use M3 tokens in pt: 4, 8, 12, 16, 24, 32 and 48.
- Screen side margin is 24pt, the M3 search margin; 16pt is acceptable on compact widths.
- Pill height is at least 48 (M3 target size).
- Use gaps rather than margins between lines.

### Motion tokens

Ting is latency-first. The live transcript must never wait on an animation.

| Ting token | Spring (k / ζ) | Use |
|---|---|---|
| `motion.text-in` | effects fast, 3800 / 1.0 (about 150ms) | New Chinese characters and translation words fade in. Opacity only, no movement, no overshoot. |
| `motion.state` | effects default, 1600 / 1.0 (about 200ms) | Word-state colour or ink change; a line settling from live to settled. |
| `motion.press` | expressive fast spatial, 800 / 0.6 | Pill press and release, listening-button morph. A small component, so overshoot is allowed. |
| `motion.sheet` | standard default spatial, 700 / 0.9 | Word card and sheet entering from the bottom. M3 says transitions should not be bouncy. |
| `motion.screen` | iOS platform default push | Forward and back. M3 says to use platform defaults. |
| `motion.top-level` | fade out, then fade in, effects fast | Switching between Translate and Learn |
| `motion.scroll` | none | Auto-scroll of the transcript follows the text directly, with no easing delay. |

With Reduce Motion on, every spatial token becomes `motion.state` (a fade), and morphing is disabled (M3 transitions accessibility).

### Icons

- Use one icon family at one weight. M3 rules: at least 200 weight at 24, 400 recommended, rounded style to match the pills, grade −25 on black, 24pt in a 48pt target, and the same size as adjacent label text.
- On iOS the native set is SF Symbols. Choosing between SF Symbols and Material Symbols is open (see section e).

---

## d. Tensions with minimal-ui (noted, not resolved)

1. **Many surface roles versus few surfaces.** M3 builds hierarchy from five surface containers, and puts nav bars, cards, dialogs and FABs each on their own container role. minimal-ui allows "the page, the one primary button, and a menu or drawer while it is open", with no box per item and no box in a box. Ting will use far fewer of the steps than M3 defines.
2. **Accent roles versus colour only for finding.** M3 spreads primary, secondary and tertiary across FABs, chips, badges, selected nav and input fields. minimal-ui keeps the screen neutral and allows colour only with a "what does this help find?" answer. The owner asked for transcript colour-coding by word state (New, Heard, Practising, Known). Four hues would hit minimal-ui's "too many coloured things" finding. Using ink, weight and underline style for most states, and the one accent for New, is one option, not a decision.
3. **Links: M3 colour versus neutral ink.** M3 says links are underlined **and** coloured primary or tertiary. The owner's reference look uses white text with dotted underlines on tappable words. minimal-ui forbids colour without a job.
4. **Expressive shape and motion versus removal.** M3 Expressive encourages "embrace tension", 35 abstract shapes, morphing "for moments of delight", and the expressive (overshooting) scheme "for most situations". minimal-ui and the common brief remove decoration. M3's own transition rules ("no bouncy springs", "simple style") partly agree with minimal-ui.
5. **Icon labels.** M3: "navigation items must have labels". Below 20dp, complex and key-action icons need text labels. minimal-ui: "a familiar icon beats a word", and only misreadable icons get one word. They agree on accessible names, but disagree on whether visible nav labels are needed.
6. **Text input.** M3 uses `outline` for a text-field container border. minimal-ui says an input is "a line of text with one hairline under it, or nothing".
7. **Scrims and elevation.** M3 puts a 32% scrim under modals and lifts the FAB with a shadow. On #000000 a black scrim does nothing and shadows are invisible. minimal-ui wants a drawer "that replaces focus" rather than a stacked layer. How a sheet shows it is modal, without a scrim and without extra surfaces, is open.
8. **Skeleton loaders.** M3 asks for pulsing skeletons to keep layouts stable. Each skeleton block is a filled shape, which minimal-ui would count as a surface. Ting's transcript streams, so this may not come up.
9. **User-controlled contrast.** M3 offers standard, medium and high contrast as a user setting. Medium exists to reduce halation, and Ting is already at maximum contrast. Adding the setting adds a control that minimal-ui would hide one step away. Leaving it out is a capability gap under minimal-ui rule 2.
10. **Agreements, for balance.**
    - Editorial treatments ("type can freely dominate the screen") fit "one major thing" and "size shows what matters".
    - Emphasized type for selection fits "mark the active item with ink, weight".
    - M3's "use a small amount of elevation levels" and "less is more" on shadows fit rule 3.

---

## e. Open questions for the coordinator

- **Accent hue** for New words, if any. M3 would require a static custom role with a defined tone and a 3:1 check against #000000.
- **Error red hex.** M3's static error is P80-equivalent in dark theme. It needs a hex chosen against #000000.
- **Icon set.** SF Symbols (native iOS) or Material Symbols (M3, with variable grade and fill)? This needs a choice that works with NitroUI. That was not checked here.
- **Unverified values.** The spring values, type-scale numbers and dark tone assignments marked [token source] were not visible in the saved pages. Verify them against the live token tables or the Compose source before locking them.
