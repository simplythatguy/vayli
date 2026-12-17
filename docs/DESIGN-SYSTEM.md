# Ting design system

Ting is an iPhone app for one person who lives with Chinese-speaking roommates. It interprets the room into two AirPods and teaches Chinese from what it heard. **Ting follows the phone's appearance** (owner, 2026-12-07: "make it responsive to device theme so if device is light mode then background is white text is black, vice versa"). In dark appearance the page is true black with white ink; in light appearance it is white with black ink. Every other tone is re-derived for its page, not inverted. The app never forces either appearance. One accent marks the one word the owner should learn next: marigold on black, a deep amber of the same family on white. In this document **page** and **ink** mean the scheme's background and text colours; "black" or "white" appear only where a value belongs to one appearance. The light appearance, the material both appearances share, and the builders' change list are in `docs/design/light-appearance.md`.

The values in this document live in `src/theme/tokens.ts`. Code imports them from there and never writes a literal colour, size or duration. The mockups in `docs/design/mockups/` are generated from the same file by `build.mjs`, so they cannot drift from it. `docs/design/mockups/REVIEW.md` records the design directions, why each was chosen or rejected, and the minimal-ui check of every chosen screen.

Sources, shortened in citations:

- **MUI**: the owner's minimal-ui rules. They win over Material wherever the two disagree about how much is on screen or what colour is for.
- **GD**: `docs/design/digests/google-design-ui.md`.
- **F**: `m3-foundations.md`.
- **ST**: `m3-styles.md`.
- **BA, BB**: `m3-blog-a.md`, `m3-blog-b.md`.
- **CA, CB**: `m3-components-a.md`, `m3-components-b.md`.
- **X**: the M3 Expressive and motion pages in `reference/m3-retry/`.
- **SL**: ship-loop, "What the UI must and must not do".
- **NUI**: the NitroUI 0.4.0 docs and the installed package source.

---

## 1. Principles

### The first principle: show what is needed, when it is needed

Owner, 2026-12-07, after seeing the live transcript on the simulator: "this is so hard to look at, a design principle i want to instill is that we can have as many features as we want, but the app is smart enough to only show you what you need when you need it".

Every other rule in this document works under this one. In practice:

- **Every capability stays.** Reading aids, word marks, pitch lines, speaker names, the ear status, the review count, latency figures, the reply suggestion, the sound pair: none of them is removed.
- **Each one appears only at the moment it helps, and stays out of the way otherwise.** The default screen is the conversation and nothing else. Richer detail arrives at a moment that allows it (a pause in the conversation, the owner holding a word, a route change, a problem) and leaves when the moment passes.
- **The app decides; the owner does not configure it.** Ting knows the owner's vocabulary, whether anyone is speaking, the audio route and how the phone is held. It uses that to choose what to show. A setting that makes the owner choose how much to see is a weaker answer than showing the right thing at the right time. Settings remain only as overrides (which spelling to use, which ear is theirs).
- **Never while text is streaming.** Nothing appears inside or between lines that are still arriving. Reveals that change layout happen in a pause or because the owner touched something.
- **One touch away.** Whatever is not shown is one touch from where it is needed: hold a word for its sound and meaning, tap it for everything, the ⋯ menu for the route.

The table "What shows when" at the end of this section lists, for every element that used to be always on, what shows it and what hides it. The redesign that came from this principle, with the directions compared, is `docs/design/calm-transcript.md`.

### The other principles

