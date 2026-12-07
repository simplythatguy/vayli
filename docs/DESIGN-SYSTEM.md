# Ting design system

Ting is an iPhone app for one person who lives with Chinese-speaking roommates. It interprets the room into two AirPods and teaches Chinese from what it heard. The look is true black with white. One accent, marigold, marks the words the owner has not learned yet.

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

1. **The transcript is the product.** The live screen is one major thing: the Chinese and English text. Everything else is smaller and quieter, or one step away. (MUI 1, 7; GD P3 "the content is the interface"; X tactic 7: one or two hero moments only.)
2. **Report the real state.** The listening control, the ear indicators and every connection state come from the native engine's actual state and actual input level, never from a button's toggle. (GD P1, the Three Mile Island lesson; GD L6.)
3. **Text never moves under the reader.** Words keep their place from the moment they appear. Partial text only changes colour when it becomes final. Each word's box is sized once, including room for its reading aid, and never shrinks while its line is on screen. (GD L5; BB rule 8: state changes do not reflow text; owner decision.)
4. **One accent, and it means "new to you".** The screen is black and white. Marigold marks New and Heard words, the reading aid over New words and the review count, because those are what the owner is learning. As the owner learns, the screen gets plainer. (MUI 5; BA rule 5: one desaturated accent on dark; ST tension 2.)
5. **Every state has two cues, one of them not hue.** A greyscale screenshot still tells every word state, selection and control state apart. (F 2.3: "states have two visual indicators"; BB rule 7; CA: selection needs two cues.)
6. **Raised means lighter, never shadowed.** A sheet or menu sits on a lighter grey. The content behind a sheet is dimmed with black, which on a black page dims only the text and never shows a grey fog. (ST elevation: tonal separation by default; BA rule 4; SL: no milky scrims.)
7. **One primary action per screen, and it is the only white fill.** Secondary actions are bare icons or text with full-size hit areas. A grey fill darker than #595959 fails 3:1 on black, so Ting has no grey buttons. (GD P2, F1; CA contrast consequence; SL: only the primary wears button chrome.)
8. **No explanatory text and nothing above a title.** Labels, content, errors, blocked reasons and one privacy boundary are the only text. (MUI 4; SL.)
9. **Latency outranks motion.** New text appears on the first frame it exists, with no entrance animation. Motion only confirms what a touch did. (Owner: "every ms counts"; BA rule 10; GD M1.)
10. **Silence in the ears.** Ting never plays its own sounds into the AirPods during live translation. The ears carry translation only. (Coordinator decision; GD V1, SH1.)
11. **Platform-native where it is the same job.** The app uses the system type (SF Pro and PingFang SC), SF Symbols, the iOS edge-swipe back and iOS stack transitions. (BA rule 8; ST transitions: "use the platform default"; BB: respect each platform's motion.)

---

## 2. Decisions on the open tensions

| Tension | Decision | Reason |
|---|---|---|
| Navigation: tab bar or live screen with the rest one step away | Live is the root, with no tab bar. A book icon opens Learn; ⋯ opens a menu with Phrases, History and Settings. Other screens push on one stack. | A permanent bar would be a second thing on the one screen that must stay calm, and M3 forbids a nav bar beside a toolbar (CB). |
| Arrangement of the bottom controls | `[Learn 56] [listen control, fills] [⋯ 56]`, 20 from the edges, 12 above the home indicator. | The hero control sits in the thumb's centre, as in the owner's references. The two rare controls sit at the edges (MUI 7). |
| Tap targets for inline words | Every word is a box as tall as the line (reading-aid band 18 + glyph line 40 = 58 pt) and as wide as the larger of its glyphs and its reading aid when the aid shows. Hit areas extend into the gaps, so the whole line is covered. Single-character words can be 38 pt wide; the word sheet's sentence lets the owner retarget a mis-tap with one tap. | It meets 48 pt vertically without spreading the lines further. The horizontal shortfall is recovered inside the sheet rather than by spacing the text out. |
| How a sheet reads as modal on black | The sheet uses the `raised` tone (#1B1B1B) with 28 pt top corners and a drag handle. The page behind is covered with black at 60%, so white text drops to #666666. | The tone change marks the surface. The black cover dims the content without adding grey. |
| Icon set | SF Symbols, loaded through `ImageFactory.loadFromSymbol(name)` (present in the installed renderer). Android uses bundled SVGs of the same names. | Native weight and optical match with SF Pro, nothing to bundle, and the Image API supports it. |
| Reading aid (owner, 2026-12-06: "not the ones that are zhi xi … would be smth like shee shé") | Default **Sound it out**: an English-style respelling from the learning core, plain letters only (谢谢 → "sheeyeh-sheeyeh", 你好 → "nee-how"). Settings › Reading aid: Sound it out / Pinyin / Both / None. Syllables in one word are joined with "-". | Pinyin letters (x, q, zh, c) mislead an English reader. A respelling can be sounded out at a glance. Pinyin stays one tap away. |
| How tone shows in a respelling | A drawn pitch line over each respelled syllable (section 6), never a letter mark. Neutral tone has none. Superseded: tone marks on the respelling (owner, 2026-12-07: "i dont really know accents other than the accent french e like clarte"). | The owner cannot read accent marks. The line costs 7 pt of band height and no width, and it is the same sign the speaking card uses. |
| Reading aid wider than its word | The box is as wide as the wider of glyphs and aid. Glyphs keep their natural start position, and the aid starts at the same edge, so the extra width falls after the word. A narrower aid is centred over the glyphs. The box is sized once, when the word first appears, and never shrinks while its line is on screen. | Characters inside a word never spread. Words keep one left edge at a line start. Adjacent aids can't collide, because boxes never overlap and there are 6 pt between them. Nothing moves when a word becomes New, Known or Saved. |
| Typefaces | System face for everything. Han renders in PingFang SC, Latin, respellings and pinyin in SF Pro. No bundled font. | SF Pro carries every tone mark (ā á ǎ à ǖ). NitroUI's `Text` takes system weights or a bundled file. A full CJK font costs 10–20 MB and adds no clarity. If a device ever renders Japanese glyph forms, bundle Noto Sans SC through `Text.font` (see section 15). |
| Accent hue | Marigold `#E9A23B`. | 9.70:1 on black. 2.17:1 against white, so it stays apart from white in greyscale (it renders as #B0B0B0). It reads as a highlighter on new vocabulary and has no "error" or "link" meaning. It is neither red, blue, nor the acid green and vermilion that generated designs default to. |
| Plain rows or M3 Expressive boxed rows | Plain rows, no dividers, grouped by spacing. | MUI 6 forbids a box per item. M3 itself says repeating lists need no dividers (CA lists). |
| Selected item without a filled box | Selected: white label, medium weight and a check glyph. Unselected: `inkQuiet` #777777 label. | White against #777777 is 4.48:1, which clears M3's 3:1 between selected and unselected. The check gives a second cue that is not colour. |
| Secondary buttons on black | Bare icon or text. Outlined only when the control is a state toggle (paused listen control, saved). | A grey fill below #595959 fails 3:1, and a fill above it would compete with the white primary. |
| Motion scheme | M3 **Standard** for the app. **Expressive fast spatial** only for the listen control's shape change. | Ting is utilitarian and latency-first. M3 says common transitions avoid bouncy springs (X transitions) and recommends one hero moment. |
| Snackbar colour | `raisedHigh` #2A2A2A, not M3's white inverse surface. | A white snackbar would be the brightest object on screen and compete with the primary (CB tension 5). |
| Side margin | 20 pt on every screen (M3 compact uses 16). | Large unboxed type on black needs more air at the edge. 20 is M3's `space250`. |

---

## 3. What NitroUI can and cannot draw

Checked against the docs and `node_modules/nitro-ui-renderer/src/specs`.

| Need | NitroUI 0.4.0 | Ting's approach |
|---|---|---|
| Rich inline text (coloured runs, underline) | `Text` takes one string, one colour, one weight. No spans, no text decoration. | Each Chinese word is its own `View` with two `Text`s (reading aid, glyphs) inside a `flexWrap: 'wrap'` row. The dotted underline is a `View` that clips a bundled dotted-line SVG (`resizeMode: 'center'` inside an `overflow: 'hidden'` view). Fallback: a row of 2 pt dot `View`s. |
| Animation | `view.animate(duration, curve, fn)` and `view.animateSpring(duration, dampingRatio, fn)`. Animatable: opacity, `cornerRadius`, background colour, translation, scale, rotation, frame. | Every motion token is `{ duration, dampingRatio }` or `{ duration, curve }`. |
| Bottom sheet, menu, switch, segmented control, snackbar, progress | None built in. | Built from `View`, `Text`, `Image`, gestures and animations, to the measurements in section 13. |
| Gestures | Tap, pan, long press, `gestureRecognizerShouldBegin`. | Sheet drag = pan. Long-press word = mark known. Press feedback = `LongPressGestureRecognizer` with `minimumPressDuration = 0`. |
| Icons | `Image` loads PNG, JPEG or SVG, `tintColor`, and SF Symbols through `ImageFactory.loadFromSymbol`. | SF Symbols, tinted with the token colour. |
| Fonts | System weights `regular`, `medium`, `semibold`, `bold`, or a bundled `.ttf`/`.otf`. No font features. | Tabular numerals are not available. Changing numbers sit in fixed-width, end-aligned `Text` frames so they never shift layout. |
| Navigation | Native stack, bottom tabs, split, shared elements, Android predictive back. | Native stack, `headerShown: false`; Ting draws its own header row. |
| Safe area, keyboard | `useSafeAreaInsets`, `useKeyboardInset`. | Used on every screen. |
| **Accessibility labels and traits** | **Not exposed.** No label, role or announcement API. | **Gap.** Needs a native extension (`nitro-ui-missing-api` skill). The labels Ting needs are in section 12. |
| **Haptics** | **Not exposed.** | **Gap.** Needs a small app-local Nitro module (`UIImpactFeedbackGenerator`, `UINotificationFeedbackGenerator`). |
| **Dynamic Type, Reduce Motion** | **Not exposed.** | **Gap.** The same module should report `UIContentSizeCategory` and `isReduceMotionEnabled`. Until it exists, the text scale is 1.0 and motion is full. |

---

## 4. Colour

All greys have chroma 0. Each sits at the tone M3 uses for the same role in its dark scheme (checked against androidx `ColorDarkTokens`: surface N6, containers N4/N10/N12/N17/N22, on-surface N90, on-surface-variant NV80, outline NV60, outline-variant NV30). Ting moves the page to tone 0, because its screens are only text and icons, the case M3 says pure black suits (BA dark theme).

| Token | Hex | On #000 | On `raised` #1B1B1B | Use |
|---|---|---|---|---|
| `page` | #000000 | n/a | n/a | Every screen background |
| `raised` | #1B1B1B | 1.20 | n/a | Sheet, menu. Decorative: the edge is never the only cue |
| `raisedHigh` | #2A2A2A | 1.44 | 1.20 | Snackbar, a field or menu that sits on a sheet |
| `scrim` | #000000 at 60% | n/a | n/a | Behind a sheet |
| `ink` | #FFFFFF | 21.00 | 17.22 | Chinese, titles, primary labels, Known and Practising words |
| `inkSecondary` | #C6C6C6 | 12.29 | 10.08 | Meanings, values in rows, the suggestion's Chinese |
| `inkTranslation` | #ABABAB | 9.14 | 7.50 | English under a Chinese line, row second lines |
| `inkTertiary` | #919191 | 6.66 | 5.47 | Speaker names, times, day headers, reading aids outside the transcript, quiet pinyin, partial Chinese |
| `inkQuiet` | #777777 | 4.69 | 3.85 (large text only) | Unselected options, a silent ear, placeholders, the partial tail of a translation. The lowest text tone anywhere |
| `inkDisabled` | #616161 | 3.39 | 2.78 | Disabled labels (exempt from contrast) |
| `outline` | #777777 | 4.69 | 3.85 | Edges of outlined controls, switch off, field hairline (3:1 or more) |
| `track` | #353535 | 1.84 | n/a | Progress track. Paired with a stop dot because it is below 3:1 |
| `primary` / `onPrimary` | #FFFFFF / #000000 | 21.00 | n/a | The one filled control per screen and its glyph |
| `accent` | #E9A23B | 9.70 | 7.95 | New and Heard words, the reading aid over New words, the review count |
| `error` | #FF6B5E | 7.52 | 6.17 | Error icon and error text. Never alone, never in the transcript |
| `pressedOnPage` | white at 10% | n/a | n/a | Pressed state layer on black (M3 press opacity). Always paired with scale |
| `pressedOnPrimary` | black at 10% | n/a | n/a | Pressed state layer on the white primary |

Rules:

- Text on `raised` uses `inkTertiary` or brighter. `inkQuiet` appears on `raised` only at 17 pt or more.
- No gradients, glows, shadows or translucent glass anywhere. (Brief; MUI 5.)
- The accent never fills an area. It appears only as text colour.
- Colour-blind safety: accent and error are never the only cue. In greyscale, accent renders as #B0B0B0 and error as #9B9B9B. Every error has an icon and words. Evidence: `docs/design/mockups/checks/live-04-both-ears-greyscale.png`.

---

## 5. Word marks in the Chinese transcript

| State | Glyph colour | Reading aid above | Underline | Greyscale cue | Meaning |
|---|---|---|---|---|---|
| New | `accent` | yes, in `accent` | none | aid present, glyph grey | Heard fewer than a set number of times (learning core decides) |
| Heard | `accent` | no | none | glyph grey (#B0B0B0) against white | Heard before, not yet practised |
| Practising | `ink` | no | dotted, white | dots | In the review deck |
| Known | `ink` | no | none | plain white | Stable in review, or long-pressed |
| Partial | `inkTertiary` | no | none | darker grey, at the line's end only | Not yet final. Marks arrive when the text is final |

Dotted underline: 2 pt dots, 5 pt pitch, white, in the bottom 2 pt of the glyph line (4 pt below the em box). It covers the word only, never its punctuation.

Greyscale check (`checks/live-04-both-ears-greyscale.png`): all four states stay apart. The weakest pair is Heard against Known (2.17:1 luminance). That is enough side by side in a line, and the reading aid or dots carry the other two states.

Interaction:

- **Tap** a word: opens the word sheet (section 14.3).
- **Long press** (0.5 s): marks the word Known. A selection haptic plays and the glyph changes colour in place. The sheet's "Mark known" offers the same action by tap.
- A state change never changes the word's box. The band above every line is always reserved, and a box that was sized for an aid keeps its width after the aid hides (marked Known, saved) until the line leaves the screen. Nothing moves.
- Word state is a local dictionary lookup, so it is known as soon as the segmenter emits a word, even on partial text. The box is sized then. The colour and the aid itself appear when the text is final.

---

## 6. Typography

The system face throughout: SF Pro for Latin, respellings and pinyin, PingFang SC for Han, using the system fallback. NitroUI weights: regular 400, medium 500, semibold 600. Sizes in pt. Tracking 0 unless stated.

### Chinese (Han)

| Token | Size / line | Weight | Use |
|---|---|---|---|
| `zh.live` | 32 / 40 | regular | Transcript, history transcript, revealed review sentence |
| `zh.word` | 48 / 56 | regular | The word in the word sheet |
| `zh.card` | 56 / 64 | regular | A single word on a review card |
| `zh.wall` | 40 / 52 | regular | Today's queue on Learn, words on the session-end screen |
| `zh.suggestion` | 24 / 32 | regular | Reply suggestion |
| `zh.row` | 22 / 30 | regular | First line of a phrase or conversation row, the sheet's sentence |

Why 32: legibility needs at least 0.6° of visual angle. That is about 26 pt held in the hand and more with the phone on the table (GD L2; BA rule 19 gives 34 pt at 70 cm). At 32 pt a 350 pt line holds 10 characters. Line height is 1.25×, M3's large-text 1.2× raised for the medium (Chinese) language-height category (ST).

### Reading aid (respelling or pinyin)

| Token | Size / line | Use |
|---|---|---|
| `readingAid.ruby` | 14 / 18 | Above a New word in the transcript, in `accent` |
| `readingAid.rubySecond` | 13 / 16 | Pinyin under the respelling in Both mode, `inkTertiary` |
| `readingAid.inline` | 22 / 28 | The respelling under the word in the word sheet, `inkSecondary` |
| `readingAid.inlineSecond` | 15 / 20 | Quiet pinyin beside it in the word sheet, `inkTertiary` |
| `readingAid.syllable` | 17 / 22 | Over each syllable on a speaking card |
| `readingAid.row` | 15 / 20 | Beside the Chinese in a phrase row, `inkTertiary` |

Band reserved above every Chinese transcript line, by mode:

| Mode | Band | Line box |
|---|---|---|
| Sound it out, Pinyin | 18 | 58 |
| Both (respelling over pinyin) | 34 | 74 |
| None | 8 | 48, so word targets stay at least 48 |

The reading aid is never below 13 pt and never set in a light weight. The learning core returns `{ pinyin, respelling, tone }` per syllable.

**Sound-it-out spellings carry no accent marks** (owner, 2026-12-07: "i dont really know accents other than the accent french e like clarte, so i read this as jeyow diz"). They are plain letters a–z with hyphens between syllables, written the way a travel phrasebook spells for an English reader. The UI never adds a tone accent to a respelling.

**Tone is a drawn pitch line, not a letter mark.** Above each respelled syllable sits a small stroke that shows what the voice does: flat high line (tone 1), line rising left to right (tone 2), a dip (tone 3), line falling left to right (tone 4), nothing (neutral). Size: 10 wide × 5 high in the transcript ruby (stroke 1.5, in the aid's own colour), centred over its syllable, 2 above the letters; 16 × 8 on speaking cards and in the word sheet. The band above a transcript line grows by 7 to make room: Sound it out 25 (line box 65), Both 41 (line box 81). Pinyin mode keeps standard pinyin with its own marks and no pitch line. The pitch lines are the same shapes the speaking card already uses for tone feedback, so the owner learns one sign.

### Latin

| Token | Size / line | Weight | M3 basis (checked, androidx `TypeScaleTokens`) |
|---|---|---|---|
| `en.display` | 57 / 64 | regular | Display Large 57/64. Used once: the latency figure |
| `en.title` | 28 / 34 | medium | Headline Medium 28/36, medium for the title role |
| `en.meaning` | 22 / 28 | regular | Title Large 22/28 |
| `en.translation` | 20 / 26 | regular | Between Title Medium and Large. 0.625× the Chinese size (GD L1) |
| `en.body` | 17 / 24 | regular | iOS body. M3 Body Large is 16/24 |
| `en.button` | 16 / 24 | medium | Title Medium 16/24/500, the M3 medium button label |
| `en.secondary` | 15 / 20 | regular | Literal meanings, boundary lines, row second lines |
| `en.meta` | 13 / 18 | semibold | Speaker names, day headers, counts |
| `en.badge` | 12 / 16 | semibold | The count on the Learn icon only |

- Minimum text size is 13 pt (12 for the badge digit, which is the only exception).
- Sentence case everywhere. No all caps, no exclamation marks except in content. (F 2.4.)
- Weights stay one step lighter than a light theme would use, because white on black reads heavier (ST, BA). Large Chinese text is regular, never medium.
- Text scaling: multiply every size and line height by the system content-size factor once the native module reports it (section 3). Padding and gaps do not scale (F text-resizing). The transcript wraps and never truncates.

---

## 7. Spacing and layout

- A 4 pt grid. Tokens: 2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 56, 64.
- iPhone 14 is 390 × 844 with safe areas of 47 (top) and 34 (bottom). Portrait only.
- **One axis per screen.** A screen is either running content on one left edge at 20 pt, or one statement on the centre line ("One statement sits in the centre", below). It never mixes the two. Elsewhere, only these are centred: the listen control's contents, pill labels, and anything docked above the bottom bar on a running screen ("Latest", a route problem). Those sit on the listen control's axis.
- Vertical rhythm in the transcript:
  - speaker name → 4 → line box (18 band + 40 glyph line) → 6 → English → 28 → next turn
  - wrapped Chinese lines touch, because the reserved band already separates them
  - words are 6 apart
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

Every state has two cues. On black a 10% white layer is only 1.21:1, so it is never alone.

| State | Cue 1 | Cue 2 |
|---|---|---|
| Pressed (any control) | scale to 0.96 | state layer: white 10% on black, black 10% on white |
| Disabled | `inkDisabled` label | no press response. The listen control is never disabled; it changes state instead |
| Selected option | white, medium weight | check glyph |
| Toggle on (save) | fill → outline | check icon and the label "Saved" |
| Switch on | white track, black 24 handle on the right | handle grows 16 → 24 |
| Focused field | hairline 1 → 2 pt white | caret |
| Field error | hairline 2 pt `error` | error icon and text under it |
| Listening, quiet | white control, 5 dots | ear labels grey |
| Someone speaking | bars follow the real input level | partial text appears |
| Ear playing | its label and icon turn white | the matching words are arriving |
| Paused | outlined control, radius 20 | microphone-slash icon and "Paused" |
| Connecting or reconnecting | spinner in the control | the words "Connecting" or "Reconnecting" |
| Blocked (key, microphone, route) | the primary changes to the fix | error icon and text, plus a warning haptic |

---

## 10. Motion

The full spec is `docs/MOTION.md`: principles, tokens, every choreography with its timings, the Reduce Motion form of each, and the native technique. This section is its summary and replaces the earlier spring table (owner, 2026-12-07: "a lot of things should be animated such as text appearing … No slop basic fades … pops … powerpoints … prestigious and modern and futuristic").

- **Language.** Light resolving out of black. Things arrive by coming into focus (blur and opacity together), leave by defocusing, and change state by cross-fading in place. What is behind a sheet or menu recedes by defocus and dim, not under a flat scrim. Never: bounce, overshoot, a scale-up from nothing, wiggle, confetti, side-sliding list items, spinning, a plain fade on its own.
- **Tokens** (`src/theme/tokens.ts`): curves `ease.resolve`, `glide`, `settle`, `depart`, `linear` (none overshoots); choreography steps in `choreo`; `press` (0.97 and the 10% layer, 90 ms in, 280 ms out); `wave` (the waiting signal that replaces every spinner). The older `motion` springs remain for callers, all critically damped; `listenMorph` no longer bounces.
- **Text arriving now animates, without costing latency** (this replaces principle 9's "no entrance animation"). Each live word resolves from blur 4 at 20% opacity over 200 ms and is legible at 34 ms. Words already on screen never move, and the arriving word itself has no movement or scale. Partial text settles to its final ink with a 200 ms cross-fade; a state change cross-fades over 360 ms; the reading aid comes into focus and its pitch lines draw left to right; the practising dots draw in. Only a turn still being spoken animates; scrolled-back and saved lines simply are there.
- **Screens.** Platform push for Settings; `SharedElement` zoom (iOS 18+, Android) where one thing continues into the next screen (History row → conversation, Learn); each pushed screen's content comes into focus as it lands. Review cards recede into blur and the next one comes forward out of blur instead of sliding sideways (replaces 14.5's horizontal move).
- **Transcript scrolling** is unchanged: the feed scrolls up by exactly one line box at line wraps, at once; scrolling back stops following and shows "Latest".
- **Technique.** Every frame runs natively (Core Animation on iOS, view animators on Android) through `Modules/MotionKit`; React renders once per change.
- **Reduce Motion.** Blur, movement, scale and wipes are dropped. Live text appears whole on its first frame; everything else becomes an opacity or colour change of at most 200 ms. The system setting is read by `MotionKit` and wired into the kit at startup.

---

## 11. Icons, haptics, sound

**Icons.** SF Symbols at the default weight. Earbuds are Apple's own symbols `airpodpro.left`, `airpodpro.right` and `airpodspro` in hierarchical rendering (white body, grey tip); never a hand-drawn earbud (the owner rejected the drawn stand-ins as slop, 2026-12-06). Every icon in the app is a real SF Symbol on iOS and the matching Material Symbol on Android: no hand-drawn glyphs anywhere. Hit area 48–56, glyph 24 (20 inside pills, 16 in the ear status, 32 in 96 pt controls and in the large sound pair). Play is always `speaker.wave.2` and play slowly is always `tortoise`, side by side (13.19). Search uses `magnifyingglass`, `clock.arrow.circlepath` (recent), `xmark.circle.fill` (clear) and `wifi.slash` (offline). Always tinted with an ink token and never coloured, except the error triangle. The names are in `tokens.icon`. No sparkle, magic wand or stars.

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

- **Targets**: 48 × 48 minimum everywhere. Inline words: 58 tall (48 in None mode, 74 in Both), with the width rules in section 2.
- **Contrast**: all text 4.5:1 or more. Large Chinese text and all control edges 3:1 or more (section 4).
- **Greyscale**: every state survives (section 5 and the evidence file).
- **Text scaling**: section 6. At large sizes, side-by-side controls stack, nothing truncates except the one-line conversation preview, and the full text is one tap away.
- **Screen reader** (needs the native label API, section 3). Labels name the purpose, never the picture or the role:
  - Words: "红烧肉, hóng shāo ròu, braised pork, new word" (VoiceOver reads the pinyin; the respelling is for eyes)
  - Listen control: "Listening" or "Paused", with a toggle trait
  - Learn: "Learn, 12 due"
  - ⋯: "More"
  - Ear status: "English in your left ear, playing"
  - Sound pair: "Play" and "Play slowly", or "Play Lin saying it" and "Play Lin saying it slowly" when the clip is the roommate's own
  - Back: "Back"
  - Progress: "Review progress, 4 of 18"
- **Live announcements are off by default** so VoiceOver never talks over the translation (GD A2).
- Focus moves into a sheet when it opens and returns to the tapped word when it closes.

---

## 13. Components

Measurements are in pt. "M3 ✓" means the value was checked against androidx Compose tokens; "M3 page" means it was read from the saved M3 page text.

### 13.1 Primary pill
- Height 56, radius 28, side padding 24, label `en.button`, optional 20 leading icon with an 8 gap (M3 ✓ ButtonMedium: 56 / 24 / 24 icon; the 20 icon is ButtonSmall).
- Fill `primary`, label `onPrimary`. Pressed: scale 0.96 plus `pressedOnPrimary`.
- With a progress state: a 20 spinner (2.5 stroke, `onPrimary`) replaces the icon, and the label says what is happening ("Checking").
- At most one per screen. It spans the bar width unless a bare icon shares the bar.

### 13.2 Outlined toggle pill (saved state)
- Same height. Radius 16, stroke 1.5 `outline`, label `ink`, a 20 check icon.
- It morphs from the white pill with `fastSpatial` (radius) and `fastEffects` (fill).

### 13.3 Icon button
- Hit area 56 × 56 in bars and 48 × 48 elsewhere; glyph 24, `ink` (M3 ✓ IconButtonMedium 56 / 24).
- No container. Pressed: a `pressedOnPage` circle, scale 0.96 and a selection haptic where it toggles.

### 13.4 Text button
- Height 48, label `en.button`, optional 18–22 leading icon with a 6 gap.
- `ink` for an action, `inkSecondary` for an escape ("Mark known", "Try the demo").

### 13.5 Listen control (Live only)
- Height 64 (M3 ✓ toolbar height, page), radius 32. It fills the bar between the two icon buttons: width = screen − 40 − 2 × 56 − 2 × 8 = 222 on iPhone 14.
- At rest: white fill with the level meter.
  - 5 bars, each 4 wide with 4 gaps, heights 4–28.
  - Height = 4 + 24 × that band's real input level. Bars are centred in the control.
  - Quiet = all five at 4 (dots).
- States follow section 9.
- Tap toggles listening and paused (`listenMorph` on radius 32 ↔ 20). A long press does nothing.

### 13.6 Ear status (Live only)
- Row 32 tall under the status bar, at the 20 margins.
- The owner's side shows the airpod icon (16) and the language of that ear ("English"). The other side shows "中文" and its icon.
- `en.secondary`. White while audio plays in that ear, `inkQuiet` while it is silent. The engine's per-ear output activity drives it.
- Tap opens Settings at the ear choice. When the split is impossible, the row shows the airpods icon and "Both ears hear both languages" in `inkQuiet`.

### 13.7 Word view (transcript)
- A column, start-aligned: the reading-aid band (height by mode, section 6), then a glyph row (`zh.live` glyphs plus a separate punctuation `Text`).
- The aid `Text` is centred over the glyphs when it is narrower. When it is wider, it starts at the box's start edge and the box takes its width.
- Width is measured once, when the word first appears, and kept while the line is on screen. Underline as in section 5.
- One tap recognizer per line resolves the tap's x to the nearest word.

### 13.8 Sheet
- Full width; `raised`; top radius 28 (M3 ✓); content inset 24.
- Handle 32 × 4 (M3 ✓), `inkQuiet`, centred in a 48 zone (M3 page).
- Hugs its content, up to 90% of the screen height; beyond that it scrolls inside.
- Bottom padding = safe area + 16. Scrim 60% black.
- Open: slide up with `defaultSpatial`, scrim in with `defaultEffects`.
- Close: swipe down past 25% of its height or faster than 800 pt/s, tap the scrim, or tap the handle (the single-pointer path, M3 page). The handle is the accessibility "Close" control.

### 13.9 Menu
- Width 232, `raised`, radius 20, inset 8. Rows 52 with 12 side padding, a 24 icon, a 14 gap and an `en.body` label.
- Anchored above its trigger with 8 between them, end-aligned. No scrim. It closes on choice, outside tap or back.
- Live's ⋯ menu rows, in order: Search (magnifyingglass), Phrases (text.quote), History (clock), Settings (gearshape).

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
- Inset 20 from the sides, 8 above the bottom bar. Min height 48, 68 for two lines (M3 ✓). `raisedHigh`, radius 16, padding 16 / 8.
- Message `en.secondary` in `inkSecondary`. One text action in `ink`, `en.button`.
- With an action it stays until acted on or replaced. Without an action it leaves after 6 s. It is announced politely.
- Never used for errors that stop translation.

### 13.15 Progress (review session)
- Linear, 4 thick, radius 2. Active `primary`, then a 4 gap, then the `track` remainder, with a 4 stop dot in `primary` at the end (M3 page; the track is below 3:1, so the dot is required).
- A `en.meta` count, "4 of 18", in a 56-wide end-aligned frame.

### 13.16 Badge
- 18 tall, minimum 18 wide, fully round, `primary` with `onPrimary` `en.badge` digits. Top-trailing on the Learn icon.
- Shown only when the count is above 0. Over 99 it reads "99+".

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

### 13.20 Result row
The row for one word or phrase in Search results and in Phrases.
- Line 1: the Chinese (`zh.row`) in its word-mark colour (section 5: `accent` for New and Heard, `ink` with the dotted underline for saved, plain `ink` for Known), then 12, then the reading aid beside it (`readingAid.row`, `inkTertiary`, with its pitch lines). The two share a bottom edge and the aid is lifted 3 so their baselines meet. A long phrase lets the aid wrap under the Chinese.
- Line 2: the real meaning (`en.body`, `inkSecondary`).
- Line 3, only when it differs: `literally “…”` (`en.secondary`, `inkTertiary`).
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
2. Ear status (32).
3. Feed: from 8 under the ear status to 16 above the bar.
4. Bottom bar.

**Turn layout:**
- A speaker name (`en.meta`, `inkTertiary`) on a change of speaker only. Tapping the name renames the speaker in place: a field with the name, Done on return.
- Then the source line, then the translation, in the order they arrive. Language decides the style, not order:
  - Roommate's turn: Chinese line (`zh.live` with marks), then English (`en.translation`, `inkTranslation`).
  - Owner's turn ("You"): the owner's English first (`en.translation`, `inkTranslation`), then the Chinese translation (`zh.live` with marks).
- The partial tail of an English line is `inkQuiet`.

**States:**

| State | File | What changes |
|---|---|---|
| Listening, nothing yet | `live-01-listening-empty` | "Listening" in `en.translation` `inkQuiet`, centred in the feed: on the centre line and at the centre of the space between the ear row and the bar (section 7). It goes when the first line arrives, and the feed starts from its top as usual. Meter dots. Both ears grey |
| Connecting (first) | `live-02-connecting` | Control: spinner + "Connecting". Empty feed |
| Someone speaking | `live-03-speaking` | Bars follow the level. The speaker's ear is white. Partial Chinese in `inkTertiary` at the line's end |
| Both ears playing | `live-04-both-ears` | Both ear labels white |
| Reconnecting | `live-05-reconnecting` | Control: spinner + "Reconnecting". Ears grey. The transcript stays. Warning haptic once |
| Paused | `live-06-paused` | Outlined control, radius 20, mic.slash + "Paused". Ears grey |
| No key (demo) | `live-07-demo-no-key` | Ear row becomes "Demo conversation" (`en.meta`, `inkTertiary`). A built-in conversation replays. Control becomes "Add your key" (key icon), which opens Settings › Gemini key. No badge |
| Split not possible | `live-08-route-problem` | Ear row: "Both ears hear both languages". Above the bar, 8 above it, one centred block on the listen control's axis: the error triangle (18, `error`) and "Mono Audio is on, so the ears can't be split." (`en.secondary`, `ink`) centred as one line, then the text button "Fix" centred under it, which opens iOS Settings. The transcript stays left-aligned and ends 16 above the block. Translation continues. Other causes use the same block with their own text: "AirPods aren't connected." / "Connect"; "This output can't play stereo." / no action (the block is then the message line alone) |
| Microphone needed | `live-09-mic-permission` | Feed replaced by one centred block: the title "Ting can't hear the room" and, 6 under it, "Microphone access is off for Ting." Both centre-aligned, the block centred in the space between the status bar and the bar. The bottom bar stays where it always is; its control becomes "Allow microphone" (or "Open Settings" once iOS has refused), on the same centre line |
| Reply suggestion | `live-10-suggestion` | After a roommate's question ends and 1.5 s of silence pass, a suggestion is added at the feed's end (section 14.4) |
| More menu open | `live-11-menu-open` | ⋯ shows its pressed circle. Menu: Search, Phrases, History, Settings |
| Reading aid: Both | `live-13-reading-aid-both` | The 34 band: respelling in `accent` over pinyin in `inkTertiary`. Other modes as in section 6 |
| Owner scrolled back | `live-12-scrolled-back` | Following stops. "Latest" text button (arrow.down) centred 8 above the bar |

### 14.3 Word sheet

[`sheet-01-word`, `sheet-02-word-saved`; from Search: `search-08-word-sheet`, `search-09-phrase-saved`]

**Major thing:** the word. **Primary:** Save.

The same sheet opens from a transcript word, a Search result, a phrase row and a word in the sheet's own sentence.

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

"Mark known" closes the sheet and plays a selection haptic; the word turns white in place. No toast.

When the content is taller than the sheet's maximum, the sheet scrolls and the actions row stays pinned to the bottom.

### 14.4 Reply suggestion

[`live-10-suggestion`]

- Sits in the speaker slot: a lightbulb icon (15, `inkTertiary`) and nothing else. No label text: the owner removed "You could say" (2026-12-06). Screen-reader label: "Suggested reply".
- Then the Chinese at `zh.suggestion` in `inkSecondary`, with a reading aid over every word in `inkTertiary` (the owner is about to say it), and the English (`en.secondary`, `inkTertiary`).
- Under the English, 4 below it, the sound pair (13.19) in `inkSecondary`, pulled to the 20 pt edge. It plays in the owner's ear only.
- It is quieter than every transcript line by size and tone.
- It is removed when anyone speaks next. Its words open the word sheet like transcript words.

### 14.5 Learn

**Queue** [`learn-01-queue`]
- Header "Learn" with a trailing `magnifyingglass` that opens Search (14.11). The header keeps it in every Learn state.
- Today's due items as a typographic wall: `zh.wall`, 24 column gap, 4 row gap. Ink steps every four items (`ink`, `inkSecondary`, `inkTranslation`, `inkTertiary`), so the screen fades toward the end of the queue without a gradient.
- Under it: "15 words and 3 phrases from this week" (`en.secondary`, `inkTertiary`).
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
  - Speaker and day, the sentence in `zh.live` with live marks, and the English.
  - The sound pair (13.19), 20 under the English, pulled to the 20 pt edge.
  - The bar becomes four equal cells: Again, Hard, Good, Easy. Only Good is the white pill; the others are text. A selection haptic plays on grade, and the next card slides in with the native-feeling `defaultSpatial` horizontal move. (Reduce Motion: cross-fade.)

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
- Ready: the primary is a 96 white microphone circle at the bottom centre, alone in the bar.
- Recording: the circle morphs to radius 28 with stop.fill (`listenMorph`). The owner's pitch trace draws live, solid white over each syllable's dotted target contour.
- Result:
  - Each contour shows target (dotted `inkQuiet`) against yours (solid `ink`). A wrong syllable shows "you: née" under it.
  - One line of summary: "3 of 4 tones. 你 dips, then rises." Known information first, new last (GD S3).
  - The bar holds retry (icon) and "Next" (primary).
  - Success haptic when all tones match. No red or green; no score animation.

**Session end** [`learn-08-done`]
- A centred screen (section 7). One block, centred in the space between the status bar and the pill:
  - Title "You know 4 more words".
  - 40 under it, the words that became Known this session in a two-column grid (20 column gap, 32 row gap). Each word is a centred stack: its reading aid (`readingAid.ruby`, `inkTertiary`, with small pitch lines), the word (`zh.wall`, `ink`), its meaning (`en.body`, `inkSecondary`). An odd last word sits alone in the centre.
  - 40 under the grid, "14 more reviewed. Next review on Tuesday." (`en.secondary`, `inkTertiary`).
- Primary "Done". With more than 8 words the grid scrolls inside the block and the title stays.
- Success haptic on entry. The words appear in one staged entrance: 100 ms apart, opacity plus 12 pt rise, `defaultEffects` (better-ui stagger). With Reduce Motion it is a single fade. No confetti, badges or points.

### 14.6 Phrases

[`phrases-01-list`, `phrases-02-empty`]

- Header "Phrases" with search, which opens Search (14.11); saved phrases rank first there.
- Each phrase is a result row (13.20), 24 apart: the Chinese with its reading aid and pitch lines beside it, the real meaning, and `literally “…”` when it differs. The Chinese is plain `ink`: every phrase here is saved, so a mark on each would say nothing.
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
- Header "Today, 9:40 PM" with ⋯ (Rename, Delete).
- The same turn layout and word marks as Live, read from the top, with no bar.
- Tapping a word opens the word sheet. A long press on a line plays its clip and offers "Save phrase".

**Search** [`history-03-search`]
- The field replaces the header (magnifier 20, focused hairline) with "Cancel".
- Results: a count ("3 lines") and lines grouped newest first. Each line shows:
  - day and time
  - the sentence (`zh.row`), the match in `ink` with a 2 pt solid underline and the rest `inkSecondary`
  - the English
- It matches Chinese, pinyin without tones, and English.

**Empty** [`history-04-empty`]: "No conversations yet" (`en.title`), centred in the space between the header and the bottom safe area; the header title is centred (section 7).

### 14.8 Settings

**Main** [`settings-01-main`]
Groups 24 apart, with no group titles:
1. Gemini key: "•••• 7Qx" ›
2. Your ear: Left / Right (segmented); Both ears in English (switch); Speakers: "3" ›
3. Words you know: "HSK 2" ›; Reading aid: "Sound it out" ›
4. Data and privacy: "214 MB" ›; Latency: "0.62 s behind" ›

"Both ears in English" on means both ears play English (the owner wears both buds). The ear status then shows only "English".

**Gemini key** [`settings-02-key`, shown with the rejected error]
- Field label "API key". Masked value with the first 8 and last 3 characters shown, and an eye toggle.
- "Stored only on this iPhone." (the one privacy boundary).
- "Get a key" text button, which opens Google AI Studio.
- Primary "Paste key" reads the clipboard, validates with one request (spinner + "Checking") and saves.
- Error: "Google rejected this key. Paste a new one."
- Other errors: "No internet. The key is saved and will be checked when you're online." and "The clipboard has no key."

**Reading aid** [`settings-07-reading-aid`]
- Four options: Sound it out (default), Pinyin, Both, None. Each shows how 谢谢 would read, in `inkQuiet` at the trailing edge ("sheeyeh-sheeyeh" with its pitch line, "xièxie", "sheeyeh-sheeyeh / xièxie").
- Selected: white, medium, with a check. The transcript re-lays out once when the setting changes, because the owner asked for it.

**Speakers** [`settings-03-speakers`]
- Rows: the name and "Heard today" or "Heard Sunday". Tap edits the name in place.
- Long press offers "Merge with…" and "Forget".

**Words you know** [`settings-04-hsk`]
- None, then HSK 1–6, each with its word count in `inkQuiet`.
- Selected: white, medium, with a check. Choosing marks those words Known.

**Data and privacy** [`settings-05-data`]
- Saved clips with size, then "Delete clips". Conversations with count, then "Delete all conversations". Each deletion asks in a sheet first.
- The boundary line "Transcripts, clips and your key stay on this iPhone. Audio goes to Google only while Ting is listening."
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
| Chinese characters | `search-03-chinese` | "牛奶" after the search key: 牛奶 saved (dotted underline), 奶 Known (plain white), 奶茶 Heard, then New words. The three word marks are the transcript's, with no new colour |
| How it sounds | `search-04-sound` | "sheeyeh": 谢谢 and 谢 Known, 鞋 and 写 New. Same spelling, different pitch lines. Pinyin with or without tones ("xie", "xiè") finds the same |
| A sentence | `search-05-sentence` | "where is the charger": the translated result first, then 充电器, 在, 哪里 |
| No match | `search-06-no-result` | "No match for “qwzx”" (`en.title`), centred between the field row and the keyboard (section 7) |
| Offline | `search-07-offline` | Dictionary results as usual. In place of the translated result, one line: `wifi.slash` 18 `inkTertiary` and "Translating a sentence needs a connection." (`en.secondary`, `inkSecondary`). It is a blocked reason, not an error, so no `error` colour. It goes when the connection returns and the result arrives |
| Result opened | `search-08-word-sheet` | The word sheet (14.3) over the results, keyboard down. 冰箱 was heard at home, so the sheet shows Speaker 2's sentence and the sound pair plays Speaker 2's clip first |
| Sentence saved | `search-09-phrase-saved` | The translated sentence in the word sheet: `zh.live`, the sound pair (synthesised speech), the respelling with pitch lines and quiet pinyin, the meaning and literal meaning, no source, no "Mark known". Saved: the outlined "✓ Saved" toggle; the phrase is now in Phrases |

Saving from Search behaves as in the word sheet (success haptic; tapping Saved again removes it). Marking Known behaves as in the transcript. A saved or known result changes its mark in the list at once, so the list always tells the owner what is already theirs.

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

1. **Accessibility labels, haptics, Dynamic Type and Reduce Motion are missing from NitroUI 0.4.0.** One app-local native module (haptics plus system settings) and one renderer extension (accessibility label and traits on `View`/`Text`) are needed before the app meets section 12. This is the largest gap.
2. **Han glyph forms.** The system fallback should give PingFang SC on an English-language iPhone. Verify on the device. If Japanese forms appear (for example 誤 rendered in its Japanese shape), bundle Noto Sans SC.
3. **Single-character word width.** 38 pt is under the 44 pt iOS minimum. The sheet's tappable sentence is the recovery. Watch real mis-tap rates.
4. **The engine contract the UI expects:**
   - `connecting | listening | paused | reconnecting | blocked(reason)`
   - input level 0–1 at display rate
   - per-ear output activity
   - route status `split | mono | notStereo | noAirPods`
   - partial and final word runs with stable ids

   `docs/live-engine.md` did not exist when this was written; reconcile when it lands.
5. **The word-state thresholds** (when New becomes Heard) belong to the learning core. `docs/learning-core.md` did not exist yet.
6. **The repo's `src/assets/logo.svg` is orange (#ff5a0b).** It is not used by this system, and it conflicts with the one-accent rule if shown. The app mark, if one is needed, is white.
7. **`src/theme/tokens.ts` lags the pitch-line decision.** `readingAid.band` is still 18 / 34 (section 6 says 25 / 41), its comment still describes tone marks, and the pitch-line sizes (13.22) have no tokens. `docs/design/mockups/build.mjs` derives them from section 6 until the tokens catch up. `docs/learning-core.md` also still shows accented respellings ("shyèh-shyeh"); `src/core/respell.ts` already produces plain letters ("sheeyeh-sheeyeh"), and the mockups use it.
8. **Search needs a sound-to-word index.** Matching sound-it-out spellings ("sheeyeh" → 谢谢, 鞋, 写, 谢) needs the dictionary indexed by toneless respelling as well as by pinyin. The respelling table is one-to-one with pinyin syllables (`docs/learning-core.md`), so the index can be built from the pinyin index.
