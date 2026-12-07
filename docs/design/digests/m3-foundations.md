# Material 3 digest: foundations, develop and home pages

Scope: every saved page of m3.material.io whose path starts with `/foundations`, plus the home page and `/develop*`. The styles, components and blog pages are covered in other digests. Source: the text snapshot of the site saved for this project, one file per page (78 files). Every file was read in full.

How to read this file:

- Section 1 lists every page and its main point.
- Section 2 gives the principles and specs with numbers. Each item cites its page.
- Section 3 turns them into testable rules for Ting.
- Section 4 lists where M3 conflicts with the owner's minimal-ui rules. Those conflicts are recorded, not resolved.

All URLs start with `https://m3.material.io`. They are shortened to the path below.

---

## 1. Pages read

### 1.1 Saved and read (78)

| # | Page | Main point |
|---|---|---|
| 1 | `/` | M3 is Google's open-source design system. M3 Expressive adds vibrant colour, motion physics, adaptive components, flexible type and contrasting shapes. 35 shapes with shape morph. New toolbars, split button, button groups and waveform progress indicators. 14 components are new or updated. |
| 2 | `/develop` | Compose is the main platform and gets Material first. Flutter gets periodic updates. Android Views and Web are in maintenance mode. |
| 3 | `/develop/android/jetpack-compose` | Compose Material 3 1.5.0 has been stable since 18 Nov 2026. M3 Expressive has been on Compose since May 2025. It also covers Wear OS and XR. |
| 4 | `/develop/android/mdc-android` | Views 1.14 is the last stable release. Maintenance mode, critical fixes only. |
| 5 | `/develop/flutter` | Flutter has the original M3 components only. M3 Expressive is not available on Flutter. |
| 6 | `/develop/web` | Material Web is in maintenance mode. M3 Expressive is not implemented on Web. |
| 7 | `/foundations` | Index of accessibility, content design, customisation, tokens, interaction states, layout, the A–Z glossary and Building for all. |
| 8 | `/foundations/building-for-all/user-needs` | Consider many dimensions of experience: age, culture, disability, literacy, geography, technology proficiency and others. |
| 9 | `/foundations/building-for-all/co-design` | Involve the people who use the product while designing it. Includes a question on reducing ML/AI bias. |
| 10 | `/foundations/content-design/overview` | UI text must be clear to anyone. Follow AP style. Stub-like: it lists resources only. |
| 11 | `/foundations/content-design/alt-text` | Alt text describes meaning and context in 140 characters or fewer. Do not start with "image of". Decorative images get empty alt text. Chart alt text gives a summary and the takeaway. |
| 12 | `/foundations/content-design/global-writing/overview` | Write so text is easy to translate. Short page. |
| 13 | `/foundations/content-design/global-writing/word-choice` | Other languages run about 1.5× the length of English. Avoid abbreviations, idioms, unclear pronouns, bare "this/that", jargon, and "please/sorry/thank you" in errors. |
| 14 | `/foundations/content-design/notifications` | Title under 29 characters. Collapsed body under 40, expanded body under 80. 1–2 buttons of 1–2 words. Do not repeat the app name. Name the day instead of "today". No jokes. Let people opt out in context. |
| 15 | `/foundations/content-design/style-guide/ux-writing-best-practices` | State consequences neutrally and say how to undo them. Use sentence case everywhere. Make text scannable. Spell out words instead of abbreviating. |
| 16 | `/foundations/content-design/style-guide/word-choice` | Use "you/your". Do not mix "my" with "your". Avoid "we/I", except "I agree" in legal consent. |
| 17 | `/foundations/content-design/style-guide/grammar-and-punctuation` | No period on single-sentence labels. Use contractions and serial commas. Use exclamation points and ellipses rarely. No em dashes. Use an en dash for ranges. Use bold instead of italics. Do not use all caps. |
| 18 | `/foundations/customization` | Dynamic colour and custom schemes. Five key colours (primary, secondary, tertiary, neutral, neutral variant) produce tonal palettes and colour roles. The Material Theme Builder exports tokens. |
| 19 | `/foundations/design-tokens/overview` | There are three token classes: reference, system and component (`md.ref`, `md.sys`, `md.comp`). Each token is named for its role. A context (dark theme, density, RTL) can switch a token's value. |
| 20 | `/foundations/design-tokens/how-to-use-tokens` | How to generate, edit and export tokens with the Figma plugin. Baseline tokens are available as a DSP. |
| 21 | `/foundations/designing/overview` | Accessibility follows WCAG. Use native platform controls, for example the standard dialog. |
| 22 | `/foundations/designing/color-contrast` | Small text needs 4.5:1. Large text and graphics need 3:1. Clustered button containers need 3:1 against the background. A standalone FAB is exempt. Disabled elements are exempt. |
| 23 | `/foundations/designing/structure` | Touch targets are at least 48×48dp (about 9mm). iOS uses 44. Pointer targets are 44. Keep 8dp between targets. Put important actions at the top or bottom of the screen. Reading order follows structure. |
| 24 | `/foundations/designing/flow` | Set initial focus on the most common goal. A dialog takes focus and returns it to the control that opened it. Shortcuts use 2+ keys. |
| 25 | `/foundations/designing/elements` | Label icon buttons by purpose ("Voice search", not "Microphone"). Never put the role in the label. Hide decorative images. |
| 26 | `/foundations/desktop/overview` | Desktop principles: adaptive from the start, denser layouts, multitasking, and every input type is equally important. |
| 27 | `/foundations/desktop/layout` | Multi-pane layouts on desktop. A single pane on desktop should be width-capped and centred. |
| 28 | `/foundations/desktop/components` | Do not stretch components. Use a navigation rail at medium width and above. Replace bottom sheets with menus, side sheets or dialogs. |
| 29 | `/foundations/desktop/interaction` | Every drag needs a single-click alternative. Hover is never the only way to reach an action. Context menus open on secondary click or long press. |
| 30 | `/foundations/glossary` | A–Z of terms. A tone difference of 40 guarantees 3:1 contrast, and 50 guarantees 4.5:1. A tonal palette has 13 tones. Extended colour is for semantic and brand roles. A dark theme involves more than colour (elevation, states). |
| 31 | `/foundations/interaction/gestures` | Tap, double tap, long press, scroll, swipe, predictive back, drag, pick up and move, pinch, and compound gestures. The UI responds to gestures in real time. |
| 32 | `/foundations/interaction/inputs` | Behaviour for mouse, trackpad and physical keyboard. Enter sends, Space plays or pauses, Escape dismisses. Touch selection shows touch handles. |
| 33 | `/foundations/interaction/selection` | Selection is shown with a check mark, a checkbox, a surface-colour change, or a mix. Navigation uses an active indicator. On touch, long press enters selection mode. |
| 34 | `/foundations/interaction/states/overview` | Six states. Each state has two visual indicators. States can combine. |
| 35 | `/foundations/interaction/states/state-layers` | The state layer uses the content colour. Opacity: hover 8%, focus 10%, pressed 10%, dragged 16%, disabled 38%. The layer is 40dp inside a 48dp target. |
| 36 | `/foundations/interaction/states/applying-states` | Which components get which states. Only one hover, focus, pressed or dragged state at a time. A disabled control cannot be focused. A FAB is hidden, not disabled. |
| 37 | `/foundations/layout/bidirectionality-rtl` | Mirror layouts for RTL. Name sides "leading" and "trailing". Media controls stay LTR. Ting only uses LTR languages. |
| 38 | `/foundations/layout/breakpoints/overview` | Five breakpoints: compact under 600, medium 600–839, expanded 840–1199, large 1200–1599, extra-large 1600+. A phone in landscape is expanded. Keep 40–60 characters per line. |
| 39 | `/foundations/layout/breakpoints/compact` | Under 600dp: one pane, 16dp margins, navigation bar near the bottom edge. |
| 40 | `/foundations/layout/breakpoints/medium` | 600–839dp: 24dp margins and 24dp spacer. Reachability: the top 25% is hard to reach on large devices. |
| 41 | `/foundations/layout/breakpoints/expanded` | 840–1199dp: 24dp margins and spacer. A fixed pane is 360dp. |
| 42 | `/foundations/layout/breakpoints/large-extra-large` | 1200dp and up: a fixed pane is 412dp. A side sheet can be a third pane. Never use more than 3 panes. |
| 43 | `/foundations/layout/canonical-examples/overview` | Three canonical layouts: feed, list-detail and supporting pane. "Levitate" floats a task pane on top. |
| 44 | `/foundations/layout/canonical-examples/feed` | A grid feed. At compact width the cards stack full-width. |
| 45 | `/foundations/layout/canonical-examples/list-detail` | At compact width, show one view at a time. Show Back only in the detail view. Keep scroll position and read state. |
| 46 | `/foundations/layout/canonical-examples/supporting-pane` | At compact width, the supporting content sits below the main content or in a bottom sheet. |
| 47 | `/foundations/layout/grids-spacing/overview` | Grids, spacing and density. Expressive spacing guidance arrived in May 2026. |
| 48 | `/foundations/layout/grids-spacing/grids` | Compact width uses 4 columns, an unfolded foldable 8. Rulers mark margins, bar and safety regions, titles and content. |
| 49 | `/foundations/layout/grids-spacing/spacing` | Spacing groups items, directs attention and sets character. Implicit grouping (proximity) or explicit grouping (borders). Negative space gives emphasis. |
| 50 | `/foundations/layout/grids-spacing/density` | Targets are at least 48×48. People opt in to density; it is never the default. Each density step removes 4dp. Do not add density to focused tasks or alerts. Text size never changes with density. |
| 51 | `/foundations/layout/layout-overview/overview` | Layout terms. "Window size classes" are now called "breakpoints". The layout scaffold was introduced in May 2026. |
| 52 | `/foundations/layout/layout-overview/parts-of-layout` | Windows, grids, bars, rails, panes, containment, drag handles and rulers. |
| 53 | `/foundations/layout/layout-overview/adaptive-design` | Panes can be co-planar, floating or docked. Panes adapt by show/hide, levitate or reflow. Components adapt by resizing, showing/hiding or changing presentation. |
| 54 | `/foundations/layout/scaffold/overview` | The scaffold is made of bars, rails and panes, plus safety regions. |
| 55 | `/foundations/layout/scaffold/bars` | The app bar has a title and 1–2 actions. The navigation bar holds 3–5 destinations. The safety region holds no primary content. |
| 56 | `/foundations/layout/scaffold/rails` | At compact width, the top and bottom rails hold toolbars, chat inputs, FABs and other primary controls. |
| 57 | `/foundations/layout/scaffold/panes` | Pane counts for each breakpoint. Fixed and flexible panes. Focus rules for modal and non-modal floating panes and for docked panes. |
| 58 | `/foundations/overview/principles` | Three principles: honour individuals (let them customise), learn before acting, and treat requirements as a starting point. |
| 59 | `/foundations/overview/assistive-technology` | Keyboards, screen readers (TalkBack, VoiceOver) and switch input. |
| 60 | `/foundations/usability/overview` | Same text as #61. The saved page duplicates "Applying M3 Expressive". |
| 61 | `/foundations/usability/applying-m3-expressive` | Usability means efficiency, few errors, learnability, memorability and satisfaction. The largest element is the main action. One primary task per page. Do not stack many expressive tactics. |
| 62 | `/foundations/watches/overview` | Wear M3 Expressive: shapes for round screens, spring motion, shape morph, rich colour, and numeral and arc text. |
| 63 | `/foundations/watches/foundations` | Short glanceable interactions. Work offline. Always-on displays should light few pixels. |
| 64 | `/foundations/watches/styles` | Watches start from a black background, which saves battery. Use strong haptics for key moments and subtle haptics for precise ones. |
| 65 | `/foundations/watches/layout` | Put the most important content at the top. Offer few choices and a shallow hierarchy. Test every font size. |
| 66 | `/foundations/writing/best-practices` | Accessibility text and captions. Alt text up to 125 characters (#11 says 140). Essential image content meets 3:1 or 4.5:1. |
| 67 | `/foundations/writing/text-resizing` | Support at least 200% text. Text and line height scale, padding does not. Reflow, scroll vertically, and use touch-and-hold tooltips in bars. |
| 68 | `/foundations/writing/text-truncation` | Never lose content. Wrap text. An ellipsis is allowed only when the full text can be reached. Non-Latin scripts may be exceptions. |
| 69 | `/foundations/xr/components/overview` | Five components are adapted for XR. |
| 70 | `/foundations/xr/components/app-bars` | The XR app bar orbiter sits 20dp offset or 12dp inset. |
| 71 | `/foundations/xr/components/dialogs` | A dialog has the highest elevation and a scrim. Use only basic dialogs. Use standard easing and long durations to avoid motion sickness. |
| 72 | `/foundations/xr/components/nav-bar` | The XR navigation bar orbiter sits at the bottom, 20dp offset or 12dp inset. |
| 73 | `/foundations/xr/components/nav-rail` | The XR navigation rail orbiter is global only. A spatialised FAB sits 20dp away. |
| 74 | `/foundations/xr/components/toolbars` | The XR toolbar orbiter is local by default. Over 5 items, it expands. |
| 75 | `/foundations/xr/design/overview` | XR principles: familiar patterns, comfort, depth and accessibility. |
| 76 | `/foundations/xr/design/interaction` | Multimodal input. Avoid continuous motion. Give feedback through visuals, spatial audio and haptics. |
| 77 | `/foundations/xr/design/layout` | Panels open at 1024×720dp, 1.75m away, with 32dp corners. Put primary content in the central 41° of view. |
| 78 | `/foundations/xr/design/accessibility` | Body text at least 14dp. Targets at least 56dp with a 4dp offset. Support one-handed use. |

### 1.2 Failed to save (6 of mine; listed in `_status.tsv` as `FAIL short:84`)

These are article pages linked from the home page. No text exists for them, so this digest has nothing from them.

| Page | What the home page says it covers |
|---|---|
| `/building-with-m3-expressive` | The "Build with M3 Expressive" video and guide. It probably holds the usability research behind Expressive. |
| `/compose-material-3-is-stable` | The Compose Material 3 1.5.0 release notes. |
| `/enhance-your-component-designs-with-parametric-prototyping` | Not described on any saved page. |
| `/m3-expressive-motion-theming` | How the motion-physics scheme works. |
| `/material-is-compose-first` | The Compose-first announcement. |
| `/whats-new-at-io26` | The I/O 2026 updates. |

Thin or duplicate pages: #60 has the same body as #61. #10, #12 and #69 are short index pages. No saved file in this set is empty.

---

## 2. Principles and specs

### 2.1 Accessibility

**Contrast**

- Small text needs at least 4.5:1 against its background. Large text (14pt bold or 18pt regular and up) and graphics need at least 3:1. Disabled elements are exempt. (`/foundations/designing/color-contrast`)
- Clustered elements, such as a group of buttons, need a container contrast of at least 3:1 against the background so each one can be told apart. A standalone element, such as a FAB, is exempt because it already stands out. (`/foundations/designing/color-contrast`)
- Tone math: a tone difference of 40 guarantees at least 3.0:1, and a difference of 50 guarantees at least 4.5:1. (`/foundations/glossary`)
- Essential content inside an image meets 3:1 (large) or 4.5:1 (small). Decorative parts are exempt. (`/foundations/writing/best-practices`)
- Computed for Ting's true black (#000000), using the WCAG luminance formula:
  - 3:1 needs grey #5A5A5A or lighter (white at 35.3% opacity or more).
  - 4.5:1 needs #757575 or lighter (white at 45.9% or more).
  - 7:1 needs #959595 or lighter (white at 58.4% or more).
  - White at 38% (M3's disabled opacity) gives #616161, which is 3.39:1.
  - White at 60% gives 7.37:1.
  - White at 87% gives 15.6:1.
  - Pure white gives 21:1.

**Targets**

- Touch targets are at least 48×48dp, which is about 9mm. M3 recommends 7–10mm. A 24dp icon sits inside a 48dp target. M3 notes that iOS uses 44×44. Pointer targets are at least 44×44. (`/foundations/designing/structure`)
- Keep at least 8dp between targets. (`/foundations/designing/structure`)
- A state layer is 40dp inside a 48dp interactive target. (`/foundations/interaction/states/state-layers`)
- The default target is at least 48×48. Do not scale components below 48dp by default. Settings that change density must use default-size targets. (`/foundations/layout/grids-spacing/density`)
- XR only: 56dp targets, 48dp visual size, 4dp offset. (`/foundations/xr/design/accessibility`)

**Text scaling and truncation**

- Support at least 200% text size. Text and line height scale with the multiplier. Padding and the space between elements stay at 1×. Components without text do not scale. Example: a button keeps 8dp vertical and 24dp horizontal padding at 1×, 1.3× and 2×. (`/foundations/writing/text-resizing`)
- If the OS does not control text size, offer 1.5× and 2× multipliers. Font size is the default size times the multiplier. (`/foundations/writing/text-resizing`)
- To fix overflow: grow the container, reflow (stack side-by-side buttons), scroll vertically only, and use touch-and-hold tooltips for labels in app bars, navigation bars, rails and fixed tabs. (`/foundations/writing/text-resizing`)
- Never lose content. Wrap critical text. Use an ellipsis only when the full text can be reached. Exceptions may apply to non-Latin scripts. (`/foundations/writing/text-truncation`)

**Structure, labels and focus**

- Put important actions at the top or bottom of the screen. Put related items of similar importance next to each other. Reading order follows the structure, not the visual styling. (`/foundations/designing/structure`)
- Label icon-only buttons, meaningful icons, status icons, progress bars and error cues. Describe the purpose ("Voice search"), not the picture ("Microphone"). Do not include the role, because the screen reader adds it. Hide decorative images. (`/foundations/designing/elements`)
- Initial focus goes to the element that serves the most common goal. A dialog moves focus inside itself, and on close it returns focus to the control that opened it. (`/foundations/designing/flow`)
- A modal floating pane blocks the content behind it and takes focus. If it opened automatically, focus goes on close to the next logical element. A non-modal pane stays in reading order. Docked panes (bottom sheets) follow the same rules. (`/foundations/layout/scaffold/panes`)
- Use native controls, such as the standard platform dialog. Custom ones need extra assistive-technology testing. (`/foundations/designing/overview`)
- Assistive technologies to support: screen readers (TalkBack and VoiceOver are named), keyboard or D-pad, and switch access. (`/foundations/overview/assistive-technology`)
- Principles: honour individuals (let them customise), learn before acting, and treat requirements as a starting point. Dark mode, text-to-speech and speech-to-text began as accessibility features. (`/foundations/overview/principles`)
- Building for all lists dimensions to design for: age, culture, disability, education and literacy, ethnicity, gender, geography, physical attributes, race, religion, sexual orientation, socioeconomic status and technology proficiency. For ML features, ask how bias is reduced. (`/foundations/building-for-all/user-needs`, `/foundations/building-for-all/co-design`)

### 2.2 Adaptive layout

**Breakpoints** (formerly called window size classes) (`/foundations/layout/breakpoints/overview`)

| Breakpoint | Width | Example devices | Panes | Margins and spacer |
|---|---|---|---|---|
| Compact | under 600dp | Phone in portrait | 1 | 16dp margins |
| Medium | 600–839dp | Tablet or foldable in portrait | 1 (recommended) or 2 | 24 / 24 |
| Expanded | 840–1199dp | Phone in landscape, tablet in landscape | 1 or 2 (recommended); fixed pane 360dp | 24 / 24 |
| Large | 1200–1599dp | Desktop | 2; fixed pane 412dp | 24 / 24 |
| Extra-large | 1600dp+ | Desktop, ultra-wide | 1–3; side sheet as the 3rd pane | 24 / 24 |

Sources: `/foundations/layout/breakpoints/compact`, `/medium`, `/expanded`, `/large-extra-large`, `/foundations/layout/scaffold/panes`.

- An iPhone 14 is 390pt wide in portrait, so it is compact. In landscape it is 844pt wide, which M3 classes as expanded ("phone in landscape"). (`/foundations/layout/breakpoints/overview`)
- Height breakpoints exist on Android but are rarely needed. (`/foundations/layout/breakpoints/overview`)
- Keep 40–60 characters per line at every breakpoint by adjusting margins and type. (`/foundations/layout/breakpoints/overview`)
- When moving between breakpoints, decide what to reveal, divide, resize, reposition and swap. Only swap components that do the same job. (`/foundations/layout/breakpoints/overview`)

**Compact rules** (`/foundations/layout/breakpoints/compact`)

- Use one pane.
- Use a navigation bar or a modal expanded navigation rail.
- Put navigation near the screen edge, low on the screen, where it is easy to reach.
- Margins are 16dp on the leading and trailing edges.

**Scaffold** (`/foundations/layout/scaffold/*`, `/foundations/layout/layout-overview/parts-of-layout`)

- Bars frame the screen. The top app bar holds a title and 1–2 essential actions. The bottom navigation bar switches between 3–5 primary views.
- Rails are the next level in. At compact width, the top and bottom rails hold toolbars, chat inputs, FABs and other primary controls for the screen.
- Panes hold all content. A layout has 1–3 panes and at least one flexible pane.
- Safety regions are the system UI areas at the top and bottom edges. They never hold primary content.

**Ways to show a pane** (`/foundations/layout/layout-overview/adaptive-design`, `/foundations/layout/scaffold/panes`)

- Co-planar: side by side.
- Floating: above the content, like a dialog.
- Docked: attached to an edge, like a bottom sheet.

Temporary tasks stay floating at every breakpoint. Panes adapt by show/hide, levitate or reflow.

**Canonical layouts**

- List-detail at compact width: one view at a time. Back appears only in the detail view. The list shows a selected state only when both panes are visible. Keep scroll position and read/unread state between details. (`/foundations/layout/canonical-examples/list-detail`)
- Supporting pane at compact width: the supporting content goes below the main content, or into a bottom sheet so focus stays on the main pane. (`/foundations/layout/canonical-examples/supporting-pane`)
- Feed at compact width: cards stack vertically at full width. (`/foundations/layout/canonical-examples/feed`)
- Levitate: a task pane floats above the content, as when reviewing a basket or replying to comments. (`/foundations/layout/canonical-examples/overview`)

**Grid and rulers** (`/foundations/layout/grids-spacing/grids`)

- Compact width uses 4 columns. An unfolded foldable uses 8.
- Rulers are global alignment lines: margin, bar and safety, title, first content ruler, and secondary content rulers.
- Margin rulers can be moved to add or remove negative space. Media can run full-bleed while controls keep wider margins.

**Spacing** (`/foundations/layout/grids-spacing/spacing`)

- Implicit grouping uses proximity and open space. Explicit grouping uses outlines, dividers and shadows, and also signals that something is interactive.
- Rhythm: keep spacing consistent. Similarity: give similar items the same size and align their leading elements. Proximity: put buttons next to the content they affect. Continuity: a row of chips reads as one control.
- Give the most important content generous spacing and the brightest surface. Negative space adds emphasis.
- Dense layouts feel serious and focused. Spacious layouts feel calm and open.

**Density** (`/foundations/layout/grids-spacing/density`)

- The density scale starts at 0 and goes down to -1, -2, -3. Each step removes 4dp of vertical padding.
- Text size never changes with density.
- Density is opt-in and never automatic across breakpoints.
- Do not add density to focused tasks such as menus, or to alerts such as snackbars and dialogs.
- 1dp is 1 pixel at 160 dpi.

**Reachability** (`/foundations/layout/breakpoints/medium`)

- On large devices held in landscape, the top 25% is hard to reach.
- Do not put essential controls too close to the bottom edge.
- The phone-size equivalent is the compact rule: navigation low and at the edges.

**Desktop and RTL** (`/foundations/desktop/*`, `/foundations/layout/bidirectionality-rtl`)

- Desktop: cap and centre the width of single-pane layouts. Do not stretch full-width buttons or fields.
- RTL: name sides "leading" and "trailing" rather than left and right. Ting is English and Chinese only, both LTR.

### 2.3 Interaction

**States** (`/foundations/interaction/states/*`)

- There are six states: enabled, disabled, hover, focused, pressed and dragged.
- "States have two visual indicators to ensure accessibility." States can combine, such as selected and pressed.
- A state layer is a translucent overlay in the content colour (the "on" colour), placed between the container and the content.

  | State | Opacity |
  |---|---|
  | Hover | 8% |
  | Focus | 10% |
  | Pressed | 10% |
  | Dragged | 16% |
  | Disabled | 38% |

- On #000, white state layers are almost invisible: 8% gives #141414 (1.14:1), 10% gives #1A1A1A (1.21:1), and 16% gives #292929 (1.44:1). This is computed from the M3 values. On a true-black screen the overlay alone cannot be the only state cue.
- Only one hover, focus, pressed or dragged state exists at a time.
- Pressed is high emphasis: a ripple over the whole component or part of it, and buttons or cards may rise. Dragged is low emphasis.
- A disabled control cannot be focused, pressed or dragged. If the action a FAB stands for is unavailable, hide the FAB instead of disabling it. Containers such as app bars never take a state as a whole; only their individual controls do.
- The keyboard focus state shows a ring around the focused element.

**Gestures** (`/foundations/interaction/gestures`)

- The gestures are: tap, double tap (zoom), long press (more functions or select), scroll and pan, swipe (between peer views or to reveal actions), predictive back (Android, on sheets, bars and search), drag, pick up and move (long press then drag), pinch, and compound gestures.
- "UI elements should respond to gestures in real time."

**Selection** (`/foundations/interaction/selection`)

- Show selection with a check mark, a checkbox, a surface-colour change, or a combination.
- Navigation bars, rails, drawers and tabs use an active indicator, and only one item is active at a time.
- On touch, long press (or a shortcut such as tapping an avatar) enters selection mode. Tapping adds items. Unselecting everything, or a toolbar action, exits.
- Long press and drag can select a batch, unless that gesture already moves items.

**Inputs** (`/foundations/interaction/inputs`, `/foundations/desktop/interaction`)

- With a hardware keyboard: Enter sends, Space plays or pauses media, Escape dismisses modals and clears focus without deleting typed text, and Tab follows a logical order.
- Selecting text by touch always shows touch handles.
- Every drag needs a single-tap or single-click alternative.
- Hover is never the only way to reach a secondary action.
- Context menus open on secondary click, long press or an overflow button.

**Haptics and motion**

- Use strong haptics for key confirmations, such as a payment, and subtle haptics for precise actions, such as scrolling a list. Use system patterns and keep haptics in sync with motion and sound. (`/foundations/watches/styles`)
- Use motion sparingly, because it distracts. (`/foundations/usability/applying-m3-expressive`)
- XR: use standard easing and long-duration tokens to avoid motion sickness. (`/foundations/xr/design/interaction`)

### 2.4 Content design and writing

**Style** (`/foundations/content-design/style-guide/*`, `/foundations/content-design/overview`)

- Follow AP style.
- Use sentence case for all text, including titles, buttons, menus and navigation.
- Do not end single sentences with a period in labels, tooltips, list bullets, dialog body text or links. Use periods when there are several sentences.
- Use contractions ("can't"). "Do not" is fine when the emphasis is needed.
- Use the serial comma.
- Put commas in numbers from 1,000 up. Write volumes as "23M".
- Use exclamation points only for real celebrations, never for empty states or routine tasks.
- Use an ellipsis only for an action in progress, never on buttons or menu items.
- Avoid em dashes. Use an en dash without spaces for ranges ("9 AM–Noon").
- Use bold for emphasis. Italics are for a single word or name only.
- Never use all caps ("caps blocks are not accessible").
- Avoid abbreviations and Latin forms ("e.g.", "etc."). Time abbreviations are fine.
- Use "you/your". Do not mix "my" and "your" on one screen. Avoid "we" and "I", except "I agree" in legal consent.
- State consequences neutrally and say how to undo, for example: "Big birthday bash will be deleted after 30 days." Do not try to steer the decision.
- Make text scannable with specific headings.

**Global writing** (`/foundations/content-design/global-writing/*`)

- Translated text averages 1.5× the length of English, so leave room.
- Use short sentences.
- Do not start a sentence with "this" or "that" unless the noun follows.
- Repeat the noun instead of "it".
- Avoid idioms.
- Avoid "please", "sorry" and "thank you", especially in errors. "Please" is acceptable when asking for something inconvenient.
- Avoid jargon.
- Avoid words that work as both noun and verb ("change", "filter").

**Notifications** (`/foundations/content-design/notifications`)

- Character limits:

  | Part | Limit |
  |---|---|
  | Title | under 29 |
  | Collapsed body | under 40 |
  | Expanded body | under 80 |
  | Buttons | 1–2, of 1–2 words each |

- Put the important information first.
- Do not repeat the app name.
- Avoid dynamic text in the title.
- Name the day of the week instead of "today" or "tomorrow". About 20% of people read notifications on a later day.
- No jokes. Use emoji only to add to a message, never for bad news.
- Do not interrupt onboarding.
- Let people opt out in context.
- SMS limits: 160 characters for Latin scripts, 134 for non-Latin.

**Alt text and labels** (`/foundations/content-design/alt-text`, `/foundations/writing/best-practices`)

- Alt text describes meaning, not detail.
- Length: 140 characters or fewer per the alt-text page. The writing page says 125. Treat 125 as the safe limit.
- Never start with "image of".
- Do not repeat the caption. Use the same words as the nearby text.
- Chart alt text: "Summary of [data] + [reason for showing it]", with the key data points.
- Animations get a one-line summary.

### 2.5 Design tokens (`/foundations/design-tokens/*`, `/foundations/glossary`)

- A token is a code-like name plus a value. The value can be a colour, typeface, measurement or another token.
- Use tokens instead of hard-coded values. A token's name and purpose stay the same when its value changes.
- There are three classes:

  | Class | Example | What it holds |
  |---|---|---|
  | Reference | `md.ref.palette.secondary90` → `#E8DEF8` | Every available option. Never depends on context. |
  | System | `md.sys.color.secondary-container` → a reference token | Roles. Theming happens here. Should point to reference tokens, not raw values. |
  | Component | `md.comp.fab.primary.container.color` → a system token | Component parts. Should point to system tokens, never hex values. "In development." |

- Name format: system prefix (`md`), then class (`ref`, `sys`, `comp`), then purpose. Each part runs from general to specific.
- Contexts are tags (dark theme, dense layout, form factor, RTL) that switch a token to a different value. Example: the background system token points to different reference tokens in light and dark.
- Token tables on component pages are grouped first by state (enabled, disabled, hover…), then by element (container, label text).
- Tokens are most useful for a new product, for several platforms, for easy future changes, and for dynamic colour.

### 2.6 Customising Material (`/foundations/customization`, `/foundations/glossary`)

- One source colour produces five key colours: primary, secondary, tertiary, neutral and neutral variant. Each key colour produces a 13-tone tonal palette. Roles map tones, for example primary, on-primary and primary container.
- Dynamic colour maps a colour scheme the user generates (from their wallpaper) onto the app's roles. A custom theme also gives a fallback.
- Extended colour is "a category for idiosyncratic color roles", such as brand colours or semantic meanings. This is the M3 slot for Ting's word-state colours.
- A theme covers more than colour. A dark theme also adjusts elevation and state styling.
- HCT (hue, chroma, tone) is the colour space behind dynamic colour.

### 2.7 M3 Expressive guidance

Sources: `/`, `/foundations/usability/applying-m3-expressive`, `/foundations/watches/*`, `/develop*`.

**What it adds**

- Vibrant colour.
- Motion physics: a spring-based motion scheme driven by tokens.
- 35 shapes. Any shape can morph into another, and shape morph also signals a component's state.
- Flexible typography.
- New components: toolbars, split button, button groups ("shape-shifting buttons that bump and react to each other"), and progress indicators with adjustable waveform and thickness. 14 components are new or updated in all.

**Where it is available**

- Compose (stable) and Android Views (since May 2025).
- Not on Flutter and not on Web.
- Ting uses NitroUI with native UIKit views, so no M3 component code applies. Only the guidance carries over.

**Usability tactics**

- Build hierarchy first with colour, size, spacing, placement and containment.
- Then add emphasis for success or progress: illustration, scale, shape and shape morph.
- Size: "The most important action or the main call to action (CTA) should be the largest element." Larger key actions "dramatically" improve usability: fewer errors, more learnable, more satisfying.
- Typography: the largest, most legible text can mark the primary action. Smaller text marks secondary actions. Similar content uses the same style.
- Colour: use contrasting colours, for example purple and green, for hierarchy and key actions. Accessibility rules still apply.
- Containment: group related elements in subtle containers.
- Primary goals:
  - one primary task per page,
  - empty space to focus attention,
  - large, reachable buttons for the most frequent actions,
  - "Not using too many expressive tactics at the same time."

**Watches**

- "Build from black": watches use a black background instead of a tinted one, to save battery.
- Always-on screens should light few pixels.
- Numeral type styles are for big numbers.

### 2.8 Usability findings

- Usability is measured by efficiency, errors, learnability, memorability and satisfaction (the Nielsen Norman Group definition). Usability is about everyone; accessibility is about people with disabilities. (`/foundations/usability/applying-m3-expressive`)
- The claim that bigger key actions mean fewer errors and more satisfaction is stated without numbers. The research article behind it (`/building-with-m3-expressive`) failed to save.
- Test early and often with many kinds of people and contexts. (`/foundations/usability/applying-m3-expressive`, `/foundations/building-for-all/co-design`)
- Notifications: about 20% of people read them on a later day. In experiments, face and hand emoji did better than generic emoji, and negative emoji caused a strong negative reaction. (`/foundations/content-design/notifications`)

---

## 3. Rules for Ting

Each rule can be checked on the running app or in code. Ting targets a true-black (#000000) iPhone app with white content, at compact width only. Rules marked **[decide]** need a coordinator decision; see section 4.

### 3.1 Every screen

**R1. Compact single pane.** Every screen is one pane with 16dp leading and trailing margins (`/foundations/layout/breakpoints/compact`).

- Check: measure the inset of text and controls from the screen edges on a 390pt-wide screenshot.
- Lock the app to portrait. An iPhone 14 in landscape is 844pt wide, which M3 classes as expanded and would need a different layout (`/foundations/layout/breakpoints/overview`). **[decide]**

**R2. Safety regions stay empty.** No primary content or control sits under the status bar, the Dynamic Island or the home indicator (`/foundations/layout/scaffold/bars`).

- Check: every tappable frame lies inside the safe-area insets.

**R3. Controls sit low.** A screen's main controls sit in the bottom rail, above the bottom safety region (`/foundations/layout/scaffold/rails`, `/foundations/layout/breakpoints/compact`). Nothing essential sits in the top quarter of the screen.

**R4. Top bar holds at most 2 actions.** If a screen has a top bar, it holds the screen's name and no more than 2 actions (`/foundations/layout/scaffold/bars`).

**R5. Targets are at least 48×48pt.** Every interactive element has a hit area of at least 48×48pt, even when the visible glyph is smaller. This is stricter than iOS's 44 (`/foundations/designing/structure`, `/foundations/layout/grids-spacing/density`). Separate targets have at least 8pt between their hit areas.

- Check: enumerate hit frames in a debug overlay.
- Transcript words are the exception; see R20 and T12.

**R6. Contrast on #000.**

| Content | Minimum on #000 | Source |
|---|---|---|
| Primary text | #FFFFFF (21:1) | |
| Secondary text under 18pt (14pt bold) | #757575 or lighter, or white at 46% or more; 60% or more recommended (7.4:1) | `/foundations/designing/color-contrast` |
| Large text and meaningful graphics (word marks, icons, progress, waveform) | #5A5A5A or lighter, or white at 35% or more | `/foundations/designing/color-contrast` |
| Each pill in a cluster of pill controls | container fill or outline #5A5A5A or lighter against black; a standalone primary pill is exempt | `/foundations/designing/color-contrast` |

- Check: run a contrast script over the token values.

**R7. Two cues for every state.** On #000 a white 10% state layer is only 1.21:1, so it is never the only pressed cue. Pair it with a second cue: a size or shape change (Expressive shape morph) or a haptic (`/foundations/interaction/states/overview`, `/foundations/interaction/states/state-layers`).

- Check: record a press on every control type and confirm two visible changes.

**R8. State opacities come from tokens.** The values are 8, 10, 10, 16 and 38 percent, defined as system tokens and never hard-coded.

- 38% white on black is 3.39:1. Disabled text may use it, because disabled elements are exempt from contrast (`/foundations/interaction/states/applying-states`).
- An action that is unavailable is hidden, not shown disabled, when it is the screen's main floating action. This mirrors the FAB rule.

**R9. Text scales to 200% with nothing lost.** Every screen works at 200% Dynamic Type or more (`/foundations/writing/text-resizing`, `/foundations/writing/text-truncation`).

- Text and line height scale; padding stays the same.
- Side-by-side buttons stack when they no longer fit.
- Scrolling is vertical only.
- No text is truncated unless the full text can be reached.
- Icons and progress indicators do not scale with text size.
- Check: screenshots at the default size and at the largest accessibility size.

**R10. Every icon-only control has a purpose label.** Write the label for its purpose ("Start listening", "Play again"), never the picture ("Microphone") and never the role ("button") (`/foundations/designing/elements`). Decorative glyphs are hidden from VoiceOver.

- Check: run the Accessibility Inspector audit.

**R11. VoiceOver order matches visual order.** Initial focus goes to the screen's major element (`/foundations/designing/flow`). A sheet takes focus when it opens and returns it to the word or control that opened it when it closes (`/foundations/layout/scaffold/panes`).

**R12. Copy follows the M3 style guide** (`/foundations/content-design/style-guide/*`).

- Sentence case everywhere.
- No period on single-sentence labels.
- Contractions.
- "You/your", never "my".
- No "please", "sorry" or "thank you" in errors.
- No em dashes. Ranges use an en dash with no spaces.
- An ellipsis only on in-progress states ("Connecting…"), never on buttons.
- No all caps.
- No "e.g." or "etc.".
- Numbers from 1,000 up have commas.
- An error states what happened and the fix, in the second person.
- Check: lint the strings file.

**R13. Tokens in three tiers** (`/foundations/design-tokens/overview`).

- `ting.ref.*`: raw values such as black, white and the alpha steps.
- `ting.sys.*`: roles such as surface = ref black, on-surface = ref white, on-surface-variant, outline, word-state roles and state opacities.
- `ting.comp.*`: component parts, pointing to sys tokens.
- No hex literal appears outside `ref`. A dark-only theme is still declared as a context so that a high-contrast context can be added later.
- Check: grep components for `#` and `rgb(`.

**R14. Word-state colours are extended-colour roles.** Each word state is its own system role (`ting.sys.color.word-new`, `…-heard`, `…-practising`, `…-known`). This is M3's "extended color" for semantic meanings (`/foundations/glossary`). How many of these are coloured is **[decide]**; see T1.

**R15. Size is the main tool for emphasis.** On each screen the largest element is the major content, and the largest control is the one primary action. No two controls share the largest size (`/foundations/usability/applying-m3-expressive`).

- Check: compare the bounding boxes on a screenshot.

**R16. Use few Expressive tactics.** Each screen uses at most one Expressive emphasis beyond size, such as shape morph on the primary pill or the waveform on the progress indicator. Motion only shows a state change or confirms an action, never decorates (`/foundations/usability/applying-m3-expressive`). Nothing animates continuously in the live transcript except the incoming text and the listening level.

**R17. Two haptic strengths** (`/foundations/watches/styles`).

- Strong: saving a phrase, finishing a review session.
- Subtle (selection feedback): stepping through cards, toggling a word mark.
- Haptics fire in the same frame as the visual change.

**R18. True black and few lit pixels.** The background is #000 on every screen, sheets included; sheets are set apart by spacing or a scrim, not a grey fill (`/foundations/watches/styles`). While Ting listens with the screen on, keep lit pixels to the transcript and one control. The OLED-battery argument for black screens applies directly here (`/foundations/watches/foundations`).

**R19. Notifications** (`/foundations/content-design/notifications`). This applies to any notification Ting sends, such as a review reminder or a background-listening notice.

- Title under 29 characters, body under 40 (collapsed) or under 80 (expanded).
- No "Ting" in the text.
- Name the day of the week, not "tomorrow".
- At most 2 one- or two-word actions.
- An opt-out sits inside Settings next to the feature.

### 3.2 Live transcript

**R20. The transcript is the one major thing.**

- Chinese text is the largest type on the screen. The English translation sits under each line, smaller, in on-surface-variant at 60% white or more (7.4:1).
- Text wraps and never truncates. The view scrolls vertically and follows the newest line until the owner scrolls back.
- M3's 40–60 characters per line (`/foundations/layout/breakpoints/overview`) applies to the English line only; see T13.

**R21. Each word mark carries two cues.**

- A mark is never colour alone (`/foundations/interaction/states/overview`). Each word state also differs by underline style (for example dotted vs solid vs none) or weight.
- Each word's VoiceOver label includes its state ("新 xīn, new word").
- The mark needs 3:1 or more against #000 (`/foundations/designing/color-contrast`).

**R22. Word hit areas.** A tappable word's hit area covers the full line height and at least 48pt tall. Widths of adjacent words may not reach 48pt; padding the hit area into the surrounding space is the fallback (`/foundations/designing/structure`). **[decide]**, see T12.

**R23. One primary action.** Listen/pause is the one primary pill: the largest control and the strongest contrast. It sits in the bottom rail. Other controls (ear assignment, mute) are smaller and do not have a contrasting container, so they do not compete (`/foundations/usability/applying-m3-expressive`, `/foundations/layout/scaffold/rails`).

**R24. Speaker names.** A speaker name is a text control with a 48pt target. Tapping it renames the speaker in place.

**R25. Long press is a shortcut, not the only path.** Long press on a word ("mark known") is a shortcut. The same action also exists in the word sheet. Long press means "more functions or select" in M3, so a long-press-only action is undiscoverable (`/foundations/interaction/gestures`, `/foundations/desktop/interaction`).

**R26. Connection states.** "Connecting…" uses an ellipsis; "Reconnecting" is an in-progress state. An error says what failed and the fix ("Add your Gemini key in Settings") (`/foundations/content-design/style-guide/grammar-and-punctuation`, `/foundations/content-design/style-guide/word-choice`).

### 3.3 Word detail sheet

**R27. The sheet is a docked pane.** It is a bottom sheet: the compact way to show supporting content without leaving the main pane (`/foundations/layout/canonical-examples/supporting-pane`, `/foundations/layout/layout-overview/adaptive-design`).

- It closes with a swipe down or a tap on the scrim.
- Focus moves into it when it opens and returns to the tapped word when it closes (R11).

**R28. Sheet content.**

- The word, its pinyin and its meanings wrap in full and are never truncated.
- Actions use 1–2 words ("Save", "Mark known") at default density (`/foundations/layout/grids-spacing/density`; no density in focused tasks).
- The audio replay control is labelled by purpose ("Play word").

### 3.4 Review cards

**R29. One card at a time.** The card is the major thing. Answer controls are the largest controls and sit low (`/foundations/usability/applying-m3-expressive`, `/foundations/layout/breakpoints/compact`).

- The grade buttons form one cluster. If each is a pill, each pill's container meets 3:1 against black (`/foundations/designing/color-contrast`); see T7.

**R30. Every swipe has a tap alternative.** If cards respond to swipes, each swipe direction also has a tapped equivalent (`/foundations/desktop/interaction`: every drag needs a single-tap alternative). Swipe feedback follows the finger in real time (`/foundations/interaction/gestures`).

**R31. End and empty states.**

- An exclamation point is allowed only on finishing a session, which is a real accomplishment.
- The empty state has no exclamation point and no "0 cards" count (`/foundations/content-design/style-guide/grammar-and-punctuation`).

### 3.5 Speaking practice

**R32. Record is the primary control.**

- The record or hold-to-speak control is the largest control.
- The level and waveform indicator has a VoiceOver label and value.
- The result (tone right or wrong) shows by icon and text as well as colour, and fires a haptic (R17, R21).

**R33. Playback controls stay left-to-right.** This holds in all languages (`/foundations/layout/bidirectionality-rtl`). Replay is labelled "Play again" or similar.

### 3.6 Conversation history

**R34. List-detail, compact.**

- The list and the conversation are separate screens.
- Back appears only on the detail screen.
- The list shows no selected highlight.
- Returning to the list restores its scroll position. Read state persists (`/foundations/layout/canonical-examples/list-detail`).

**R35. Multi-select.**

- Long press on a row enters selection mode. Tapping adds rows.
- Selected rows show a check mark (`/foundations/interaction/selection`).
- Bulk actions appear in the bottom rail only while selection mode is on.
- Any swipe-to-delete has a non-swipe path, such as an action in selection mode.

**R36. Dates.**

- A row's date uses the day name for the past week and a full date beyond that.
- Durations and times use AP style: "9 AM–Noon" ranges with an en dash (`/foundations/content-design/style-guide/grammar-and-punctuation`).

### 3.7 Settings

**R37. Values in their controls.** Settings is a low-density single list. Each control shows its current value, for example "Your ear: Left" (`/foundations/layout/breakpoints/overview`: settings is low-density content).

- Hit targets stay at default size (48pt) even if the owner later turns on any density option (`/foundations/layout/grids-spacing/density`).

**R38. API key field.**

- It has a visible label.
- Errors state the fix.
- The field never shows the key in VoiceOver output beyond a masked value.

**R39. Text size follows iOS Dynamic Type.** Ting does not add its own size control unless the transcript needs a size larger than Dynamic Type allows. In that case it offers 1.5× and 2× (`/foundations/writing/text-resizing`). **[decide]**

**R40. Notification controls sit inside Settings.** Each opt-out is next to the feature it controls (`/foundations/content-design/notifications`).

---

## 4. Tensions with the owner's minimal-ui rules

These are recorded here and not resolved. "MUI" means the owner's minimal-ui rules. "M3" cites the page.

| # | M3 says | MUI says | Where it hits Ting |
|---|---|---|---|
| T1 | Use eye-catching, contrasting primary and secondary colours ("purple and green") to build hierarchy and emphasise key actions (`/foundations/usability/applying-m3-expressive`). Dynamic colour and tonal palettes (`/foundations/customization`). | Neutral by default. Colour only helps the person find what matters. No colour per section, no coloured fill on every button. The brief allows one accent at most. | The owner asked for colour-coded word states (new, heard, practising, known). That is 3–4 semantic colours against "one accent at most". The primary action stands out by contrast (white pill), not by hue. |
| T2 | "Group related elements in subtle containers." Break content into sections with containment and headings (`/foundations/usability/applying-m3-expressive`). Explicit grouping uses outlines, dividers and shadows (`/foundations/layout/grids-spacing/spacing`). | No box per item, no dividers or frames used only to separate, no box inside a box, few surfaces. | History rows, settings groups, sheet sections and review-card chrome. |
| T3 | Selection can be shown by a surface-colour change. Navigation uses a filled active-indicator shape (`/foundations/interaction/selection`). | Mark the active item with ink, weight or a check mark, never a filled box. | Any tab bar, segmented ear picker or selected chip. |
| T4 | At compact width, use a navigation bar with 3–5 destinations, always visible at the bottom (`/foundations/layout/scaffold/bars`, `/foundations/layout/breakpoints/compact`). | One major thing per screen. Capabilities used only sometimes stay one step away. Rarely used settings are never always on display. | Whether Live, Review, Practice, History and Settings get a permanent bottom bar, or the live screen stays alone with the others one step away. |
| T5 | Expressive shapes: 35 shapes "to add decorative visual elements", used "to mask imagery or fill empty space". Add illustrations and shapes to celebrate success (`/`, `/foundations/usability/applying-m3-expressive`). | No decoration. If something can be removed and the app still works, remove it. The brief also bans glows, gradients and blobs. | Review completion, empty states, practice feedback. |
| T6 | Motion physics and shape morph are central to Expressive (`/`, `/foundations/watches/overview`). | Remove anything not needed. Motion is not covered, so the removal test applies. | M3 itself says "use it sparingly". Only state-change motion clearly passes both. |
| T7 | Each pill in a cluster needs a container contrast of 3:1 or more against the background (`/foundations/designing/color-contrast`). | One primary action with the strongest contrast. Secondary controls are quieter. No coloured fills on secondary buttons. | The reference screenshots show several large pills at the bottom. If they stay pills, M3 makes each one clearly visible (#5A5A5A or lighter), which competes with the one primary pill. Bare icons would avoid the cluster rule. |
| T8 | Explain consequences in dialogs, for example "…will be deleted after 30 days", and say how to undo (`/foundations/content-design/style-guide/ux-writing-best-practices`). Notifications should say what the person can do. | No explanatory text. Text appears only for labels, content, errors, blocked reasons and boundaries. | Delete-history and clear-deck confirmations. A consequence line is arguably a "boundary" and allowed. |
| T9 | Use headings and subheads so text can be scanned (`/foundations/content-design/style-guide/ux-writing-best-practices`). | Nothing above a title. Remove headers and section labels that the removal test fails. | Settings sections, word-sheet sections (meanings, examples). |
| T10 | "Honor individuals": let people customise. Dynamic colour reflects the user's settings (`/foundations/overview/principles`, `/foundations/customization`). | The design contract fixes the look: black and white. Rarely used settings stay out of view. | Whether Ting offers any theme or colour customisation. The brief says no. |
| T11 | A top app bar with a title and 1–2 actions frames each screen (`/foundations/layout/scaffold/bars`). | A screen name is allowed, but only as a short way to tell where you are. Every other frame is removed. | The live screen may have no title bar at all. M3 does not require one, so this is a soft conflict. |
| T12 | 48×48dp targets and 8dp between targets (`/foundations/designing/structure`). | Not a minimal-ui conflict. It conflicts with tappable inline words, which have no gaps and are often narrower than 48pt. | R22. M3 gives no rule for inline text targets. |
| T13 | 40–60 characters per line (`/foundations/layout/breakpoints/overview`). | Not a minimal-ui conflict. It does not fit large Chinese text: at large CJK sizes a 358pt line holds about 10–12 characters. | The rule is for Latin text. M3 says truncation rules "may" have non-Latin exceptions but gives none for line length. |
| T14 | Density can be increased on request. Spacious layouts feel "calm and open" (`/foundations/layout/grids-spacing/density`, `/foundations/layout/grids-spacing/spacing`). | No direct conflict. Both favour space and one focus. | None. Recorded because the two agree. |

---

## Notes for the coordinator

- Six article pages linked from the home page failed to save (section 1.2). Any numeric usability findings for M3 Expressive and the motion-physics details would most likely be in `/building-with-m3-expressive` and `/m3-expressive-motion-theming`. Motion and spacing token values live in the styles pages, which another worker covers. The styles motion page `/styles/motion/easing-and-duration/applying-easing-and-duration` also failed (`_status.tsv`).
- The two alt-text length limits disagree: 140 characters in `/foundations/content-design/alt-text` and 125 in `/foundations/writing/best-practices`.
- `/foundations/usability/overview` saved with the same body as `/foundations/usability/applying-m3-expressive`. The real overview page may say something else.