1. **The transcript is the product.** The live screen is one major thing: the Chinese and English text. Everything else is smaller and quieter, or one step away. (MUI 1, 7; GD P3 "the content is the interface"; X tactic 7: one or two hero moments only.)
2. **Report the real state.** The listening control, the ear indicators and every connection state come from the native engine's actual state and actual input level, never from a button's toggle. (GD P1, the Three Mile Island lesson; GD L6.)
3. **Text never moves under the reader.** Words keep their place from the moment they appear. Partial text only changes colour when it becomes final. The running transcript carries no reading aid, so a word's box is its glyphs and never changes size. The only things that change layout are the owner's own touch (holding a word opens a band over its line) and changes made in a pause (a gloss line), never while someone is speaking. A closed chunk never changes or re-breaks. One line grows at a time, into empty space: a chunk opens with its translation (the lead), whole settled words resolving in their final place; what was said appears once, complete, under it when the chunk closes; only then does the next chunk open, and the whole column steps up once (`docs/MOTION.md`, "How text arrives"). Text moves only all together, never against its neighbours (`docs/design/calm-transcript.md` section 10). (GD L5; BB rule 8: state changes do not reflow text; owner decisions.)
4. **One accent, and it means "learn this one".** The screen is page and ink. The accent (marigold in dark, amber #9D5D03 in light) marks the turn's spotlight word (at most one per turn, the word the learning core judges most worth learning now) and its gloss, and the respelling of a held New or Heard word. As the owner learns, fewer words qualify and the screen gets plainer still. (MUI 5; BA rule 5: one desaturated accent on dark; ST tension 2; owner, 2026-12-07.)
5. **Every state has two cues, one of them not hue.** A greyscale screenshot still tells every word state, selection and control state apart. (F 2.3: "states have two visual indicators"; BB rule 7; CA: selection needs two cues.)
6. **Raised means a tone step from the page, never a shadow.** A sheet or menu is the app's material (section 4): a tint one tone off the page (lighter on black, a light grey on white) over a soft blur of what is behind. The content behind a sheet is covered with the page's own colour, which dims only the content and never shows a grey fog, on either page. (ST elevation: tonal separation by default; BA rule 4; SL: no milky scrims; owner, 2026-12-07, on the material.)
7. **One primary action per screen, and it is the only solid fill in `primary`** (white on black, black on white). Secondary controls are bare text, or icon buttons in the control material (section 4), with full-size hit areas; they never take a solid fill that competes with the primary. (GD P2, F1; CA contrast consequence; SL: only the primary wears button chrome.)
8. **No explanatory text and nothing above a title.** Labels, content, errors, blocked reasons and one privacy boundary are the only text. (MUI 4; SL.)
9. **Latency outranks motion, except where the owner chose otherwise.** Audio and touch are never delayed by an animation. Live text is the one exception the owner asked for ("maybe should there be a slight delay until it appears visually so it doesnt change the text midway"): a word shows only once it is settled, through a short even queue (at least 200 ms after it is known), and resolves out of a soft blur in place; with the voice flowing it keeps time with the voice (section 10, `docs/MOTION.md` "How text arrives"). (Owner: "every ms counts"; BA rule 10; GD M1.)
10. **Silence in the ears.** Ting never plays its own sounds into the AirPods during live translation. The ears carry translation only. (Coordinator decision; GD V1, SH1.)
11. **Platform-native where it is the same job.** The app uses the system type (SF Pro and PingFang SC), SF Symbols and the left-edge back swipe. Moving between screens is Ting's own in-place change, not the stack's slide (the owner rejected sliding and zooming; section 10). (BA rule 8; BB: respect each platform's motion.)

### What shows when

Each element that used to be always on, with the moment the owner needs it. The reasons are in `docs/design/calm-transcript.md`, section 6.

| Element | Shown when | Hidden when | One touch away |
|---|---|---|---|
| Reading aid (respelling, pitch lines) in the transcript | the owner holds a word (its own line only); for the spotlight word, in its gloss at the first pause; under every Chinese line while the quick view's Spelling is on | always otherwise; never inside streaming text | hold a word; tap it for the sheet; ⋯ › Spelling |
| Word colour | the turn's spotlight word only (at most one per roommate turn) | every other New and Heard word is plain ink | holding a word colours its respelling by state |
| Practising dots | a practising word's first appearance in a conversation | later appearances in the same conversation | the sheet |
| Speaker line (name; the 12-hour time only at a conversation's start or after 5 minutes of quiet) | a roommate's first turn in the conversation; every change of speaker once two or more roommates have spoken | "You" is never shown; with one roommate, names after the first; never per chunk | tap a name to rename; Settings › Speakers |
| Earlier chunks at full ink | while the owner scrolls; at a pause, the last roommate turn and what follows it | while someone speaks, every chunk before the one being said takes the "said" tone (one step down the ink ladder) | scroll; a tap or hold works on said text directly |
| Soft edge (blur and fade into the page) | where content runs past that edge of a scrolling area | when it does not (a short conversation, the top of a list) | n/a |
| Ear status row | for 4 s after the route changes; while the bud count is a guess (with its correction); while the split is impossible; in the demo | when the route is as expected. Its 32 pt band stays reserved, so nothing moves | ⋯ menu, first row |
| Quick view (Spelling, Marks, Said) | the top row of the ⋯ menu on Live and in a History conversation | the menu is closed | ⋯ |
| Acknowledgement ("yeah", 对对对 while someone else talks) | one quiet line between the speaker's chunks, placed when the chunk it fell in closes | its translation is not voiced once it is decided a reaction (a reaction in the speaker's own language shares that speaker's translation stream and may be heard); never opens a turn | tap it for the sheet |
| Learn count badge | Live is paused, or nobody has spoken for 2 minutes | from the first speech of a conversation | the book icon itself |
| Reply suggestion | after a question to the owner and 1.5 s of silence | when anyone speaks | n/a |
| Latency figure | Settings › Latency | always on Live | Settings |
| Text size | one size, in the hand and on the table (owner, 2026-12-07: "this larger version looked nicer than the smaller ones, cause now there less things on the screen") | n/a | the system Text Size setting scales it |
| Your ear (Settings) | once two AirPods have been in use with Ting, or while Audio is set by hand | while only one AirPod or none has ever been in use and Audio is Automatic | n/a |
| The microphone row (Audio) | while the AirPods are connected (`airpodsMicAvailable`, or AirPods on the route before the engine sends it) | without AirPods: the iPhone's microphone is the only one | n/a |
| "Call mode: hears you best, others less; one sound in both ears" (Audio) | while the AirPod microphone is chosen and connected | otherwise | n/a |

---

## 2. Decisions on the open tensions

| Tension | Decision | Reason |
|---|---|---|
| Navigation: tab bar or live screen with the rest one step away | Live is the root, with no tab bar. A book icon opens Learn; ⋯ opens a menu with Phrases, History and Settings. Other screens push on one stack. | A permanent bar would be a second thing on the one screen that must stay calm, and M3 forbids a nav bar beside a toolbar (CB). |
| Arrangement of the bottom controls | `[Learn 56] [listen control, fills] [⋯ 56]`, 20 from the edges, 12 above the home indicator. | The hero control sits in the thumb's centre, as in the owner's references. The two rare controls sit at the edges (MUI 7). |
| Tap targets for inline words | One box per character, as tall as the line (34 pt for a roommate's Chinese, 46 for the owner's Chinese lead), extended 5 above and below so a word is 44 tall. A tap resolves the character under the finger to its word. Holding a word and sliding along the line moves the peek word by word, with a selection haptic at each, so a mis-touch is corrected before anything opens. The word sheet's sentence retargets with one tap. | The calm transcript has ordinary line spacing, so a line is under 48 pt tall. Feedback under the finger (the peek) and the sheet's sentence recover precision without spacing the text out. |
| Transcript size and which line leads (owner, 2026-12-07: "make the words smaller"; then "this larger version looked nicer than the smaller ones, cause now there less things on the screen"; then "their phrases should turn out english for me and then chinese as secondary, my phrases should turn out chinese for them and english as secondary") | One size, in the hand and on the table. A roommate's chunk: English 28/35 semibold over the Chinese they said, 24/34 regular. The owner's chunk: Chinese 34/46 semibold over the English they said, 20/26 regular. The system Text Size setting scales it. | 24 is the smallest Chinese a beginner reads comfortably at 35–40 cm, so it sets the size of the line they learn from. The lead line is the one the listener needs. `docs/design/calm-transcript.md` sections 4, 10.16, 10.17. |
| How a sheet reads as modal | The sheet is the `sheet` material (section 4) with 28 pt top corners and a drag handle. The page behind is covered with the page colour at 60% (`scrim`): white text drops to #666666 on black, black text to #999999 on white. | The tone change marks the surface. A page-coloured cover dims the content without adding grey; a black cover on a white page is fog (`docs/design/light-appearance.md` 2.2). |
| Icon set | SF Symbols, loaded through `ImageFactory.loadFromSymbol(name)` (present in the installed renderer). Android uses bundled SVGs of the same names. | Native weight and optical match with SF Pro, nothing to bundle, and the Image API supports it. |
| Reading aid (owner, 2026-12-06: "not the ones that are zhi xi … would be smth like shee shé") | Default **Sound it out**: an English-style respelling from the learning core, plain letters only (谢谢 → "sheeyeh-sheeyeh", 你好 → "nee-how"). Settings › Reading aid: Sound it out / Pinyin / Both. It chooses the spelling, not how much shows: the app decides when an aid appears (section 1). Syllables in one word are joined with "-". Superseded: the "None" option (nothing appears unasked any more, so there is nothing to turn off). | Pinyin letters (x, q, zh, c) mislead an English reader. A respelling can be sounded out at a glance. Pinyin stays one tap away. |
| How tone shows in a respelling | A drawn pitch line over each respelled syllable (section 6), never a letter mark. Neutral tone has none. Superseded: tone marks on the respelling (owner, 2026-12-07: "i dont really know accents other than the accent french e like clarte"). | The owner cannot read accent marks. The line costs 7 pt of band height and no width, and it is the same sign the speaking card uses. |
| Reading aid wider than its word | Superseded (owner, 2026-12-07: "this is so hard to look at"). The running transcript never shows an aid over a word, so no aid can widen a word. The one aid that appears over the line (the held word's peek) floats in a band above it and may overhang its neighbours, because it is the only one. Every other aid sits on its own line (the gloss, the suggestion's sound line, result rows) or in the sheet. | Aids wider than their words pushed characters into uneven clumps with holes between them (`rejected/calm-0-before.png`). |
| Typefaces | System face for everything. Han renders in PingFang SC, Latin, respellings and pinyin in SF Pro. No bundled font. | SF Pro carries every tone mark (ā á ǎ à ǖ). NitroUI's `Text` takes system weights or a bundled file. A full CJK font costs 10–20 MB and adds no clarity. If a device ever renders Japanese glyph forms, bundle Noto Sans SC through `Text.font` (see section 15). |
| Accent hue | Dark: marigold `#E9A23B`. Light: amber `#9D5D03`, marigold's hue leaned 7° toward orange. | Dark: 9.70:1 on black. Light: 5.25:1 on white; marigold itself is 2.17:1 there, and darkening it at its exact hue reads olive-brown (`light-appearance.md` 2.4). It reads as a highlighter on new vocabulary and has no "error" or "link" meaning. It is neither red, blue, nor the acid green and vermilion that generated designs default to. |
| Plain rows or M3 Expressive boxed rows | Plain rows, no dividers, grouped by spacing. | MUI 6 forbids a box per item. M3 itself says repeating lists need no dividers (CA lists). |
| Selected item without a filled box | Selected: `ink` label, medium weight and a check glyph. Unselected: `inkQuiet` label. | `ink` against `inkQuiet` is 4.48:1 in dark and 4.43:1 in light, which clears M3's 3:1 between selected and unselected. The check gives a second cue that is not colour. |
| Secondary buttons | Text buttons are bare. Icon buttons in a bar or header, and "Latest", wear the control material (section 4; owner, 2026-12-07: "give buttons and menus like a transparent + blur effect but not too strong, very subtle"). Outlined only when the control is a state toggle (paused listen control, saved). | A solid grey fill strong enough to pass 3:1 would compete with the primary; the material is a tint, not a fill, and its glyph carries the contrast. |
| Motion scheme | M3 **Standard** for the app. **Expressive fast spatial** only for the listen control's shape change. | Ting is utilitarian and latency-first. M3 says common transitions avoid bouncy springs (X transitions) and recommends one hero moment. |
| Snackbar colour | The `surface` material, not M3's inverse surface. | An inverse snackbar (white on black, black on white) would be the strongest object on screen and compete with the primary (CB tension 5). |
| Side margin | 20 pt on every screen (M3 compact uses 16). | Large unboxed type needs more air at the edge. 20 is M3's `space250`. |

---

## 3. What NitroUI can and cannot draw

Checked against the docs and `node_modules/nitro-ui-renderer/src/specs`.

| Need | NitroUI 0.4.0 | Ting's approach |
|---|---|---|
| Rich inline text (coloured runs, underline) | `Text` takes one string, one colour, one weight. No spans, no text decoration. | Each Chinese character is its own `View` with one `Text`, grouped by word id, inside a `flexWrap: 'wrap'` row, so lines break between characters (13.7). The dotted underline is a `View` that clips a bundled dotted-line SVG (`resizeMode: 'center'` inside an `overflow: 'hidden'` view). Fallback: a row of 2 pt dot `View`s. |
| Animation | `view.animate(duration, curve, fn)` and `view.animateSpring(duration, dampingRatio, fn)`. Animatable: opacity, `cornerRadius`, background colour, translation, scale, rotation, frame. | Every motion token is `{ duration, dampingRatio }` or `{ duration, curve }`. |
| Bottom sheet, menu, switch, segmented control, snackbar, progress | None built in. | Built from `View`, `Text`, `Image`, gestures and animations, to the measurements in section 13. |
| Gestures | Tap, pan, long press, `gestureRecognizerShouldBegin`. | Sheet drag = pan. Long press on a transcript word (0.35 s) = the word peek (13.7); gestures report no touch location, so the peek cannot track a finger along the line. Press feedback = `LongPressGestureRecognizer` with `minimumPressDuration = 0`. |
| Icons | `Image` loads PNG, JPEG or SVG, `tintColor`, and SF Symbols through `ImageFactory.loadFromSymbol`. | SF Symbols, tinted with the token colour. |
| Fonts | System weights `regular`, `medium`, `semibold`, `bold`, or a bundled `.ttf`/`.otf`. No font features. | Tabular numerals are not available. Changing numbers sit in fixed-width, end-aligned `Text` frames so they never shift layout. |
| Navigation | Native stack, bottom tabs, split, shared elements, Android predictive back. | Native stack, `headerShown: false`; Ting draws its own header row. |
| Safe area, keyboard | `useSafeAreaInsets`, `useKeyboardInset`. | Used on every screen. |
| **Accessibility labels and traits** | **Not exposed.** No label, role or announcement API. | **Added (round 6):** a renderer patch lets props reach every view, and MotionKit applies label, traits, value, state, hidden, modal and live regions natively, and since round 7 a focus box as wide as a word (`span`) and custom actions (`setActions`) (`docs/ui-kit.md`, "Accessibility", with what is not reachable yet). The labels are in section 12. |
| **Haptics** | **Not exposed.** | **Added:** the app-local Platform module's `HapticFeedback` (`Modules/Platform/src/HapticFeedback.nitro.ts`), driven through `src/platform/haptics.ts`. |
| **Dynamic Type, Reduce Motion** | **Not exposed.** | **Added.** Text size: the Platform module's `AppEvents.getTextScale()` and its listener (iOS `UIFontMetrics(.body)`, Android `fontScale`). The transcript scales to 1.35 (`TRANSCRIPT_SCALE`); every other label scales through the kit's `Text` up to `UI_TEXT_SCALE.max` (`src/ui/textSize.ts`; `docs/ui-kit.md`, "Text size"). Reduce Motion: MotionKit's `isReduceMotionEnabled` and listener feed `setReducedMotion` (`src/ui/motion/native.ts`). |

---

## 4. Colour

Ting follows the phone's appearance. Each role below has one value per appearance; components name the role, never a value, and never a literal black or white. All greys have chroma 0. The dark tones sit where M3 puts the same role in its dark scheme (androidx `ColorDarkTokens`: surface N6, containers N4/N10/N12/N17/N22, on-surface N90, on-surface-variant NV80, outline NV60, outline-variant NV30), with the page moved to tone 0 because Ting's screens are only text and icons, the case M3 says pure black suits (BA dark theme). The light tones are re-derived for a white page, not inverted: `docs/design/light-appearance.md` gives the reasoning, the candidates compared and the full contrast table, computed by `build.mjs --scheme=light` into `docs/design/mockups/light/checks/contrast.json`.

| Token | Dark | On #000 | Light | On #FFF | Use |
|---|---|---|---|---|---|
| `page` | #000000 | n/a | #FFFFFF | n/a | Every screen background |
| `raised` | #1B1B1B | 1.20 | #EFEFEF | 1.15 | The surface and sheet material's tint and solid fallback. Decorative: the edge is never the only cue |
| `raisedHigh` | #2A2A2A | 1.44 | #E9E9E9 | 1.21 | The control material's tint and fallback; a field or menu on a sheet |
| `scrim` | black at 60% | n/a | white at 60% | n/a | **The page colour at 60%**, behind a sheet. Ink under it becomes #666666 (dark) or #999999 (light) |
| `ink` | #FFFFFF | 21.00 | #000000 | 21.00 | Lead lines, titles, primary labels |
| `inkSecondary` | #C6C6C6 | 12.29 | #474747 | 9.29 | The line that was said, meanings, values, the "said" tone of a lead |
| `inkTranslation` | #ABABAB | 9.14 | #5A5A5A | 6.90 | The said tone of a secondary line, row second lines |
| `inkTertiary` | #919191 | 6.66 | #666666 | 5.74 | Speaker names, times, day headers, reading aids outside the transcript, partial text |
| `inkQuiet` | #777777 | 4.69 | #737373 | 4.74 | Unselected options, a silent ear, placeholders. The lowest text tone anywhere |
| `inkDisabled` | #616161 | 3.39 | #8B8B8B | 3.41 | Disabled labels (exempt from contrast) |
| `outline` | #777777 | 4.69 | #737373 | 4.74 | Edges of outlined controls, switch off, field hairline (3:1 or more) |
| `track` | #353535 | 1.71 | #D6D6D6 | 1.45 | Progress track. Paired with a stop dot because it is below 3:1 |
| `primary` / `onPrimary` | #FFFFFF / #000000 | 21.00 | #000000 / #FFFFFF | 21.00 | The one filled control per screen and its content |
| `accent` | #E9A23B | 9.70 | #9D5D03 | 5.25 | The turn's spotlight word (at most one per roommate turn), the respelling in a held New or Heard word's peek |
| `error` | #FF6B5E | 7.52 | #C5372F | 5.30 | Error icon and error text. Never alone, never in the transcript, never as text on the material |
| `pressedOnPage` | white at 10% | n/a | black at 10% | n/a | **`ink` at 10%**: the pressed state layer on the page or the material |
| `pressedOnPrimary` | black at 10% | n/a | white at 10% | n/a | **`onPrimary` at 10%**: the pressed layer on the primary |

The light ink ladder is not the dark ladder's contrast copied: on white, greys near black all read as black (there is no halation to lose), so the first step is wider (`ink` to `inkSecondary` 2.26:1, against 1.71:1 in dark) and the rest is redistributed above a fixed 4.5:1 floor (`light-appearance.md` 2.1). Sizes and weights do not change with the appearance (section 6).

Rules (both appearances):

- Text on `raised` uses `inkTertiary` or stronger. `inkQuiet` appears on `raised` only at 17 pt or more.
- No gradients, glows or shadows anywhere. (Brief; MUI 5.)
- The accent never fills an area. It appears only as text colour.
- Colour-blind safety: accent and error are never the only cue. In greyscale, dark accent renders as #AAAAAA and light accent as #646464; the spotlight is also semibold in a regular line and repeated in its gloss. Every error has an icon and words. Evidence: `docs/design/mockups/checks/live-04-both-ears-greyscale.png`, `docs/design/mockups/light/checks/live-04-both-ears-greyscale.png`.

### The material (owner, 2026-12-07: "give buttons and menus like a transparent + blur effect but not too strong, very subtle")

Surfaces and floating controls are a tint over a soft blur of what is behind them; the primary stays solid. Tokens: `material` in `src/theme/tokens.ts` (dark values set by the kit; light values in `light-appearance.md` section 6). No saturation boost.

| Kind | Used by | Dark: tint, alpha, blur | Light: tint, alpha, blur | Solid fallback |
|---|---|---|---|---|
| `surface` | ⋯ menu, snackbar | #1B1B1B, 0.86, 6 | #EFEFEF, 0.86, 6 | `raised` |
| `sheet` | word, phrase and confirm sheets | #1B1B1B, 0.90, 6 | #EFEFEF, 0.90, 6 | `raised` |
| `control` | icon buttons in bars and headers, "Latest" | #2A2A2A, 0.78, 6 | #E9E9E9, 0.78, 6 | `raisedHigh` |
| `primary` | listen control, pills, the 96 microphone | solid `primary` | solid `primary` | itself |
| `edge` | | white 8%, 0.5 pt, controls only | black 8%, 0.5 pt, every material shape (a sheet's top edge) | none |

- The fallback (no blur available, Reduce Transparency, Low Power Mode) is the tint at full opacity, which is exactly the flat surface the material replaced.
- What may sit on it, from the worst case measured over the densest real content and over solid ink (`light-appearance.md` 6 and 9): on the menu and controls, text and glyphs in `ink` (a quieter glyph, such as a quick view toggle that is off, uses `inkTertiary`, never `inkQuiet`); on sheets, every text role down to `inkTertiary`, with `inkQuiet` for graphics only; on the snackbar, `inkSecondary` and `ink`. Error text never sits on the material.
- Text buttons and the sound pair stay bare: a material disc on each would be a box per item (MUI 6).

---

## 5. Word marks in the Chinese transcript

Owner, 2026-12-07: "also most words are new so its just a bunch of yellow words which is hard to look at". Colouring every New word is rejected. A beginner's transcript is almost entirely plain ink. The full word states still exist and are one touch away; the running text shows only the marks that matter at that moment.

| Mark | Look | Greyscale cue | When | Meaning |
|---|---|---|---|---|
| Spotlight | glyphs in `accent`, semibold on the regular line of what a roommate said | heavier than the words around it, and a grey of its own; its gloss line repeats it at the pause | at most one word per roommate turn; in a long turn, one on screen at a time (a new one once the previous has left the clear area); coloured when its sentence ends | The word the learning core judges most worth learning now |
| Practising | `ink` with a dotted underline | dots | the word's first appearance in a conversation | In the review deck: the owner's "you know this one" moment |
| Plain | `ink` | the line's own ink | every other word, whatever its state (New, Heard, Known) | |
| Partial | `inkTertiary` | darker grey, at the line's end only | until final | Not yet final. Marks arrive when the text is final |

**Choosing the spotlight** (the learning core decides; `docs/design/calm-transcript.md` section 3):
- Candidates are the turn's learnable words (not particles, names, numbers or Latin) in state New or Heard, not already spotlighted in this conversation.
- Rank: heard most often at home, then most frequent in the dictionary (at or below the owner's HSK level plus two), then shortest (1–3 characters).
- It is chosen when the turn's first sentence ends; if nothing there qualifies, at the next sentence end. At most one per turn. A turn with no good candidate has none, which is fine.
- The owner's own turns (the Chinese Ting says for them) have no spotlight.

How many: the beginner paragraph in the owner's screenshot (Lin's turn, 25 words, 19 of them New or Heard) had 19 marigold words and 15 reading aids; it now has 1 marigold word and no aid in the line. On `live-14-pause` (chunks, after the reference round) one marigold word is on screen; the earlier turn's spotlight has scrolled up into the soft edge.

**The gloss.** At the first pause (1.5 s of silence, the suggestion's trigger) after a roommate turn that has a spotlight, one line arrives 4 under the Chinese of the chunk that holds the spotlight word, inside that chunk: the word (`gloss.zh`, `ink`), its respelling with pitch lines (`gloss.aid`, `inkSecondary`) and its meaning in this sentence (`gloss.aid` size, `inkTertiary`), each 20/25. It stays with the turn in History.

Dotted underline: 2 pt dots, 5 pt pitch, `ink`, under the glyphs only, never the punctuation. With no gaps between words, the dots of a word are inset 2 pt at each end so two neighbouring dotted words stay apart.

Greyscale check (`checks/live-04-both-ears-greyscale.png` and `light/checks/live-04-both-ears-greyscale.png`, intermediate level): spotlight, dots and plain stay apart in both appearances. The weakest pair is the spotlight against the line it sits in (1.36:1 in dark, 1.57:1 in light, in greyscale), so the spotlight's second cue is its weight (semibold in a regular line). Within 1.5 s of silence the gloss adds a third.

Interaction:

- **Tap** a word: opens the word sheet (section 14.3), with Save and Mark known. The tapped line stays in view above the sheet.
- **Hold** a word (0.35 s): its line opens a band above it and the peek shows the word's respelling with pitch lines, coloured by its state (`accent` for New and Heard, `ink` otherwise), then its meaning in this sentence. The peek does not follow a finger sliding along the line (NitroUI 0.4.0 gestures report no touch location): holding another word moves the peek there, the old one fully out of focus before the new one resolves, with a selection haptic at each hold. On release the peek stays; a tap, a scroll or another line's peek closes it. Superseded: long press marks Known (Mark known is in the sheet).
- **Tap the English** of a turn: the whole sentence opens in the sheet's phrase layout (sound pair, respelling, meaning, Save phrase).
- A state change never changes a word's box: the line holds no aid, so a word is only its glyphs.
- Word state is a local dictionary lookup, known as soon as the segmenter emits a word, so a peek works on partial text too.

---

## 6. Typography

The system face throughout: SF Pro for Latin, respellings and pinyin, PingFang SC for Han, using the system fallback. NitroUI weights: regular 400, medium 500, semibold 600. Sizes in pt. Tracking 0 unless stated.

### Chinese (Han)

| Token | Size / line | Weight | Use |
|---|---|---|---|
| `zh.live` (lead) | 34 / 46 | semibold | The owner's chunk: the Chinese Ting says for them, which leads (calm-transcript 10.17) |
| `zh.said` | 24 / 34 | regular | A roommate's chunk: the Chinese they said, under the English; the learning layer. The spotlight word in it is semibold |
| `zh.sentence` | 24 / 34 | regular | The revealed review sentence and the sheet's phrase layout |
| `zh.word` | 48 / 56 | regular | The word in the word sheet |
| `zh.card` | 56 / 64 | regular | A single word on a review card |
| `zh.wall` | 40 / 52 | regular | Today's queue on Learn, words on the session-end screen |
| `zh.suggestion` | 24 / 32 | regular | Reply suggestion (quieter than the transcript's lead lines) |
| `gloss.zh` | 20 / 25 | regular | The word in a gloss line |
| `zh.row` | 22 / 30 | regular | First line of a phrase or conversation row, the sheet's sentence |

Why 24 for the Chinese a roommate said (the full argument and measurements are in `docs/design/calm-transcript.md` section 4; the hand/table split it ends with is retired, 10.16):
- The comfortable floor for this owner is about 29′ of glyph height: native readers read Han comfortably at the nominal size of Latin body text (about 24′ of glyph at 35 cm for 17 pt), and a beginner, who decodes components instead of recognising words in context, needs about a fifth more.
- 29′ is 20 pt at 35 cm and 23 pt at 40 cm in the hand, so 24 pt holds the floor to about 41 cm. The owner's own Chinese, which a roommate reads across the table, leads at 34 (the same angle at 60 cm).
- At 24 pt a 350 pt line holds 14 characters (10 at the old 32). Line height is 1.42×, ordinary Chinese body spacing now that no aid band sits between lines.
- Superseded: 32 / 40, a table size used in the hand, with the aid band making each line 65 pt.

Chinese breaks between any two characters, as Chinese text does: never before closing punctuation (，。？！、：；」), never after opening punctuation. Words are not separated by gaps (`size.wordGap` 0 in the transcript). A chunk's closing punctuation **hangs** past its last character into the margin (at most one em), so it never wraps alone and never pulls its character onto the next line.

### Reading aid (respelling or pinyin)

| Token | Size / line | Use |
|---|---|---|
| `readingAid.ruby` | 14 / 18 | The held word's peek above its line; the session end |
| `readingAid.rubySecond` | 13 / 16 | Pinyin beside the respelling in the peek in Both mode, `inkTertiary` |
| `gloss.aid` | 20 / 25 | The respelling in a gloss line; also the meaning in a gloss line |
| `peek.text` | 20 / 25 | The held word's respelling and meaning in its peek (pinyin beside it in Both mode at 17 / 25) |
| `soundLine` | 17 / 22 | Spelling (quick view): one respelled line under each Chinese line; also the suggestion's sound line |
| `readingAid.inline` | 22 / 28 | The respelling under the word in the word sheet, `inkSecondary` |
| `readingAid.inlineSecond` | 15 / 20 | Quiet pinyin beside it in the word sheet, `inkTertiary` |
| `readingAid.syllable` | 17 / 22 | Over each syllable on a speaking card |
| `readingAid.row` | 15 / 20 | Beside the Chinese in a phrase row, `inkTertiary` |

No band is reserved above transcript lines. A held word's line opens a **64 pt** band (`readingAid.peekBand`: 8 clear of the line above, the peek row of 32 with its pitch line, 24 clear of the held line), in every spelling mode; pinyin in Both mode sits beside the respelling. The peek's bottom is about 41 pt above the finger's contact on a 24 pt line, so it sits above the fingertip (`calm-transcript.md` 13). Superseded: the 27 pt band of the hand size and the per-mode bands 18 / 25 / 34 / 41 / 8.

The reading aid is never below 13 pt and never set in a light weight. The learning core returns `{ pinyin, respelling, tone }` per syllable.

**Sound-it-out spellings carry no accent marks** (owner, 2026-12-07: "i dont really know accents other than the accent french e like clarte, so i read this as jeyow diz"). They are plain letters a–z with hyphens between syllables, written the way a travel phrasebook spells for an English reader. The UI never adds a tone accent to a respelling.

**Tone is a drawn pitch line, not a letter mark.** Above each respelled syllable sits a small stroke that shows what the voice does: flat high line (tone 1), line rising left to right (tone 2), a dip (tone 3), line falling left to right (tone 4), nothing (neutral). Size: 10 wide × 5 high over the small aids (peek, gloss, rows; stroke 1.5, in the aid's own colour), centred over its syllable, 2 above the letters; 16 × 8 on speaking cards and in the word sheet. Pinyin mode keeps standard pinyin with its own marks and no pitch line. The pitch lines are the same shapes the speaking card already uses for tone feedback, so the owner learns one sign.

### Latin

| Token | Size / line | Weight | M3 basis (checked, androidx `TypeScaleTokens`) |
|---|---|---|---|
| `en.display` | 57 / 64 | regular | Display Large 57/64. Used once: the latency figure |
| `en.title` | 28 / 34 | medium | Headline Medium 28/36, medium for the title role |
| `en.meaning` | 22 / 28 | regular | Title Large 22/28 |
| `en.lead` | 28 / 35 | semibold | A roommate's chunk: the English for the owner, which leads (calm-transcript 10.17) |
| `en.said` | 20 / 26 | regular | The owner's chunk: the English they said, under the Chinese |

Superseded: `en.translation` (19 / 26, then 17 / 23, then 24 / 31 under a Chinese lead), `en.translationTable` and the reading-stage step. The hierarchy no longer changes with how much the owner knows (`calm-transcript.md` 10.17).
| `en.body` | 17 / 24 | regular | iOS body. M3 Body Large is 16/24 |
| `en.button` | 16 / 24 | medium | Title Medium 16/24/500, the M3 medium button label |
| `en.secondary` | 15 / 20 | regular | Literal meanings, boundary lines, row second lines |
| `en.meta` | 13 / 18 | semibold | Day headers, counts; the transcript's speaker line is 15 / 20 semibold (`speakerLine`) |
| `en.badge` | 12 / 16 | semibold | The count on the Learn icon only |

- Minimum text size is 13 pt (12 for the badge digit, which is the only exception).
- Sentence case everywhere. No all caps, no exclamation marks except in content. (F 2.4.)
- Sizes and weights are the same in both appearances. White on black reads heavier (ST, BA), which is why large text is regular; a heavier weight in light would change advance widths and re-break the transcript when the phone switches appearance at sunset, and NitroUI has no grade axis. The light scheme restores the recession by tone instead (section 4; `light-appearance.md` 3). Large Chinese text is regular, except a lead line in the transcript (the owner's Chinese, a roommate's English), which is semibold so that each chunk's pair reads by weight; the line that was said under it is regular.
- Text scaling: multiply every size and line height by the system content-size factor once the native module reports it (section 3). Padding and gaps do not scale (F text-resizing). The transcript wraps and never truncates.

---

## 7. Spacing and layout

- A 4 pt grid. Tokens: 2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 56, 64.
- iPhone 14 is 390 × 844 with safe areas of 47 (top) and 34 (bottom). Portrait only.
- **One axis per screen.** A screen is either running content on one left edge at 20 pt, or one statement on the centre line ("One statement sits in the centre", below). It never mixes the two. Elsewhere, only these are centred: the listen control's contents, pill labels, and anything docked above the bottom bar on a running screen ("Latest", a route problem). Those sit on the listen control's axis.
- Vertical rhythm in the transcript (one size; `docs/design/calm-transcript.md` 10.16, 10.17). A turn is a run of chunks (one sentence, or a clause of a long one, at most 20 ems of Chinese):
  - speaker line (15/20, only when the speaker changes) → 6 → first chunk
  - roommate chunk: English lead 28/35 semibold → 4 → the Chinese they said 24/34 regular → 4 → gloss (only the chunk holding the spotlight, after a pause)
  - owner chunk: Chinese lead 34/46 semibold → 4 → the English they said 20/26 regular
  - both on the 20 pt edge: no inset (the lead line's language tells whose turn it is)
  - chunk → 28 → next chunk of the same speaker; last chunk → 56 → next turn
  - measured ink gaps (`live-18`): 10–14.5 inside a chunk, 66–69 between turns
  - while the lead has not arrived, one lead line is reserved above the said line (35 English, 46 Chinese)
  - no gaps between words; each character is its own box; a Latin run is one box with a thin space either side
  - a held word's line gains a 64 pt band above it while the peek is open
  - an acknowledgement line: 12 under the chunk it fell in, 16 above the next
- **The rest line (Live).** When a chunk opens, its top is placed 272 pt above the bottom of the transcript area (57% down on an iPhone 14), unless an earlier chunk's English is still being read, in which case it opens lower, never lower than 116 above the bottom (`calm-transcript.md` 12.4; 164 while the quick view's Spelling is on). The line being said never moves after that. A short conversation starts at the top of the area and runs down.
- **Soft edges.** Every scrolling area dissolves content that runs past its top or bottom into the page colour (the transcript: 72 and 48; lists and other scrolling screens: 56 and 40): content alpha smoothstep(t), blur 8 × (1 − t)² pt, `t` from 0 at the edge to 1 at the band's end. Only where there is content beyond the edge; bars, headers and controls outside the area are never touched (13.24).
- Lists: one-line rows 56 tall, two-line rows 72 tall. 24 between groups. No dividers.
- Bottom bar: 64 tall, its bottom edge 12 above the bottom safe area (46 from the screen edge). Content ends 16 above the bar.
- Header row: 56 tall, directly under the status bar. The back icon's 48 hit area starts 6 pt from the screen edge, so the glyph lines up optically with the 20 pt text edge.

### One statement sits in the centre

Owner, 2026-12-07, about the microphone step (its title sat left-aligned a third of the way down): "theres many screens where the text is placed awkwardly like this when it can just be placed in the center".

Some screens or states hold only one statement or one question, with at most a couple of short supporting elements: an icon, a short line, one field, a choice pair, or one or two text buttons. Such a screen is one composition, and it is centred:

- **Horizontally.** Every line of text is centre-aligned on the screen's centre line (x 195 on iPhone 14). Something that spans the content width, such as a field's hairline, is symmetric about that line. A pair sits on the line as one group (two text buttons with 32 between them) or as equal halves (the ear targets; Cancel and Delete).
- **Vertically.** The block's centre is the centre of the free space. The free space runs from the bottom of the top area (the status bar, plus the ear row or header row when the screen has one) to the top of the bottom action (the bar or pill, the "Slower" button on the listening card, or the bottom safe area when there is no action). Never use a fixed y such as "a third of the way down".
- **Centre what is visible.** A hit area that reaches past its text does not count toward the block's height. Examples: the 48 text button around a 24 label, and the 176 ear targets around their 114 icon and label. The hit area hangs past the block.
- **Everything on the screen follows the centre line.** A header title is centred on the screen, and the back chevron stays at the leading edge (13.17). A field's value and placeholder are centred. A helper or boundary line is centred. The bottom bar and pill stay where they always are.
- **The block holds still between the states of one step.** When a state drops an element (paste key → checking), the element stays in place, disabled, so the title does not jump.
- **In code:** a container from the top area's bottom to the bottom action's top, with `justifyContent: 'center'` and `alignItems: 'center'`, and `textAlign: 'center'` on every `Text` in it (NUI `Text`).

**Running content stays on the 20 pt left edge.** This covers the live transcript (with its connecting, reconnecting, paused, demo and scrolled-back states), lists, History, Phrases, Settings and its detail screens (Gemini key, Latency), the word sheet, the Learn queue, and review and speaking cards that show a sentence with its gloss.

**Centred:** all four first-run steps, Live with nothing heard yet, Live when the microphone is needed, the route-problem block above the bar, Learn when nothing is due, the front of the listening card, the session end, Phrases when empty, History when empty, Search with no match (centred between the field row and the keyboard), and every confirm sheet. `docs/design/mockups/REVIEW.md` section 4 gives the reason for each screen.

---

## 8. Shape

M3 corner scale, checked against androidx `ShapeTokens`: none 0, extra-small 4, small 8, medium 12, large 16, large-increased 20, extra-large 28, extra-large-increased 32, extra-extra-large 48, full. Use `cornerCurve: 'continuous'` on iOS for every rounded view.

| Element | Radius |
|---|---|
| Pills (primary, listen control at rest) | full (height ÷ 2) |
| Listen control while paused | 20 (large-increased). The round-to-squarer change is the M3 toggle-selected morph |
| Saved / outlined toggle pill | 16 (large) |
| Recording microphone (96) | 28 (extra-large). Round 48 at rest |
| Sheet | 28 top corners, 0 bottom |
| Menu | 20. Its pressed row is 12 (20 − 8 inset, concentric) |
| Snackbar | 16 |
| Switch track and handle, badge, dots | full |
| Text field | none: one hairline under it |

---

## 9. State feedback

Every state has two cues. A 10% ink layer is only 1.21:1 on black and 1.26:1 on white, so it is never alone.

| State | Cue 1 | Cue 2 |
|---|---|---|
| Pressed (any control) | the element's content goes to full `ink` (if it was not already) | a state layer in the element's own shape (`ink` at 10% on the page or the material, `onPrimary` at 10% on the primary), sized so it never touches a neighbour (`calm-transcript.md` 13.3). No scale (MOTION.md). A word in the transcript takes the 2 pt underline instead of a layer |
| Disabled | `inkDisabled` label | no press response. The listen control is never disabled; it changes state instead |
| Selected option | `ink`, medium weight | check glyph |
| Toggle on (save) | fill → outline | check icon and the label "Saved" |
| Switch on | `primary` track, `onPrimary` 24 handle on the right | handle grows 16 → 24 |
| Focused field | hairline 1 → 2 pt `ink` | caret |
| Field error | hairline 2 pt `error` | error icon and text under it |
| Listening, quiet | `primary` control, 5 dots | no partial text arriving |
| Someone speaking | bars follow the real input level | partial text appears |
| Ear playing (while the ear row shows, section 1 "What shows when") | its label and icon turn `ink` | the matching words are arriving |
| Paused | outlined control, radius 20 | microphone-slash icon and "Paused" |
| Connecting or reconnecting | spinner in the control | the words "Connecting" or "Reconnecting" |
| Blocked (key, microphone, route) | the primary changes to the fix | error icon and text, plus a warning haptic |

---

## 10. Motion

The full spec is `docs/MOTION.md`: principles, tokens, every choreography with its timings, the Reduce Motion form of each, and the native technique. This section is its summary and replaces the earlier spring table (owner, 2026-12-07: "a lot of things should be animated such as text appearing … No slop basic fades … pops … powerpoints … prestigious and modern and futuristic").

- **Language.** Content resolving out of the page (in dark: light resolving out of black). Things arrive by coming into focus out of the page colour (blur and opacity together), leave by defocusing into it, and change state by cross-fading in place. What is behind a sheet recedes by defocus and by fading toward the page, not under a flat grey scrim. Every timing is the same in both appearances. When the appearance changes while Ting is open, every colour cross-fades in place over 360 ms (`settle`) and nothing re-lays out. Never: bounce, overshoot, a scale-up from nothing, wiggle, confetti, side-sliding list items, spinning, a plain fade on its own.
- **Tokens** (`src/theme/tokens.ts`): curves `ease.resolve`, `glide`, `settle`, `depart`, `linear` (none overshoots); choreography steps in `choreo`; `press` (the 10% state layer, 90 ms in, 280 ms out; no scale: `press.scale` is 1); `wave` (the waiting signal that replaces every spinner). The older `motion` springs remain for callers, all critically damped; `listenMorph` no longer bounces.
- **Text arriving now animates, without costing latency** (this replaces principle 9's "no entrance animation"). Each live word, once settled, resolves in place from blur 5 and opacity 0 over 320 ms on `resolve` (legible in its first fifth), one word at a time at the cadence in `docs/MOTION.md` ("How text arrives"; `WordResolve` in MotionKit, `transcript.cadence.wordMs`). Words already on screen never move, and the arriving word itself has no movement or scale. Partial text settles to its final ink with a 200 ms cross-fade; a state change cross-fades over 360 ms; the reading aid comes into focus and its pitch lines draw left to right; the practising dots draw in. Only a turn still being spoken animates; scrolled-back and saved lines simply are there.
- **Screens.** Nothing slides or zooms between screens: the screen on top goes out of focus where it stands (`leave`), then the next one resolves where it stands (`screenContent`), push and back alike, and the left-edge back swipe takes the screen out of focus with the finger (a patch to `nitro-ui-navigation`, `docs/MOTION.md` "Moving between screens"). No `SharedElement` zoom. Review cards recede into blur and the next one comes forward out of blur instead of sliding sideways (replaces 14.5's horizontal move).
- **Transcript scrolling.** While following, the column moves only when a new chunk opens: one step up, 280 ms on `glide` (`chunkAdvance`, the one named movement exception in `docs/MOTION.md`; instant under Reduce Motion). A line wrapping inside a growing chunk moves nothing (its text is laid out in its final place first). Scrolling back stops following and shows "Latest".
- **Technique.** Every frame runs natively (Core Animation on iOS, view animators on Android) through `Modules/MotionKit`; React renders once per change.
- **Reduce Motion.** Blur, movement, scale and wipes are dropped. Live text appears whole on its first frame; everything else becomes an opacity or colour change of at most 200 ms. The system setting is read by `MotionKit` and wired into the kit at startup.

---

## 11. Icons, haptics, sound

**Icons.** SF Symbols at the default weight. Earbuds are Apple's own symbols for the owner's AirPods 4 (open fit, no tips): `airpod.gen3.left` and `airpod.gen3.right` for one bud (iOS has no single-bud gen4 symbol; gen3 is the same open-fit shape) and `airpods.gen4` for the pair, tinted with `ink`. These three symbols have a single layer, so they draw as one solid `ink` shape with the speaker and microphone cut out (a white bud on black, a black bud on white) and no grey tier; the hierarchical rendering `EarStatus` and the first-run ear step ask for draws the same as monochrome (`src/ui/Icon.tsx`, `docs/ui-kit.md` "Icons", `built/motion/earbud-symbol-layers.png`). Never a hand-drawn earbud (the owner rejected the drawn stand-ins as slop, 2026-12-06). Every icon in the app is a real SF Symbol on iOS and the matching Material Symbol on Android: no hand-drawn glyphs anywhere. Hit area 48–56, glyph 24 (20 inside pills, 16 in the ear status, 32 in 96 pt controls and in the large sound pair). Play is always `speaker.wave.2` and play slowly is always `tortoise`, side by side (13.19). Search uses `magnifyingglass`, `clock.arrow.circlepath` (recent), `xmark.circle.fill` (clear) and `wifi.slash` (offline). Always tinted with an ink token and never coloured, except the error triangle. The names are in `tokens.icon`. No sparkle, magic wand or stars.

**Haptics** (native module needed, section 3):

| Event | Haptic |
|---|---|
| Long press marks a word known; a grade is chosen; a segment or option is chosen | selection |
| Word saved; session finished; tone matched | success |
| Connection lost; microphone blocked; split not possible | warning |

No haptics for scrolling, routine taps or text arriving.

**Sound.** None from the interface, ever. A suggestion or word replay plays only when the owner taps it:
- it plays in the owner's ear only
- it starts only while nobody is speaking
- it stops the moment speech starts

---

## 12. Accessibility

- **Targets**: 48 × 48 minimum everywhere except inline words, which are their line's height plus 5 above and below (44 for a roommate's Chinese, 56 for the owner's) and one character wide, with the recovery in section 2: hold-and-slide feedback before anything opens, and the sheet's retargetable sentence.
- **Contrast**: all text 4.5:1 or more. Large Chinese text and all control edges 3:1 or more (section 4).
- **Greyscale**: every state survives (section 5 and the evidence file).
- **Text scaling**: section 6. At large sizes, side-by-side controls stack, nothing truncates except the one-line conversation preview, and the full text is one tap away.
- **Screen reader** (built in round 6: `docs/ui-kit.md`, "Accessibility", with the element tree of each main screen as checked on the simulator). Labels name the purpose, never the picture or the role:
  - Words: "红烧肉, hóng shāo ròu, new word" (VoiceOver reads the pinyin; the respelling is for eyes and hidden from it; the meaning is the next element in the sheet)
  - Listen control: "Listening" or "Paused", with a toggle trait
  - Learn: "Learn, 12 due" (the count is spoken even while the badge is hidden)
  - ⋯: "More"
  - Ear status: "English in your left ear, playing"
  - Sound pair: "Play" and "Play slowly", or "Play Lin saying it" and "Play Lin saying it slowly" when the clip is the roommate's own
  - Back: "Back"
  - Progress: "Review progress, 4 of 18"
- **Live announcements are off by default** so VoiceOver never talks over the translation (GD A2).
- Focus moves into a sheet or menu when it opens and returns to what had it (the tapped word, ⋯) when it closes; only the sheet or menu can be reached while it is open. Built; the dump shows the trap, the move itself was not followed with VoiceOver on.
- **The transcript**: a finished chunk is one element, its lead line then what was said then the gloss; a chunk still arriving is hidden, so nothing is read word by word while it streams. Each Chinese word of a finished chunk is a custom action, "Look up 饺子", that opens the word sheet a tap opens (round 7). Not reachable without sight yet: the English line's sentence sheet and the hold-word peek; `docs/ui-kit.md`, "What is and is not reachable", has the list. VoiceOver itself was never run.

---

## 13. Components

Measurements are in pt. "M3 ✓" means the value was checked against androidx Compose tokens; "M3 page" means it was read from the saved M3 page text.

### 13.1 Primary pill
- Height 56, radius 28, side padding 24, label `en.button`, optional 20 leading icon with an 8 gap (M3 ✓ ButtonMedium: 56 / 24 / 24 icon; the 20 icon is ButtonSmall).
- Fill `primary`, label `onPrimary`, solid: the primary is the one control that is not translucent (`material.primary` alpha 1; tried at 0.94 over scrolling text, it read as a grey, disabled control: `docs/design/built/glass/README.md`). Pressed: `pressedOnPrimary` over the pill's own shape; no scale (MOTION.md).
- With a progress state: a 20 spinner (2.5 stroke, `onPrimary`) replaces the icon, and the label says what is happening ("Checking").
- At most one per screen. It spans the bar width unless a bare icon shares the bar.

### 13.2 Outlined toggle pill (saved state)
- Same height. Radius 16, stroke 1.5 `outline`, label `ink`, a 20 check icon.
- It morphs from the filled pill with `fastSpatial` (radius) and `fastEffects` (fill).

### 13.3 Icon button
- Hit area 56 × 56 in bars and 48 × 48 elsewhere; glyph 24, `ink` (M3 ✓ IconButtonMedium 56 / 24).
- In a bar or header: a 56 (48 in headers) circle of the control material (section 4). Elsewhere (the sound pair, icons inside content or a sheet): no container. Pressed: a `pressedOnPage` layer in the button's own shape and a selection haptic where it toggles; no scale (MOTION.md).

### 13.4 Text button
- Height 48, label `en.button`, optional 18–22 leading icon with a 6 gap.
- `ink` for an action, `inkSecondary` for an escape ("Mark known", "Try the demo").
- Pressed: a capsule, the label's bounds + 12 each side and 40 tall, centred in the 48 hit area. Floating over content ("Latest" on Live): that capsule is drawn at rest in the `control` material with a 0.5 pt hairline edge.

### 13.5 Listen control (Live only)
- Height 64 (M3 ✓ toolbar height, page), radius 32. It fills the bar between the two icon buttons: width = screen − 40 − 2 × 56 − 2 × 8 = 222 on iPhone 14.
- At rest: `primary` fill with the level meter in `onPrimary`.
  - 5 bars, each 4 wide with 4 gaps, heights 4–28.
  - Height = 4 + 24 × that band's real input level. Bars are centred in the control.
  - Quiet = all five at 4 (dots).
- States follow section 9.
- Tap toggles listening and paused (`listenMorph` on radius 32 ↔ 20). A long press does nothing.

### 13.6 Ear status (Live only)
- Shown only when it helps (section 1, "What shows when"): for 4 s after the route changes, while the bud count is a guess (with its correction), while the split is impossible, and in the demo. Otherwise the row is empty. Its 32 pt band is always reserved, so the transcript never moves when it appears or leaves. The same row is the first row of the ⋯ menu (13.9), so the route is one touch away.
- Row 32 tall under the status bar, at the 20 margins.
- The owner's side shows the airpod icon (16) and the language of that ear ("English"). The other side shows "中文" and its icon.
- `en.secondary`. `ink` while audio plays in that ear, `inkQuiet` while it is silent. The engine's per-ear output activity drives it.
- Tap opens the Audio sheet (13.25). When the split is impossible, the row shows the airpods icon and "Both ears hear both languages" in `inkQuiet`.
- Each side draws where its language actually plays (the route's `englishPlaying` / `chinesePlaying`, or its mode on an older engine): the owner's bud, the other bud, both buds (`airpods.gen4`), the phone (`iphone`) or no sound (`speaker.slash`, never `ink`). The modes above are drawn as before; any other pair (a silent language, a swap) is drawn side by side, English first (`src/ui/EarStatus.tsx`, `places`).

### 13.7 Word view (transcript)
- One box per character (`zh.said` 24 regular in a roommate's chunk, `zh.live` 34 semibold in the owner's), grouped by word id; trailing punctuation rides in the box of the word's last character, so a line never starts with it, and a chunk's closing punctuation hangs outside the box into the margin. A Latin run (a brand, a name, digits) is one unbreakable box in SF at the same size and weight, with a thin space (U+2009) between it and Han. No reading-aid band, no gap between words.
- Ink: `accent` and semibold for the spotlight (so it has a second cue on a regular line); otherwise the line's ink (`inkSecondary` for a roommate's said line, `ink` for the owner's lead); `inkTertiary` while partial; one ladder step down in a said chunk (13.23). Dotted underline across the word's characters on a practising word's first appearance (section 5). Pressed: the 2 pt `ink` underline under exactly its characters, from touch-down until the sheet closes.
- A box never changes size: there is no aid in the line, so no width lock is needed. Superseded: the measured-once width lock.
- One gesture set per line: a tap resolves the character under the finger to its word (sheet); a hold of 0.35 s opens the peek on the word under the finger, and holding another word moves it there (it does not track a finger along the line); a tap on the English opens the sentence.
- **Peek.** A 64 pt band opens above the held word's line only: 8 clear of the line above, the peek row (32), 24 clear of the held line. In it, starting at the word's first character (for a word past 55% of the line's width, ending at the right margin instead) and kept inside the column (x 20 to 370): the respelling with pitch lines (`peek.text` 20/25, `accent` for New and Heard, `ink` otherwise), pinyin beside it in Both mode (17/25, `inkTertiary`), 12, the meaning in this sentence (20/25, `inkSecondary`). The peek is always one row: each of its texts is one line, so the band is always 64. A second row for a long meaning (an 89 band, `peek.twoRow`) is not built. The peek is drawn above the soft edge. The held word takes a 2 pt solid `ink` underline. Lines above move up by the band; nothing below moves. Every position (top line, last line, both edges, a line break, the owner's lead) is in `calm-transcript.md` 13.2.

### 13.8 Sheet
- Full width; the `sheet` material (solid `raised` as the fallback); top radius 28 (M3 ✓); content inset 24.
- Handle 32 × 4 (M3 ✓), `inkQuiet`, centred in a 48 zone (M3 page).
- Hugs its content, up to 90% of the screen height; beyond that it scrolls inside.
- Bottom padding = safe area + 16. `scrim`: the page colour at 60%.
- Open: slide up with `defaultSpatial`, scrim in with `defaultEffects`.
- Close: swipe down past 25% of its height or faster than 800 pt/s, tap the scrim, or tap the handle (the single-pointer path, M3 page). The handle is the accessibility "Close" control.

### 13.9 Menu
- Width 232, the `surface` material, radius 20, inset 8. Rows 52 with 12 side padding, a 24 icon, a 14 gap and an `en.body` label.
- Anchored above its trigger with 8 between them, end-aligned. No scrim. It closes on choice, outside tap or back.
- Live's ⋯ menu: first the **quick view row** (56 tall: three icon toggles 64 apart, glyph 22, one 12/14 word under each: Spelling `abc`, Marks `highlighter`, Said `quote.bubble` (Spelling matches Settings › Spelling; "Sound" read as audio on or off); on = `ink` with a 16 × 2 bar 6 under the glyph, off = `inkQuiet`, no bar; a tap toggles at once and the menu stays open; each is a switch for VoiceOver). Then rows, in order: the current route (its AirPod or iPhone symbol and a short name, "AirPod and iPhone", "Both AirPods", "iPhone", "English only" / "中文 only" / "No sound" when a language is silent; tap opens the Audio sheet, 13.25), Search (magnifyingglass), Phrases (text.quote), History (clock), Settings (gearshape). Pressed row: the layer fills the row inside the 8 inset, radius 12. `calm-transcript.md` section 14.

### 13.10 List row
- One line 56, two lines 72. Label `en.body` or `zh.row` in `ink`; second line `en.secondary` in `inkTranslation`.
- Trailing value `en.body` in `inkSecondary` with a 16 chevron in `inkQuiet` for rows that open a screen.
- No dividers, no fills. Pressed: a `pressedOnPage` fill across the full row width for the press duration only.

### 13.11 Segmented choice (inline)
- Options as text with a 20 gap. Each option has a 48-tall hit area.
- Selected: `ink`, medium, with a 16 check before it. Unselected: `inkQuiet`.
- `fastSpatial` moves the check and `fastEffects` changes the colours.

### 13.12 Switch
- Track 52 × 32, fully round, 2 outline (M3 ✓ SwitchTokens).
- Off: track transparent, outline `outline`, handle 16 `outline` on the left.
- On: track `primary`, handle 24 `onPrimary` on the right.
- Pressed: handle 28 (M3 ✓). Hit area 52 × 48. The row label is its name.

### 13.13 Text field
- A label above it (`en.meta`, `inkTertiary`), then the input: 56 tall (M3 page), `en.body` `ink`, one hairline under it.
  - Hairline: 1 `outline`; focused 2 `ink`; error 2 `error` (M3 ✓ indicator 1/2).
- An optional trailing 22 icon (reveal key). Placeholder `inkQuiet`, used only where the field is the one obvious input.
- Error text (`en.secondary`, `error`, with an 18 triangle) sits 8 below and replaces any supporting text, so nothing jumps.

### 13.14 Snackbar
- Inset 20 from the sides, 8 above the bottom bar. Min height 48, 68 for two lines (M3 ✓). The `surface` material, radius 16, padding 16 / 8.
- Message `en.secondary` in `inkSecondary`. One text action in `ink`, `en.button`.
- With an action it stays until acted on or replaced. Without an action it leaves after 6 s. It is announced politely.
- Never used for errors that stop translation.

### 13.15 Progress (review session)
- Linear, 4 thick, radius 2. Active `primary`, then a 4 gap, then the `track` remainder, with a 4 stop dot in `primary` at the end (M3 page; the track is below 3:1, so the dot is required).
- A `en.meta` count, "4 of 18", in a 56-wide end-aligned frame.

### 13.16 Badge
- 18 tall, minimum 18 wide, fully round, `primary` with `onPrimary` `en.badge` digits. Top-trailing on the Learn icon.
- Shown only when the count is above 0. Over 99 it reads "99+".
- On Live it is hidden from the first speech of a conversation and returns when listening is paused or nobody has spoken for 2 minutes: reviews cannot happen mid-conversation, so the count waits.

### 13.17 Header row
- 56 tall under the status bar: back icon button (48, chevron.left 22) then the title (`en.title`) on the same line. Never stacked.
- Optional trailing icon button (search or ⋯), at most one.
- On a centred screen (section 7, "One statement sits in the centre") the title is centred on the screen and the chevron stays at the leading edge. The same screen's populated state keeps the title on the left.
- The iOS edge swipe also goes back.

### 13.18 Spinner
- 20 circle, 2.5 stroke, a quarter gap, rotating once per 0.8 s (linear). It shows only after 200 ms of waiting (CB wait-time ladder).

### 13.19 Sound pair (play, play slowly)
One look everywhere Ting plays a word or phrase: the word sheet, the reply suggestion, review and speaking cards, and the phrase sheet.
- Two bare icon buttons side by side on one centre line: `speaker.wave.2` (play at normal speed) then `tortoise` (play at 0.75×, time-stretched so the pitch stays). No fill, no outline, no label.
- Regular: each hit area 52 × 48, glyph 24, no gap between hit areas (the glyphs end up about 12 apart). Large, only on the front of the listening card: 72 × 72, glyph 32.
- Colour `ink`; `inkSecondary` inside the reply suggestion, which must stay quieter than the transcript; `inkDisabled` while the microphone is recording on a speaking card.
- At a text edge the pair is pulled out by its hit slack, so the glyph, not the hit area, lines up with the 20 pt edge (start) or the sheet's inset (end).
- What plays: the roommate's own clip when the word or line was heard at home (the newest clip first); otherwise synthesised speech in a Mandarin voice (offline, the system voice). Tapping either while it plays stops it. Playback follows section 11: it starts only while nobody is speaking.
- Pressed: the icon button press (13.3). A selection haptic only when the second tap stops playback.
- **No voice.** A play that can make no sound (no clip, or a clip that will not open, and no system voice for its language on this phone, so the play cannot start; or, on Android, an engine that finds no voice only after the play began) shows "No voice" in that pair's place: the pair goes out and the line resolves in its footprint (`Swap`: `swapOut`, then `swapIn`), one line in `en.secondary` `inkTertiary`, on the same edge as the glyphs, and nothing around it moves. VoiceOver reads it as "No Chinese voice on this iPhone" ("English" for an English play). It stays 4 s (`UNPLAYABLE_SHOWN_MS`) or until the next play from any pair, then the pair comes back. A stop or a newer play never shows it. Built in `src/ui/SoundPair.tsx` (`notice`), `src/screens/live/SoundPair.tsx` (`unplayableNotice`) and `src/platform/appSpeech.ts` (`markUnplayable`).

### 13.20 Result row
The row for one word or phrase in Search results and in Phrases.
- Line 1: the Chinese (`zh.row`) in `ink`, with the dotted underline when it is saved (no accent: a beginner's results are mostly New, and a list of marigold rows is the screen the owner rejected), then 12, then the reading aid beside it (`readingAid.row`, `inkTertiary`, with its pitch lines). The two share a bottom edge and the aid is lifted 3 so their baselines meet. A long phrase lets the aid wrap under the Chinese.
- Line 2: the real meaning (`en.body`, `inkSecondary`).
- Line 3, only when it differs and only in Search: `literally “…”` (`en.secondary`, `inkTertiary`). Phrases rows leave it to the phrase sheet.
- Line 4, only when it is true: one fact in `en.secondary`, `inkTertiary`. Either where the owner heard it at home ("Heard from Speaker 2, today", the newest time, with the day named as in 14.10) or "Translated" for a sentence Gemini translated.
- 24 between rows. No dividers, no box, no inline play: tapping the row opens the word sheet, which holds the sound pair. A pair on every row would repeat one action down the screen (MUI 3).

### 13.21 Search field
- Replaces the header row: a field (13.13, focused hairline 2 `ink`) from the 20 margin to "Cancel" (text button, `ink`), 12 between them.
- Inside: `magnifyingglass` 20 `inkTertiary`, 8, the query in `en.body` `ink` with the caret. When there is text, `xmark.circle.fill` 18 `inkQuiet` at the end clears it.
- Placeholder "English or 中文" (`inkQuiet`): the field is the one obvious input. It accepts English, Chinese characters, pinyin with or without tones, and sound-it-out spellings.
- The keyboard's return key is "search"; it dismisses the keyboard and keeps the results.

### 13.22 Pitch line
- Drawn over each respelled syllable, centred on it, in the aid's colour (section 6). Small: 10 × 5, stroke 1.5, 2 above the letters (transcript ruby, result rows, the session end). Large: 16 × 8, stroke 2 (word sheet, speaking card before recording).
- Shapes on a 10 × 5 grid: tone 1 a high flat line; tone 2 a line rising left to right; tone 3 a dip that rises again; tone 4 a line falling left to right; neutral tone nothing. They are the speaking card's contours, drawn small.
- It draws the spoken tone (after the tone changes in `docs/learning-core.md`), the same tone `readings[i].tone` carries.

---

### 13.23 Transcript chunk

Owner, 2026-12-07: "their phrases should turn out english for me and then chinese as secondary, my phrases should turn out chinese for them and english as secondary". The full design is `docs/design/calm-transcript.md` 10.17 and section 11.

- **A lead line over a secondary line, decided by side.** A roommate's chunk: English (`en.lead` 28/35 semibold), 4, the Chinese they said (`zh.said` 24/34 regular), the learning layer. The owner's chunk: Chinese (`zh.live` 34/46 semibold), 4, the English they said (`en.said` 20/26 regular). In the normal case the translation leads and what was said is secondary. When someone speaks their listener's language, the side still decides (a roommate's English leads with what she said; the owner's Chinese leads with what they said). The side is decided at a turn's first chunk: by language today, by speaker once recognition exists.
- **Same tones and the same edge for both sides.** Being said: lead `ink`, secondary `inkSecondary`. Said (every chunk before the focus): one step down, lead `inkSecondary`, secondary `inkTranslation`. Not yet final: `inkTertiary`. The spotlight stays `accent`. A held word's chunk shows as being said. There is no owner inset: big English is a roommate, big Chinese is the owner.
- **Settled reveal** (`docs/MOTION.md`, "How text arrives"). A chunk opens with its lead line only, at the end of the column; its words resolve one at a time, whole and in place, at an even cadence, into empty space. Once the chunk has closed, its said line resolves under it in one beat. Then the next chunk opens (the column's one step). Nothing shown ever changes or moves except that step. No line is reserved.
- **The gloss**, at the pause, 4 under the Chinese of the chunk holding the spotlight (20/25 for the word, the respelling and the meaning). In a long turn, one spotlight is on screen at a time (`calm-transcript.md` 12.8).
- **Spelling** (quick view): a 17/22 respelled line, 2 under each Chinese line.
- **Acknowledgements** ("yeah", 对对对 said by the other side while this turn goes on) are one quiet line between the chunk they fell in and the next: English 20/25 `inkQuiet`, Chinese 24/32 `inkTertiary`; 12 above, 16 below; several in one gap join with " · ". It never opens a turn (`calm-transcript.md` 11.11). It is not always silent: a reaction in the other language has its translated voice held and dropped by the engine, but a same-language reaction told apart by voice is spoken into the turn-holder's own translation stream (one session per target language), and the engine cannot mute it there separately. A short line that may be a reaction is held off the feed until it is decided, at most 1.2 s, and then placed once: as this line or as a turn, never one and then the other (`calm-transcript.md` 11.11, "Placed once").
- **Words of the other script** inside a line: a Latin run in a Chinese line, or a Han word in the owner's English line, is set at that line's size and weight. A Latin run is one box with thin spaces either side. The chunker counts width in ems.
- No box, divider or label. Chunks of one speaker are 28 apart; turns 56. A chunk holds at most 20 ems of Chinese.
- Chunk boundaries and the alignment of the other line come from the learning core (`calm-transcript.md` 10.3, 10.4, 11.12). A closed chunk never changes.

### 13.24 Soft-edge scroll area (`SoftEdgeScroll`)
- The one scrolling container for every scrolling screen: Live, History (days and a conversation), Phrases, Search results, Learn's queue, every Settings page, and the word sheet's content when it scrolls.
- At an edge with content beyond it: a band (the transcript, Live and History's conversation: top 72, bottom 48; every other scrolling screen keeps 56 and 40, because its type did not change) where content fades into the page colour on a smoothstep and goes progressively out of focus (8 pt at the edge to 0, quadratic). Strength = min(1, overflow / band), so the edge grows in as content slides under it; a sudden change takes 200 ms. A held word's peek is drawn above the edge.
- The band is inside the area. Status bar, ear row, header, bottom bar, "Latest", sheet handle and pill sit outside it and stay crisp.
- Build: NitroUI `MaskedView` for the opacity ramp; a MotionKit native `SoftEdges` view for the blur strips (iOS backdrop blur strips at 8, 4.5, 2, 0.5; Android 12+ `RenderEffect`), its strengths driven natively from the scroll offset, with no per-frame JavaScript. Fallback (no backdrop blur, Reduce Transparency, Low Power Mode): fade only.

### 13.25 Audio (design B, 2026-12-16)
Where each language plays and which microphone listens: the owner's words "It's really difficult to choose which language for which output, I feel like it could all be done visually" and "the option to not output sound at all for a specific language (but input is always listening, also choosing where input comes from)". Mockups: `docs/design/mockups/output-visual/b-language-rows/`. One panel (`src/screens/live/AudioPanel.tsx`), shown as the **Audio sheet** on Live (13.8; from the ear row and the ⋯ menu's route row) and as the page **Settings › Audio**. Logic: `src/app/audioRoute.ts`.
- **Title row** (48): "Audio" (`en.title`) and, at the end, "Automatic" in `inkTertiary` while Automatic chooses, or the text button "↺ Automatic" (`arrow.counterclockwise` 18) that hands the choice back (both places Automatic and the iPhone's microphone). On the page the two sit in the header row.
- **One row per language** (76, `tokens.audioSheet`): the name in `chunkLine.lead.en` (28/35 semibold; `inkSecondary` when silent), 10, a still level mark (five 2.5 bars 5/10/13/8/4 tall while its voice plays, five 2 pt dots while quiet, none when silent; it never animates: the engine reports per-language activity, not a level), then its places at the end, 56 × 64 each: a glyph (32; both buds 30; no sound 26) with a 16 × 2 bar 7 under it when chosen. Chosen `ink`, others `inkQuiet`. Pressed: the 44 circle on the glyph. A tap chooses at once (selection haptic).
- **Places offered**: no AirPods: iPhone, no sound. One AirPod (or a guess): English: your AirPod, iPhone, no sound; 中文: the second AirPod (drawn quiet: choosing it says both are in, one AirPod each; under Automatic it is the ear row's correction), iPhone, no sound. Two AirPods: English: your AirPod, both AirPods, iPhone, no sound; 中文: the other AirPod, both AirPods, iPhone, no sound. With the AirPod microphone the phone is not a place: English: the AirPod(s) or no sound; 中文: both AirPods or no sound with two, no sound with one. A row always draws where its language plays now. English never goes to the roommate's bud and 中文 never to the owner's.
- **Supported pairs** (the engine contract): one language in the AirPods and the other on the iPhone, either way round; one AirPod each; both in both AirPods; both on the iPhone, taking turns ("In turn, after each speaker" under the rows, `en.secondary` `inkTertiary`); either language silent with the other anywhere it can be; with the AirPod microphone each language in both ears or silent. A tap that would leave an unsupported pair moves the other language: off a bud the tapped one took to the other bud, else to the iPhone, else silent (`chooseSpot`). A silent language keeps its captions, translation and learning.
- **Microphone row** (48, 20 under the rows), only while the AirPods are connected: `mic` 20 `inkTertiary`, then "iPhone" and "AirPod" (or "AirPods" with two), each a glyph 18 and `en.body`; chosen `ink` medium with a 14 check, the other `inkQuiet`. One microphone for both languages: iOS records from one at a time (the owner chose one shared row, 2026-12-16). Choosing the AirPod: English to the AirPod(s), 中文 silent (or both ears with two buds), and one quiet line under the row: "Call mode: hears you best, others less; one sound in both ears".
- **Blocked**: when the iPhone cannot play the AirPods and its speaker together and the choice needs both (or Automatic), the engine's sentence replaces the note under the rows.
- **Screen reader**: each place is one button that names its language and place, "English, plays in your AirPod", "Chinese, no sound", with the selected trait (and ", playing" while it plays); the name and level mark are not stops. The microphones read "Listen with the iPhone" / "Listen with the AirPod". "Automatic, on" or "Back to Automatic".
- **Text size**: the name, the microphone labels and the note scale with the label scale (`src/ui/textSize.ts`); glyphs keep their size. A row whose name and places no longer fit wraps the places onto their own line under the name (`flexWrap`), and the microphone row wraps the same way; nothing is cut.

## 14. Screens

Mockups are in `docs/design/mockups/` at 390 × 844. File names are given in brackets.

### 14.1 Navigation

```
Live (root, no header)
 ├─ book icon → Learn → Review session → Session end ; Learn search icon → Search
 ├─ ⋯ menu → Search → (word sheet)
 │          → Phrases → (phrase sheet) ; Phrases search → Search
 │          → History → Conversation (word sheet) ; History search
 │          → Settings → Gemini key / Speakers / Words you know / Data and privacy / Latency
 └─ tap a word → Word sheet (over Live)
First run (shown once, before Live): Key → Microphone → Ear → Live
```

Back is the chevron in the header or the iOS edge swipe. Every pushed screen uses the same header row, except Search, whose field row ends in "Cancel".

**Where Search lives** (owner, 2026-12-07: "a feature to search for words / phrases and save them / see their transliteration / play thier sound outloud (both normally or slowly)"). It is the first row of Live's ⋯ menu and the trailing icon of the Learn and Phrases headers. Reason: on Live the transcript must keep the screen, and ⋯ is where Live already keeps its one-step-away places; Learn and Phrases have a free header slot, where an iPhone user looks for search. History keeps its own search, because it finds lines in past conversations, not words to learn.

### 14.2 Live

**Major thing:** the transcript. **Primary action:** the listen control.

Layout, top to bottom:
1. Status bar.
2. Ear status band (32), empty unless the route needs saying (13.6).
3. Feed: from 8 under the ear band to 16 above the bar, in a soft-edge scroll area (13.24). The newest chunk rests on the rest line (section 7).
4. Bottom bar.

**Turn layout** (owner, 2026-12-07; `docs/design/calm-transcript.md` sections 3, 10, 11 and 12):
- **One size**, in the hand and on the table (10.16). No automatic size change; the system Text Size setting scales it.
- A turn is a run of **chunks** (13.23): one sentence, or one clause of a long one, at most 20 ems of Chinese. Chunks are 28 apart, turns 56, every turn on the 20 pt edge.
- **Which line leads** (owner: "their phrases should turn out english for me and then chinese as secondary, my phrases should turn out chinese for them and english as secondary"):
  - Roommate chunk: English (`en.lead` 28/35 semibold, `ink`), 4, the Chinese they said (`zh.said` 24/34 regular, `inkSecondary`, the spotlight in `accent` semibold), and in the chunk holding the spotlight, after a pause, its gloss 4 under the Chinese.
  - Owner chunk: the Chinese Ting said for them (`zh.live` 34/46 semibold, `ink`), 4, the English they said (`en.said` 20/26 regular, `inkSecondary`). Tapping a word in it opens the word sheet (how to say what they said). It never has a spotlight.
  - The side is decided at a turn's first chunk: by language today (Chinese speech is a roommate's), by speaker once recognition exists. The hierarchy never changes with how much the owner knows (the 80% step is removed).
- **Nothing shown moves.** A chunk opens with its translation (the lead) only, whose words resolve one at a time into empty space; what was said resolves under it once the chunk has closed; then the next chunk opens. The column moves only at that opening (13.23, `docs/MOTION.md` "How text arrives").
- A **speaker line** (15/20 semibold, `inkTertiary`, 6 above) on a roommate's first turn, on every change of speaker once two or more roommates have spoken, and on a roommate's turn in English once speaker recognition exists: the name, and the 12-hour time only at a conversation's start or after 5 minutes of quiet ("Lin · 9:40 PM"). Never for the owner. Tapping a name renames the speaker in place.
- **Not-yet-final text** is `inkTertiary` on either line.
- **Two tones (focus transcript).** While someone speaks, the chunk being said is in the being-said tones (lead `ink`, secondary `inkSecondary`) and every earlier chunk is one step down. At a pause, the last roommate turn and what follows it come to full tone. While the owner scrolls, everything is at full tone; it settles back after "Latest", or 3 s after the owner lets go with the newest chunk on screen, and never while they are reading further back (`calm-transcript.md` 10.8). Taps and holds work on said text directly. When two people talk at once, both open chunks are in focus (11.8).
- **Placement and the advance** (`calm-transcript.md` 12.4, 12.5). A new chunk's top opens on the rest line (272 above the area's bottom). If an earlier chunk's English is still being read, it opens lower, never below 116 above the bottom. The column moves once per chunk: one 280 ms scroll on `glide`, older text leaving into the soft top edge, never while a word is resolving. It never crawls. (Two alternatives are recorded for the owner: the same step softened, and no travel at all, the column defocusing while it is moved.)
- **Acknowledgements** from the other side while someone talks are one quiet line between the speaker's chunks and never a new turn; their translation is not voiced once the line is decided a reaction, except a reaction in the speaker's own language, which shares that speaker's translation stream and may be heard (11.11).
- **Quick view:** the ⋯ menu's top row turns Spelling, Marks and Said on or off (`calm-transcript.md` 14).

**States:**

| State | File | What changes |
|---|---|---|
| Listening, nothing yet | `live-01-listening-empty` | "Listening" in `en.translation` `inkQuiet`, centred in the feed: on the centre line and at the centre of the space between the ear band and the bar (section 7). It goes when the first line arrives. Meter dots. The Learn count shows (no conversation yet) |
| Connecting (first) | `live-02-connecting` | Control: spinner + "Connecting". Empty feed |
| Someone speaking | `live-03-speaking` | Bars follow the level. The chunk being said: its Chinese arriving (not-yet-final tail `inkTertiary`) with its English line still reserved above it. The chunks before it are in the said tones. Older text dissolves into the soft top edge. No Learn count |
| Route just changed | `live-04-both-ears` | The ear row shows for 4 s after the AirPod connects (English lit while it plays). A few practising words dotted |
| A pause | `live-14-pause` | 1.5 s after Lin's paragraph: the whole turn comes to full tone and the spotlight's gloss arrives under its chunk's Chinese |
| Holding a word | `live-15-hold-word` | 过期 held: its line opens a 64 pt band under its chunk's English; the peek shows "gwoh-chee" with pitch lines (marigold, it is New) and "expire". The lines above moved up; nothing below moved |
| Quick back-and-forth | `live-18-back-and-forth` | Short turns, one chunk each, alternating big English (Lin) and big Chinese (the owner); each new chunk takes the focus and the one before takes the said tone |
| Short conversation | `live-19-short` | Everything fits: it starts at the top of the area, no edge is soft. The speaker line carries the time (conversation start) |
| Just returned to live | `live-20-returned` | The newest chunk on the rest line, the rest in the said tone, the top edge soft |
| Intermediate learner, same pause | `live-17-intermediate` | The same layout (the hierarchy no longer steps); a different spotlight and a few practising words dotted |
| Reconnecting | `live-05-reconnecting` | Control: the waiting wave + "Reconnecting". The transcript stays. Warning haptic once |
| Paused | `live-06-paused` | Outlined control, radius 20, mic.slash + "Paused". The Learn count returns |
| No key (demo) | `live-07-demo-no-key` | Ear row becomes "Demo conversation" (`en.meta`, `inkTertiary`). A built-in conversation replays. Control becomes "Add your key" (key icon), which opens Settings › Gemini key. No badge |
| Split not possible | `live-08-route-problem` | Ear row: "Both ears hear both languages". Above the bar, 8 above it, one centred block on the listen control's axis: the error triangle (18, `error`) and "Mono Audio is on, so the ears can't be split." (`en.secondary`, `ink`) centred as one line, then the text button "Fix" centred under it, which opens iOS Settings. The transcript stays left-aligned and ends 16 above the block. Translation continues. Other causes use the same block with their own text: "AirPods aren't connected." / "Connect"; "This output can't play stereo." / no action (the block is then the message line alone) |
| Microphone needed | `live-09-mic-permission` | Feed replaced by one centred block: the title "Ting can't hear the room" and, 6 under it, "Microphone access is off for Ting." Both centre-aligned, the block centred in the space between the status bar and the bar. The bottom bar stays where it always is; its control becomes "Allow microphone" (or "Open Settings" once iOS has refused), on the same centre line |
| Reply suggestion | `live-10-suggestion` | After a roommate's question ends and 1.5 s of silence pass, a suggestion is added at the feed's end (section 14.4) |
| More menu open | `live-11-menu-open` | ⋯ shows its pressed circle. Menu: the quick view row (at its defaults), then the route ("AirPod and iPhone"), Search, Phrases, History, Settings |
| Reading aid: Both | `live-13-reading-aid-both` | The held word's peek: respelling with pitch lines, pinyin beside it in `inkTertiary`, then the meaning. Same 64 pt band |
| Owner scrolled back | `live-12-scrolled-back` | Following stops and every chunk is at full ink; both edges are soft. "Latest" text button (arrow.down) centred 8 above the bar, outside the scroll area, crisp |
| Both languages: words of the other script | `live-21-code-switch` | "明天去 Costco，要带什么吗？", "Can you get me some 酱油?", "我用 app 下单": a Latin run at its line's size with thin spaces; a Han word in the owner's English |
| A roommate speaks English, today / with speaker recognition | `live-22`, `live-23` | Today it is placed on the owner's side (Chinese leads). With recognition it is Lin's turn: her English leads, the Chinese under it, no spotlight |
| The owner speaks Chinese, today / with speaker recognition | `live-24`, `live-25` | Today it is placed on a roommate's side (English leads; a spotlight may fall on their own word). With recognition it is the owner's turn: their Chinese leads, the English under it is the check |
| A switch part-way through a turn | `live-26-switch-mid-turn` | Nothing in the layout changes: the lead is by side |
| Two people at once | `live-27-overlap` | Each chunk whole and in one language, in the order they began, both in focus |
| Another app on this iPhone plays sound | `live-28-background-audio` | Ear row "Paused while another app plays sound"; the paused control; resumes by itself |
| Acknowledgements | `live-para-14-ack`, `live-29-ack-roommate`, `live-30-ack-grows`, `live-31-short-answer` | One quiet line between the speaker's chunks; when "yeah" becomes a reply, the turn opens under it; a short answer to a question is a turn |
| A whole paragraph | `live-para-01` … `live-para-11` | 42 s of Lin talking, every 4 s and the pause; measured in `calm-transcript.md` 12.3 |
| Reading back during a paragraph | `live-para-12-reading-back` | Everything at full tone; nothing the owner reads moves; "4 new" in place of "Latest" |
| The owner's own paragraph | `live-para-13-owner` | Chinese leads, arriving about 2 s behind each English chunk into its reserved line |
| Long sentences | `live-para-15`, `-16`, `-17` | No punctuation (the 20-em cap), six clauses, numbers and names |
| Quick view | `live-32` … `live-35` | The ⋯ menu's toggle row with mixed states; Spelling on; Marks off; Said off |
| Holding and pressing | `touch-01` … `touch-10` | The band at the top line, the last line, both edges and on the owner's lead; pressed word, English, sound pair, menu row, grade bar |

### 14.3 Word sheet

[`sheet-01-word`, `sheet-02-word-saved`; from Search: `search-08-word-sheet`, `search-09-phrase-saved`]

**Major thing:** the word. **Primary:** Save.

The same sheet opens from a transcript word, a Search result, a phrase row and a word in the sheet's own sentence. Opened from Live or History, the feed scrolls with the sheet's rise so the tapped line sits above the sheet, and the owner sees the word change when it is saved.

Sheet content, top to bottom:
1. Handle zone 48.
2. Row: the word (`zh.word`, `ink`; a phrase or sentence uses `zh.live` and wraps), then the sound pair (13.19) at the end, on the word's centre line. Play uses the roommate's own clip of this word when it was heard at home, cut from the saved clip; otherwise synthesised speech.
   Next line, 4 under it: the respelling, large (`readingAid.inline`, `inkSecondary`) with large pitch lines (13.22), then 12, then pinyin as quiet secondary text (`readingAid.inlineSecond`, `inkTertiary`). They wrap onto two lines if they don't fit. In Pinyin mode the large line is pinyin and the respelling is quiet. In None mode both still show here: the sheet is where the owner asks how a word sounds.
3. 16 gap, then the meaning in this sentence (`en.meaning`, `ink`).
4. The literal meaning, only when it differs: `literally “red-cooked meat”` (`en.secondary`, `inkTertiary`).
5. 28 gap, then the source, only when the owner heard it at home: speaker and time (`en.meta`, `inkTertiary`); the sentence (`zh.row`, `inkSecondary`, with this word in `ink` and a 2 pt solid underline); the sentence's English (`en.secondary`, `inkTranslation`). Each word in that sentence is tappable and retargets the sheet. A word from Search that was never heard has no source section.
6. 32 gap, then the actions row: the "Mark known" text button (`inkSecondary`), 16, and the Save pill filling the rest. For a phrase or sentence there is no "Mark known" (Known is a word state) and Save fills the row. Saving a phrase adds it to Phrases.

**Saved:**
- The pill morphs to the outlined toggle "✓ Saved".
- A success haptic plays.
- The word behind the scrim takes its Practising underline at once, so the change is visible through the scrim.
- Tapping Saved again removes the card (selection haptic).

"Mark known" closes the sheet and plays a selection haptic; the word turns plain `ink` in place. No toast.

When the content is taller than the sheet's maximum, the sheet scrolls and the actions row stays pinned to the bottom.

### 14.4 Reply suggestion

[`live-10-suggestion`]

- Shown only after a roommate's question to the owner and 1.5 s of silence; removed when anyone speaks.
- First row (48 tall): a lightbulb icon (15, `inkTertiary`) at the start and the sound pair (13.19, `inkSecondary`) at the end, pulled to the 20 pt edge. No label text: the owner removed "You could say" (2026-12-06). Screen-reader label: "Suggested reply". The sound pair plays in the owner's ear only.
- The Chinese at `zh.suggestion` (24/32) in `inkSecondary`, plain and evenly spaced.
- Under it, how to say it as one respelled line (`soundLine` 17/22, `inkTertiary`, pitch lines over each syllable, words separated by a space). It is the moment the owner is about to speak, so the aid shows; on its own line, it cannot spread the characters. Superseded: an aid over each word, which pushed the Chinese into clumps.
- The English (17/23, `inkTertiary`).
- It is quieter than every transcript line by size and tone. Its words open the word sheet like transcript words.

### 14.5 Learn

**Queue** [`learn-01-queue`]
- Header "Learn" with a trailing `magnifyingglass` that opens Search (14.11). The header keeps it in every Learn state.
- Today's due items as a typographic wall: `zh.wall`, 24 column gap, 4 row gap. Ink steps every four items (`ink`, `inkSecondary`, `inkTranslation`, `inkTertiary`), so the screen fades toward the end of the queue without a gradient.
- Superseded: the line "15 words and 3 phrases from this week" under the wall; the wall and "Review 18" already say it.
- Primary: "Review 18".

**Nothing due** [`learn-02-empty`]
- A centred screen (section 7): the header title "Learn" is centred; "Nothing due" (`en.title`) and, 6 under it, "Next review on Tuesday, 9 words" are one block, centred in the space between the header and the pill.
- Primary: "Practise speaking" (mic icon), which starts a speaking-only session from recent phrases.

**Session top row** (all cards): back, the progress bar and "4 of 18". Leaving keeps the grades already given.

**Listening card** [`learn-03-listen-card`, `learn-04-listen-revealed`]
- Front:
  - A centred block (section 7): the large sound pair (13.19: play the roommate's own clip, play it at 0.75×) and "Lin, Tuesday" 14 under the glyphs. The block is centred in the space between the session top row and the pill; the pair's spare hit height hangs past it. The clip autoplays once when the card appears. (This replaces the 96 outlined circle and the "Slower" text button, so play looks the same here as everywhere else.)
  - Primary: "Show".
- Revealed:
  - Speaker and day, the sentence in `zh.live` (plain, with the card's word as its spotlight), the English, and the card word's gloss line (section 5).
  - The sound pair (13.19), 20 under the English, pulled to the 20 pt edge.
  - The bar becomes four equal cells: Again, Hard, Good, Easy. Only Good is the filled `primary` pill; the others are text. A selection haptic plays on grade, and the next card slides in with the native-feeling `defaultSpatial` horizontal move. (Reduce Motion: cross-fade.)

**Speaking card** [`learn-05-speak-card`, `learn-06-speak-recording`, `learn-07-speak-result`]
- Prompt: "Lin asked" (`en.meta`), their line (`zh.row`, `inkSecondary`) and its English (`en.secondary`, `inkTertiary`).
- The reply: syllable columns 52 wide, each with:
  - a tone contour (40 × 22)
  - the reading aid (`readingAid.syllable`, `inkSecondary`): the respelling by default
  - the glyph (`zh.live`)
  - an 18 reserved line for "you: née" (what the owner said, in the same reading aid)
- Then the English (`en.translation`).
- The respelling over each syllable carries large pitch lines (13.22) while the card is ready. Once recording starts the 40 × 22 contours take their place.
- 16 under the English, the sound pair (13.19), pulled to the 20 pt edge. It plays a reference: Lin's own clip if one exists, otherwise synthesis. It is disabled (`inkDisabled`) while recording and comes back with the result.
- Ready: the primary is a 96 `primary` microphone circle at the bottom centre, alone in the bar.
- Recording: the circle morphs to radius 28 with stop.fill (`listenMorph`). The owner's pitch trace draws live, a solid 2 pt `ink` stroke over each syllable's target contour, a 6 pt band in `track`. While the attempt has borrowed the microphone from live listening, the summary line reads "Listening paused" (`inkTertiary`); it goes when the attempt ends. [`learn-06` fixture `speakRecording`, drawn as when Live was listening.]
- Result:
  - Each contour shows the target (a 6 pt band in `track`, the quieter of the two) with yours (a 2 pt `ink` stroke) drawn over it on the same centre line, every syllable alike: where they agree the stroke runs inside the band and the band shows either side of it; where they part the stroke leaves the band (round 5: a dotted `inkQuiet` target vanished under the stroke wherever the two met). No legend. [`learn-07-speak-result-weak` both appearances, re-shot round 5.] A syllable clearly a different tone shows "you" and the tone heard under it. One Ting could not tell, or matched only on weak evidence, carries no word: its pitch drawn over its target is the whole answer (round 4: on real conversation only about 7 % of right attempts are strong matches, so a word there would say "couldn't tell" to most right attempts).
  - One line of summary, on strong evidence only: every tone a strong match ("4 of 4 tones sounded right.", "That tone sounded right.") or a tone clearly different ("3 of 4 tones sounded right. 你 dips, then rises."; beside a syllable it could not tell, only the fix: "吃 stays high and level."). Known information first, new last (GD S3). On weak evidence (a weak match or an unclear syllable, and nothing clearly different) there is no sentence: the drawn pitches and the grade bar. A weak match still counts with the right ones for Hard against Again. [`learn-07` fixtures `speakResultWeak` (weak evidence only) and `speakResultUnclear` (one unclear, one different), both appearances, round 4.]
  - The bar holds retry (icon) and "Next" (primary) when Ting can grade the attempt: a tone clearly different (Hard or Again by how many were right), or every tone a strong match (Good). Otherwise the grade bar takes Next's place and the owner grades, as on a card without a recorder: an unclear syllable, the wrong number of syllables, nothing heard, or a match on weak evidence. **Strong match:** the recogniser's confidence (reliability × the expected tone's probability) at least 0.3 (`SURE_MATCH`, `src/screens/learn/tone.ts`). The recogniser says "match" from a probability of 0.10, which is right for "sounded right" but too weak for Good. Chosen by replaying the recogniser's verdict rule over its own probe runs (`tools/tone-probe/.build/tone-probe batch` on each set's `manifest.tsv`; a wrong attempt asks one full-tone syllable as each other tone). What it catches, attempts with one wrong tone graded Good automatically, every match accepted → at 0.3: synthetic voices (1,039 attempts) 68.1 % → 4.3 %; real conversation, ASCEND (424) 78.3 % → 2.0 %; read words, Lingua Libre (6) 59.3 % → 3.7 %. What it costs, right attempts still graded Good without the owner: 98.3 % → 76.2 % (synthetic), 75.2 % → 6.8 % (conversation), 100 % → 83.3 % (read words); the rest are one tap on the grade bar instead of one on Next. At 0.2 the synthetic set would keep 87.1 % of right attempts and pass 9.0 % of wrong ones.
  - A recording that cannot run or stops early (the system refuses the start, microphone access is off, an interruption, live listening takes the microphone) ends the attempt at once as an unclear result: every syllable judged unclear (its target drawn, no voice), named once by the reason in the summary line, not under each syllable ("Microphone access is off. Turn it on in Settings." or "Recording stopped."). The bar then holds "Try again" as the primary pill (128 wide) and the grade bar beside it, quiet: no filled cell, labels in `inkSecondary`. The microphone lent by live listening goes back once, when the attempt ends. [`learn-07` fixtures `speakResultFailed`, `speakResultCount`.]
  - Success haptic when all tones match. No red or green; no score animation.

**Session end** [`learn-08-done`]
- A centred screen (section 7). One block, centred in the space between the status bar and the pill:
  - Title "You know 4 more words".
  - 40 under it, the words that became Known this session in a two-column grid (20 column gap, 32 row gap). Each word is a centred stack: its reading aid (`readingAid.ruby`, `inkTertiary`, with small pitch lines), the word (`zh.wall`, `ink`), its meaning (`en.body`, `inkSecondary`). An odd last word sits alone in the centre.
  - 40 under the grid, "14 more reviewed. Next review on Tuesday." (`en.secondary`, `inkTertiary`).
- Primary "Done". With more than 8 words the grid scrolls inside the block and the title stays.
- Success haptic on entry. It assembles in place, nothing moving (MOTION.md "Session end"): the title resolves from blur 12 and opacity 0 (`message`, 500 ms) and its number counts up from 0 (`count`, 900 ms, from 150 ms in, ending exactly on the value); the words and the line under them resolve together from blur 10 and opacity 0 (`wordInOrder`, 500 ms, after 250 ms; no stagger), and the line's number counts up from 250 ms. With Reduce Motion each part is an opacity fade of at most 200 ms and the numbers show their value at once. No confetti, badges or points.

### 14.6 Phrases

[`phrases-01-list`, `phrases-02-empty`]

- Header "Phrases" with search, which opens Search (14.11); saved phrases rank first there.
- Each phrase is a result row (13.20), 24 apart: the Chinese with its reading aid and pitch lines beside it, and the real meaning. `literally “…”` is in the phrase sheet, not the row. The Chinese is plain `ink`: every phrase here is saved, so a mark on each would say nothing.
- Tap opens the phrase in the word sheet layout, with the sound pair, and Save replaced by "Practise", which adds it to the speaking deck.
- Long press: Delete (menu).
- Empty [`phrases-02-empty`]: "No phrases yet" (`en.title`), centred in the space between the header and the bottom safe area; the header title is centred (section 7). Search hides on an empty list.

### 14.7 History

**By day** [`history-01-days`]
- Header "History" with search.
- Groups by day: "Today", "Yesterday", then "Monday, 1 December" (`en.meta`, `inkTertiary`).
- Rows 72 tall:
  - the start time in a 44-wide `en.secondary` `inkTertiary` column
  - the first Chinese line (`zh.row`, one line, ellipsis)
  - "Lin and Speaker 2, 14 min" (`en.secondary`, `inkTranslation`)
- Long press: Delete.

**Conversation** [`history-02-conversation`]
- Header "Today, 9:40 PM" with ⋯: the quick view row (the same three choices as Live, `history-05`), then Rename and Delete.
- The same turn layout, size and marks as Live, read from the top, with no bar and no recession, and the soft edge (13.24) at the top and the bottom wherever turns run past them: the lead and secondary lines, the spotlights and their gloss lines as they appeared (every spotlight of a long turn keeps its gloss here). The one size is kept rather than a denser reading size: the owner's reason for it ("less things on the screen") is about reading, one transcript look everywhere is the rule, and History's own search finds lines.
- Tapping a word opens the word sheet; holding one shows its peek; tapping the English opens the sentence with its clip and "Save phrase".

**Search** [`history-03-search`]
- The field replaces the header (magnifier 20, focused hairline) with "Cancel".
- Results: lines grouped newest first, with no count above them. Each line shows:
  - day and time
  - the sentence (`zh.row`), the match in `ink` with a 2 pt solid underline and the rest `inkSecondary`
  - the English
- It matches Chinese, pinyin without tones, and English.

**Empty** [`history-04-empty`]: "No conversations yet" (`en.title`), centred in the space between the header and the bottom safe area; the header title is centred (section 7).

### 14.8 Settings

**Main** [`settings-01-main`]
Groups 24 apart, with no group titles:
1. Gemini key: "•••• 7Qx" ›; Speakers: "3" ›
2. Audio: "Automatic", or where English and 中文 play ("AirPod, iPhone", "AirPods, off") ›; Your ear: Left / Right (segmented). Audio is always there (a language can be silenced with no AirPods at all); Your ear shows once two AirPods have been in use with Ting, or while Audio is set by hand (`settings-01-main` shows the owner's one-AirPod case).
3. Words you know: "HSK 2" ›; Spelling: "Sound it out" ›
4. Data and privacy: "214 MB" ›; Latency: "0.62 s behind" ›

**Audio** [`output-visual/b-language-rows/06-settings-page`]: the Audio panel (13.25) on a page, "Audio" as the title and Automatic at the header's end. Superseded (2026-12-16): the list of output modes with a sentence under each, and the engine's "why Automatic picked this" sentence under it.

**Gemini key** [`settings-02-key`, shown with the rejected error]
- Field label "API key". Masked value with the first 8 and last 3 characters shown, and an eye toggle.
- "Stored only on this iPhone." (the one privacy boundary).
- "Get a key" text button, which opens Google AI Studio.
- Primary "Paste key" reads the clipboard, validates with one request (spinner + "Checking") and saves.
- Error: "Google rejected this key. Paste a new one."
- Other errors: "No internet. The key is saved and will be checked when you're online." and "The clipboard has no key."

**Spelling** (was Reading aid) [`settings-07-reading-aid`]
- Three options: Sound it out (default), Pinyin, Both. Each shows how 谢谢 would read, in `inkQuiet` at the trailing edge ("sheeyeh-sheeyeh" with its pitch line, "xièxie", "sheeyeh-sheeyeh / xièxie").
- It chooses the spelling used wherever an aid appears (peek, gloss, the quick view's spelling line, suggestion, sheet, rows, cards), not whether aids appear: the app decides that, and the owner's one switch for it is the quick view (⋯ › Spelling, `calm-transcript.md` 14). Superseded: "None" (a stored `none` reads as Sound it out).
- Selected: `ink`, medium, with a check. Nothing on Live re-lays out when it changes, because the transcript holds no aid.

**Speakers** [`settings-03-speakers`]
- Rows: the name and "Heard today" or "Heard Sunday". Tap edits the name in place.
- Long press offers "Merge with…" and "Forget".

**Words you know** [`settings-04-hsk`]
- None, then HSK 1–6, each with its word count in `inkQuiet`.
- Selected: `ink`, medium, with a check. Choosing marks those words Known.

**Data and privacy** [`settings-05-data`]
- Saved clips with size, then "Delete clips". Conversations with count, then "Delete all conversations". Each deletion asks in a sheet first.
- The boundary line "History, clips and your key are kept on this iPhone. Google receives the audio while Ting listens, and the text of conversations and searches for translations, meanings and replies. On a key without billing, Google may use it to improve its products, and reviewers may read it." The last sentence is Google's Gemini API Additional Terms (effective 23 March 2026, "Unpaid Services": content submitted on unpaid quota is used to improve Google's products and may be read by human reviewers; the API is paid only through a Cloud project with active billing). While speaker recognition runs, the line goes on: "Voices Ting learns are kept on this iPhone as numbers and never sent." (Both as in `src/screens/settings/DataScreen.tsx`, which is the source.)
- After a delete, the snackbar "Clips deleted" offers Undo; files are removed 6 s later.

**Latency** [`settings-06-latency`]
- `en.display` figure, "behind the speaker, last 10 minutes".
- Three stage rows with values in fixed-width frames, updated live while listening.

**Delete confirmation sheet** [`settings-08-delete-confirm`], built from the sheet component. A centred composition (section 7), like every confirm sheet:
- After the handle zone, 24, then one centred block: the title "Delete all conversations?" (`en.title`) and, 8 under it, "41 conversations and their clips will be deleted. This can't be undone." (`en.secondary`, `inkTertiary`), both centre-aligned. Then 24 to the actions, so the block sits at the centre of the space between the handle zone and the actions.
- Actions row: "Cancel" text button and a "Delete" pill as equal halves with 8 between them, so the pair sits on the centre line. The Delete pill uses `error` as its fill with `onPrimary` text. This is the only place `error` fills anything, because the action is destructive and must win the eye.

### 14.9 First run

[`first-01-key`, `first-02-key-checking`, `first-03-mic`, `first-04-ear`]

Shown once, before Live. No step numbers. Each step is one question and a centred composition (section 7): the title and its supporting elements are centre-aligned, and the block is centred in the space between the status bar and the pill (or the bottom safe area on the ear step, which has no pill).

1. **Key**:
   - Title "Paste your Gemini key". 28 under it, the field with the placeholder "API key" (the one obvious input), full content width, placeholder and value centred. 10 under it, "Stored only on this iPhone." centred.
   - 20 under that, the text buttons "Get a key" (`ink`) and "Try the demo" (`inkSecondary`) as one centred group, 32 apart; the demo opens Live in the demo state.
   - Primary "Paste key", then "Checking" with a spinner, then the next screen. While checking [`first-02-key-checking`], the two text buttons stay in place in `inkDisabled`, so the block does not move. Errors as in Settings, centred under the field.
2. **Microphone**: title "Allow the microphone". Primary "Allow", which shows the iOS prompt. If it is refused, Live opens in the microphone-needed state.
3. **Ear**:
   - Title "Which ear is yours?" Two 176-tall targets side by side as equal halves, each a 64 airpod symbol with "Left" or "Right" (`en.title`) 16 under it. The visible gap from the title to the symbols is 40; the targets' extra height hangs past the centred block.
   - Tapping one saves it, plays a selection haptic and opens Live listening. No primary pill: the choice is the action.

### 14.10 Copy rules

- Sentence case. Plain verbs. No "please", "sorry" or exclamation marks.
- Errors say what happened and the fix.
- Times are on the 12-hour clock with AM/PM ("9:40 PM", "8:12 AM", no leading zero, never seconds), whatever the phone's locale says (owner, 2026-12-07: "also use 12 hour clock"). One formatter everywhere. Days are named ("Tuesday"), never "in 2 days".
- Durations: "14 min". Sizes: "214 MB". Counts use commas from 1,000.

### 14.11 Search

[`search-01-recent` … `search-09-phrase-saved`]

Owner, 2026-12-07: "Also I want the app to have a feature to search for words / phrases and save them / see their transliteration / play thier sound outloud (both normally or slowly)".

**Major thing:** the results for one query. **Primary:** none on the list; opening a result gives the word sheet, whose primary is Save. Search is reached from Live's ⋯ menu, the Learn header and the Phrases header (14.1). It pushes like any screen; "Cancel" and the edge swipe go back.

Layout, top to bottom:
1. Status bar.
2. The search field row (13.21) in place of the header. It opens focused with the keyboard up.
3. Results from 16 under the field row, as result rows (13.20), to the keyboard's top edge or, with the keyboard down, to the bottom safe area. They scroll; scrolling dismisses the keyboard.

What one query finds, merged into one list in this order:
1. Words and phrases the owner has heard at home or saved, best match first.
2. Dictionary words (CC-CEDICT, offline), by how common they are.
3. When the query is an English phrase or sentence that is not a dictionary entry, one translated result at the top instead (Gemini; it needs a connection): the Chinese, its reading aid, the real meaning (the owner's own words, cleaned up), `literally “…”` built from the word glosses, and the fact "Translated". The words it is made of follow as ordinary rows.

Matching: English against glosses; Chinese characters against headwords; Latin letters also against pinyin without tones and against sound-it-out spellings, so typing what you heard ("sheeyeh") finds 谢谢, 鞋, 写 and 谢, and the pitch lines tell them apart. Results update on every keystroke from the offline dictionary; the translated result arrives when typing pauses for 400 ms.

**States:**

| State | File | What shows |
|---|---|---|
| Empty | `search-01-recent` | The focused field with its placeholder and the keyboard. Recent searches as plain rows (56): `clock.arrow.circlepath` 18 `inkQuiet`, 14, the query in `en.body` `inkSecondary`. Up to 8, newest first; tapping one runs it; long press offers Remove. With no recent searches, the field and keyboard alone |
| English | `search-02-english` | "fridge": 冰箱 (heard at home, so it comes first and says so), 冰柜, 冷藏. Keyboard up |
| Chinese characters | `search-03-chinese` | "牛奶" after the search key: 牛奶 saved (dotted underline) first, then 奶, 奶茶 ("Heard from Lin, Sunday") and dictionary words, all plain ink. No accent in results |
| How it sounds | `search-04-sound` | "sheeyeh": 谢谢, 鞋, 写, 谢, all plain ink. Same spelling, different pitch lines. Pinyin with or without tones ("xie", "xiè") finds the same |
| A sentence | `search-05-sentence` | "where is the charger": the translated result first, then 充电器, 在, 哪里 |
| No match | `search-06-no-result` | "No match for “qwzx”" (`en.title`), centred between the field row and the keyboard (section 7) |
| Offline | `search-07-offline` | Dictionary results as usual. In place of the translated result, one line: `wifi.slash` 18 `inkTertiary` and "Translating a sentence needs a connection." (`en.secondary`, `inkSecondary`). It is a blocked reason, not an error, so no `error` colour. It goes when the connection returns and the result arrives |
| Result opened | `search-08-word-sheet` | The word sheet (14.3) over the results, keyboard down. 冰箱 was heard at home, so the sheet shows Speaker 2's sentence and the sound pair plays Speaker 2's clip first |
| Sentence saved | `search-09-phrase-saved` | The translated sentence in the word sheet: `zh.live`, the sound pair (synthesised speech), the respelling with pitch lines and quiet pinyin, the meaning and literal meaning, no source, no "Mark known". Saved: the outlined "✓ Saved" toggle; the phrase is now in Phrases |

Saving from Search behaves as in the word sheet (success haptic; tapping Saved again removes it). A saved result takes its dots in the list at once, so the list tells the owner what is already saved; where a word was heard is its fact line.

---

## 15. Material values: checked or not

| Value | Status |
|---|---|
| Spring stiffness and damping, Expressive and Standard (12 values) | Checked: androidx `ExpressiveMotionTokens.kt`, `StandardMotionTokens.kt` |
| Spring-to-duration mapping (150–750 ms) | M3 page text (`motion-overview/specs`) |
| Type scale used (Display L/S, Headline M/S, Title L/M, Body L/M/S, Label L/M) | Checked: `TypeScaleTokens.kt` |
| Corner scale | Checked: `ShapeTokens.kt` |
| Button S/M/L height, padding, icon size, pressed and selected shapes | Checked: `ButtonSmallTokens`, `ButtonMediumTokens`, `ButtonLargeTokens` |
| Icon button M 56 / icon 24 / widths 48–56–72 | Checked: `IconButtonMediumTokens.kt` |
| Switch 52 × 32, outline 2, handle 16 / 24 / 28 | Checked: `SwitchTokens.kt` |
| Sheet top radius 28, handle 32 × 4 | Checked: `SheetBottomTokens.kt`, `ShapeTokens.kt` |
| Snackbar 48 / 68, radius 4 (Ting uses 16) | Checked: `SnackbarTokens.kt` |
| Dark tone assignments | Checked: `ColorDarkTokens.kt` |
| Elevation levels 0/1/3/6/8/12 | Checked: `ElevationTokens.kt` (Ting draws none) |
| Text field indicator 1 / 2 | Checked: `FilledTextFieldTokens.kt` |
| Medium FAB 80 / 28 / radius 20 | Checked: `FabMediumTokens.kt` (not used) |
| State layer opacities 8 / 10 / 10 / 16 / 38 | M3 page text only. `StateTokens.kt` is not at that path (404) |
| Toolbar 64, sheet handle zone 48, field 56, menu row 48, progress 4 + stop 4 | M3 page text |
| Progress gap 4 | Unverified (digest marked it "token, not in capture") |
| Emphasized type weights | Unverified, and not used |

---

## 16. Risks and open items

1. **Accessibility labels, haptics, Dynamic Type and Reduce Motion are missing from NitroUI 0.4.0; the app adds them.** Labels, traits, live regions and actions: the renderer patch and MotionKit (section 3). Haptics and the system text size: the app-local Platform module. Reduce Motion: MotionKit. What is still open is listed in `docs/ui-kit.md` ("Accessibility", "Text size"): text in `TextInput` keeps the system's own size (NitroUI 0.4.0 has no font prop on it), and pitch lines and icons keep their drawn sizes.
2. **Han glyph forms.** The system fallback should give PingFang SC on an English-language iPhone. Verify on the device. If Japanese forms appear (for example 誤 rendered in its Japanese shape), bundle Noto Sans SC.
3. **Small word targets.** A roommate's Chinese is 24 pt (the line they learn from, under the English lead), so a single-character word is 24 pt wide; with the line box extended 5 above and below it is 44 tall, but still under 44 wide. The recovery is the hold-and-slide peek (feedback before anything opens) and the sheet's tappable sentence. Watch real mis-tap rates; if they are high, the first fix is a larger hit slop on the tap recognizer, not larger text.
9. **Table detection is no longer needed.** There is one transcript size (owner, 2026-12-07), so the lying-flat signal is not used for size.
10. **The spotlight needs the learning core.** Choosing the spotlight (section 5, one on screen at a time in a long turn) is learning-core work; `docs/design/calm-transcript.md` sections 7, 11.12 and 12.10 list the inputs. The 80% reading-stage measure is no longer read by the UI.
4. **The engine contract the UI expects:**
   - `connecting | listening | paused | reconnecting | blocked(reason)`
   - input level 0–1 at display rate
   - per-ear output activity
   - route status `split | mono | notStereo | noAirPods`
   - partial and final word runs with stable ids

   `docs/live-engine.md` did not exist when this was written; reconcile when it lands.
5. **The word-state thresholds** (when New becomes Heard) belong to the learning core. `docs/learning-core.md` did not exist yet.
6. **The repo's `src/assets/logo.svg` is orange (#ff5a0b).** It is not used by this system, and it conflicts with the one-accent rule if shown. The app mark, if one is needed, is `ink`.
7. **`src/theme/tokens.ts` lags the calm transcript.** `zh.live` is still 32 / 40, `readingAid.band` still reserves a band over every line, `wordMark` still colours New and Heard, and the hand/table sizes, gloss styles and peek band have no tokens. `docs/design/mockups/build.mjs` defines them (`CALM`, `PEEK_BAND`) until the tokens catch up; the exact token list is in `docs/design/calm-transcript.md` section 7. `docs/learning-core.md` also still shows accented respellings ("shyèh-shyeh"); `src/core/respell.ts` already produces plain letters ("sheeyeh-sheeyeh"), and the mockups use it.
8. **Search needs a sound-to-word index.** Matching sound-it-out spellings ("sheeyeh" → 谢谢, 鞋, 写, 谢) needs the dictionary indexed by toneless respelling as well as by pinyin. The respelling table is one-to-one with pinyin syllables (`docs/learning-core.md`), so the index can be built from the pinyin index.
