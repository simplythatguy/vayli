# M3 components digest, part A

Scope: the first 71 component pages of https://m3.material.io/ in sorted order: the components index, all-buttons, app bars, badges, bottom sheets, button groups, buttons, cards, carousel, checkbox, chips, date pickers, dialogs, divider, extended FAB, FAB menu, FAB, icon buttons, lists, and the loading-indicator accessibility page. The loading-indicator overview, specs and guidelines pages, and every component after them, are covered in part B.

Every file was read in full. None was empty. The divider accessibility page is short (one rule) but complete.

## How to read the values

- **[page]** means the number or rule appears in the saved text of the cited page.
- **[token]** means the saved page shows the value only in an image or a collapsed token table, so the text capture does not contain it. The value comes from the published M3 Expressive token set as I know it. Check it against the live token table before relying on it.
- **[Ting]** is a proposal for Ting, not an M3 rule.

M3 gives sizes in dp. On iPhone, 1 dp equals 1 pt.

### Capture gaps found while reading

- Measurement diagrams are images. Measurement tables in text exist only for badges, bottom sheets, button-group padding, button and icon-button corner radii, cards, carousel, checkbox, chips, dialogs, divider, the baseline extended FAB, and baseline lists. The size diagrams for app bars, buttons, FAB, medium and large FAB, extended FAB (medium and large), icon-button widths, date pickers and expressive lists are image-only.
- Token tables were captured collapsed. Only the first one or two rows show, for example: button group XS container height 32dp, between space 18dp; FAB 56×56dp, icon 24dp; small extended FAB 56dp, icon 24dp, leading 16dp, icon-label 8dp, trailing 16dp.
- The keyboard table on https://m3.material.io/components/checkbox/accessibility is copied from chips ("Moves focus to enabled chip"). This is an error on the live site, not in the capture.
- None of these pages gives motion durations or spring values. Motion numbers come from the motion pages in part B.

---

## a. Pages read

| # | URL | Takeaway |
|---|---|---|
| 1 | https://m3.material.io/components | Index. Components are grouped into buttons, date and time pickers, loading and progress, navigation, sheets, and all others. |
| 2 | https://m3.material.io/components/all-buttons | There are 10 button types. Use one high-emphasis button per screen. Order of emphasis: FAB, then filled, tonal, outlined, text. Put buttons side by side, not stacked. |
| 3 | https://m3.material.io/components/app-bars/accessibility | Initial focus goes to the leading button. The title's accessibility label matches its text. A search bar needs 3:1 contrast with its container. |
| 4 | https://m3.material.io/components/app-bars/guidelines | One action, two at most. Corners are square, height is the default, width is full. Small app bar uses Title large. App bar matches the background at rest and fills with a colour on scroll. |
| 5 | https://m3.material.io/components/app-bars/overview | Variants are search, small, medium flexible and large flexible. Use a colour fill on scroll, not a shadow. Medium and large baseline app bars are no longer recommended. |
| 6 | https://m3.material.io/components/app-bars/specs | Anatomy: container, leading button, headline, subtitle, trailing elements. Surface turns to surface container on scroll. Measurements are image-only. |
| 7 | https://m3.material.io/components/badges/accessibility | Use the default Error colour with at least 3:1 contrast. Screen readers read a count badge's number, and a dot badge as "New notification". |
| 8 | https://m3.material.io/components/badges/guidelines | A small badge is a dot; a large badge holds a count of up to 4 characters, including "+". Its position on the icon is fixed. In tight spaces such as app bars, use the small badge. |
| 9 | https://m3.material.io/components/badges/overview | Two sizes, anchored at the top trailing corner of the icon. Keep the default colours. |
| 10 | https://m3.material.io/components/badges/specs | Small: 6dp, 3dp radius. Large: 16dp high, 8dp radius, up to 16×34dp at maximum length. Offsets are 6×6 and 14×12dp. |
| 11 | https://m3.material.io/components/bottom-sheets/accessibility | The top 48dp of the sheet is the resize target. The drag handle is a focusable button that cycles through heights. Every drag needs a single-pointer alternative. |
| 12 | https://m3.material.io/components/bottom-sheets/guidelines | Standard sheets sit beside content; modal sheets block it. A modal sheet opens at no more than 50% of the screen height. Dismiss by scrim tap, swipe down, an item, or close. |
| 13 | https://m3.material.io/components/bottom-sheets/overview | For secondary content. Top corners 28dp, maximum width 640dp, optional handle with a 48dp target. |
| 14 | https://m3.material.io/components/bottom-sheets/specs | Container is surface container low; handle is on surface variant. Handle padding 22dp top and bottom; top margin 72dp. |
| 15 | https://m3.material.io/components/button-groups/accessibility | Each button needs at least a 48×48dp target. XS and S groups keep their wider padding. Focus lands on the first button, not the container. |
| 16 | https://m3.material.io/components/button-groups/guidelines | Standard groups reflow neighbouring buttons on press. Connected groups replace segmented buttons and are only for toggles. Keep a group on one line, with one size and one shape. |
| 17 | https://m3.material.io/components/button-groups/overview | Two variants, standard and connected. The shape morphs on press and on select. Groups work at sizes XS to XL. |
| 18 | https://m3.material.io/components/button-groups/specs | Standard inner padding: XS 18, S 12, M/L/XL 8dp. Connected inner padding is 2dp; inner corners are 4/8/8/16/20dp. |
| 19 | https://m3.material.io/components/buttons/accessibility | Buttons need 3:1 contrast: the container for filled, tonal and elevated; the label for outlined and text. The accessibility label matches the visible label. |
| 20 | https://m3.material.io/components/buttons/guidelines | Labels are 1–3 words in sentence case, never wrapped or truncated. At most one icon, on the leading side. Filled is for the one final action. A toggle uses an outlined icon unselected and a filled icon selected. |
| 21 | https://m3.material.io/components/buttons/overview | Variants are default and toggle. Five colour styles, five sizes, round or square. Icons are 20dp. The small button uses 16dp padding. |
| 22 | https://m3.material.io/components/buttons/specs | Colour roles per style and state. Pressed shape morphs toward square; a selected toggle goes from round to square. Corner table for XS–XL. |
| 23 | https://m3.material.io/components/cards/accessibility | A card either is actionable or contains actions, never both. Drag and swipe need a menu alternative. |
| 24 | https://m3.material.io/components/cards/guidelines | One subject per card. Don't force content into cards when space or headlines would do. One swipe action per card. On mobile, card content never scrolls inside the card. |
| 25 | https://m3.material.io/components/cards/overview | Three variants: elevated, filled, outlined. No shadow by default. |
| 26 | https://m3.material.io/components/cards/specs | Corner radius 12dp, side padding 16dp, at most 8dp between cards. Filled uses surface container highest; outlined uses outline variant. |
| 27 | https://m3.material.io/components/carousel/accessibility | Add a "Show all" vertical route. Item labels state position and total. Under reduced motion, remove parallax and make all items one size. |
| 28 | https://m3.material.io/components/carousel/guidelines | Six layouts. Snap-scroll except for uncontained. Show at most three items with text on a phone. |
| 29 | https://m3.material.io/components/carousel/overview | Items are visual, change size as they scroll, and have parallax. |
| 30 | https://m3.material.io/components/carousel/specs | Item radius 28dp. Padding 16dp at the sides and 8dp between items. Small items are 40–56dp wide. |
| 31 | https://m3.material.io/components/checkbox/accessibility | The label is also a tap target. Do not apply density by default. |
| 32 | https://m3.material.io/components/checkbox/guidelines | Use checkboxes for multi-select from a list. A parent checkbox has an indeterminate state. |
| 33 | https://m3.material.io/components/checkbox/overview | Multi-select, scannable labels, with indeterminate and error states. |
| 34 | https://m3.material.io/components/checkbox/specs | Box 18dp with 2dp radius, state layer 40dp, target 48dp. |
| 35 | https://m3.material.io/components/chips/accessibility | Label needs 3:1 contrast. Chips need a second cue that they are interactive. Provide a "Show all" alternative to horizontal scrolling. |
| 36 | https://m3.material.io/components/chips/guidelines | Chips are contextual and come in sets of two or more; buttons move a task forward. Labels are 20 characters or fewer. Keep 8dp between chips and a 48dp target. |
| 37 | https://m3.material.io/components/chips/overview | Four variants: assist, filter, input, suggestion. Stroke colour changed to outline variant in 2024. |
| 38 | https://m3.material.io/components/chips/specs | Height 32dp, radius 8dp, icon 18dp. Padding 16dp, or 8dp with an icon; 8dp between elements. |
| 39 | https://m3.material.io/components/date-pickers/accessibility | Typing a date is always possible. Accept many date formats; no input masks. Dates need 4.5:1 contrast. |
| 40 | https://m3.material.io/components/date-pickers/guidelines | Three variants: docked, modal, modal input. Use full-screen on phones. Don't use the modal picker for distant dates. |
| 41 | https://m3.material.io/components/date-pickers/overview | Mark today and the selected date clearly; follow the calendar pattern. |
| 42 | https://m3.material.io/components/date-pickers/specs | Anatomy and colour roles for each variant. Measurements are image-only. |
| 43 | https://m3.material.io/components/dialogs/accessibility | Focus moves to the first interactive element. Escape closes. The accessibility label is the headline. Use sparingly. |
| 44 | https://m3.material.io/components/dialogs/guidelines | Only for high-importance decisions. At most two actions, with confirm at the trailing edge. The headline is a specific question. |
| 45 | https://m3.material.io/components/dialogs/overview | Two variants, basic and full-screen. Use for one task or to confirm a risky action. |
| 46 | https://m3.material.io/components/dialogs/specs | Basic dialog: 28dp radius, 280–560dp wide, 24dp padding, 16dp title-to-body, 24dp body-to-actions, 8dp between buttons. |
| 47 | https://m3.material.io/components/divider/accessibility | Dividers are decorative and have no contrast minimum. |
| 48 | https://m3.material.io/components/divider/guidelines | Full-width dividers separate sections; inset dividers separate related items. Use sparingly; plain spacing is often enough. |
| 49 | https://m3.material.io/components/divider/overview | Visible but not bold. Use only when space can't do the grouping. |
| 50 | https://m3.material.io/components/divider/specs | Outline variant colour. Inset 16dp; middle inset 16dp on both sides. |
| 51 | https://m3.material.io/components/extended-fab/accessibility | Icon and label form one focus stop with no tooltip. The accessibility label starts with the visible word. |
| 52 | https://m3.material.io/components/extended-fab/guidelines | One per screen. 1–2 word label. Never in the top half, on a card, or on a toolbar. Collapses to a FAB on scroll. |
| 53 | https://m3.material.io/components/extended-fab/overview | Small 56dp, medium 80dp, large 96dp. The baseline and surface extended FABs are deprecated. |
| 54 | https://m3.material.io/components/extended-fab/specs | Small: 56dp, icon 24dp, padding 16/8/16dp, label Title medium. Margin 16dp. |
| 55 | https://m3.material.io/components/fab-menu/accessibility | Focus goes to the close button, then to the items from top to bottom. The close button is labelled "Toggle menu" with an expanded or collapsed state. |
| 56 | https://m3.material.io/components/fab-menu/guidelines | Opens only from a FAB, with 2–6 related items that each have an icon and a label. Not used beside a toolbar or navigation rail. |
| 57 | https://m3.material.io/components/fab-menu/overview | Replaces the speed dial. One size works with every FAB. |
| 58 | https://m3.material.io/components/fab-menu/specs | Items use the medium button size; the close button is 56dp. Anchored to the FAB's top trailing corner with 16dp margins. |
| 59 | https://m3.material.io/components/floating-action-button/accessibility | Never disable a FAB; hide it instead. The icon needs 3:1 contrast with the container. Put the FAB early in focus order. |
| 60 | https://m3.material.io/components/floating-action-button/guidelines | For the single most important positive action. The medium FAB is the most recommended. Place it bottom trailing on phones. It stays in place on scroll. |
| 61 | https://m3.material.io/components/floating-action-button/overview | Sizes FAB, medium and large. The small FAB and surface colours are deprecated. |
| 62 | https://m3.material.io/components/floating-action-button/specs | FAB 56×56dp, icon 24dp. State layers: hover 8%, focus 10%, press 10%. |
| 63 | https://m3.material.io/components/icon-buttons/accessibility | The icon needs 3:1 contrast. The label names the action. The target is at least 48dp, even when nested. |
| 64 | https://m3.material.io/components/icon-buttons/guidelines | Sizes 32/40/56/96/136dp. Styles in order: filled, tonal, outlined, standard. A toggle goes from outlined to filled, or to semibold. |
| 65 | https://m3.material.io/components/icon-buttons/overview | Variants are default and toggle. Five sizes, two shapes, three widths. |
| 66 | https://m3.material.io/components/icon-buttons/specs | Colour roles per style. The shape morphs on press and select. Same corner table as buttons. |
| 67 | https://m3.material.io/components/lists/accessibility | Show selection with more than colour. Swipe needs an alternative. The label is the label text plus the supporting text. |
| 68 | https://m3.material.io/components/lists/guidelines | Items are scannable and aligned. Supporting text is 1–3 lines. Expressive lists use gaps instead of dividers. Selection modes are separate. |
| 69 | https://m3.material.io/components/lists/overview | Expressive lists (December 2025) add segmented style and slots. Baseline heights are 56, 72 and 88dp. |
| 70 | https://m3.material.io/components/lists/specs | Expressive corners: 4dp inner and 16dp outer, 16dp all round when selected. Baseline padding: 16dp leading and 24dp trailing. Targets 48dp. |
| 71 | https://m3.material.io/components/loading-indicator/accessibility | The indicator needs 3:1 contrast. Use the progress-bar role with a purpose label. Pull to refresh needs a button alternative. |

---

## b. Components

### Shared rules across these pages

- **Target size.** Every interactive element has at least a 48×48dp target, even when the visible shape is smaller or nested. The target can extend past the visible container. Sources: https://m3.material.io/components/button-groups/accessibility, https://m3.material.io/components/icon-buttons/accessibility, https://m3.material.io/components/chips/guidelines, https://m3.material.io/components/lists/specs. [page]
- **Contrast.** Controls need 3:1: the container for filled, tonal and elevated buttons; the label for outlined and text buttons (https://m3.material.io/components/buttons/accessibility). Icons need 3:1 against their container or surface (https://m3.material.io/components/icon-buttons/accessibility, https://m3.material.io/components/floating-action-button/accessibility). Date text needs 4.5:1 (https://m3.material.io/components/date-pickers/accessibility). Dividers have no minimum (https://m3.material.io/components/divider/accessibility). [page]
- **State layers.** Hover 8%, focus 10%, press 10%, using the icon or content colour (https://m3.material.io/components/floating-action-button/specs, https://m3.material.io/components/icon-buttons/specs). [page] Disabled content uses 38% on surface and the disabled container uses 10% on surface. [token]
- **Selection needs two cues.** Do not rely on colour alone. Add a check, an icon change from outlined to filled, a weight change, or a shape change (https://m3.material.io/components/lists/accessibility, https://m3.material.io/components/icon-buttons/guidelines). [page]
- **Density.** Do not apply density by default. Offer it as an option instead (https://m3.material.io/components/checkbox/accessibility, https://m3.material.io/components/chips/accessibility, https://m3.material.io/components/icon-buttons/accessibility). [page]
- **Gestures.** Every drag or swipe needs a single-pointer alternative: a menu, a button, or a long press (https://m3.material.io/components/bottom-sheets/accessibility, https://m3.material.io/components/cards/accessibility, https://m3.material.io/components/lists/accessibility, https://m3.material.io/components/loading-indicator/accessibility). [page]

### Buttons, including toggle buttons

Sources: https://m3.material.io/components/buttons/overview, /specs, /guidelines, /accessibility, https://m3.material.io/components/all-buttons

**When to use.** Buttons are for discrete actions in dialogs, forms, cards and toolbars. Do not overuse them; low-priority actions belong in icon buttons or overflow menus. Choose the style by emphasis:

| Style | Use |
|---|---|
| Filled | The one final or unblocking action per screen, such as Save or Confirm. |
| Tonal | Supporting action that needs some emphasis, such as Next in onboarding. |
| Elevated | Only when the button needs a shadow to separate it from a busy background. |
| Outlined | Medium emphasis, or a "change your mind" or escape action. |
| Text | Lowest priority. Used in dialogs, cards and snackbars. |

A toggle button is for a binary action such as Save or Favorite. There is no text-style toggle. [page]

**Anatomy.** Container, label text, optional leading icon. Use one icon at most. It sits on the leading side, is never stacked above the label, and stays grouped and centred with the label as the width changes. The label is 1–3 words in sentence case, on one line, never truncated or wrapped. The width hugs the label or stretches with the layout, but never gets narrower than the label. Do not stretch it into a long flat bar on wide screens. [page]

**Shape.** Round (fully rounded, the default) or square. Corner radii [page, https://m3.material.io/components/buttons/specs]:

| | XS | S | M | L | XL |
|---|---|---|---|---|---|
| Round, at rest | full | full | full | full | full |
| Square, at rest | 12dp | 12dp | 16dp | 28dp | 28dp |
| Pressed (both shapes) | 8dp | 8dp | 12dp | 16dp | 16dp |

**Sizes.** The diagram is image-only on the specs page. The overview confirms the small button is 40dp high with 16dp padding, and icons are 20dp. The other rows are [token]:

| Size | Height | Side padding | Icon | Icon–label gap | Label type | Outline width |
|---|---|---|---|---|---|---|
| XS | 32dp | 12dp | 20dp | 4dp | Label large | 1dp |
| S (default) | 40dp | 16dp | 20dp | 8dp | Label large | 1dp |
| M | 56dp | 24dp | 24dp | 8dp | Title medium | 1dp |
| L | 96dp | 48dp | 32dp | 12dp | Headline small | 2dp |
| XL | 136dp | 64dp | 40dp | 16dp | Headline large | 3dp |

XS and S buttons must still have a 48×48dp target. [page]

**Colour roles** [page, https://m3.material.io/components/buttons/specs]:

| Style | Default | Toggle, unselected | Toggle, selected |
|---|---|---|---|
| Elevated | surface container low / primary | surface container low / primary | primary / on primary |
| Filled | primary / on primary | surface container / on surface variant | primary / on primary |
| Tonal | secondary container / on secondary container | secondary container / on secondary container | secondary / on secondary |
| Outlined | outline variant stroke / on surface variant | outline variant / on surface variant | inverse surface / inverse on surface |
| Text | label in primary | none | none |

Other colour roles are allowed if the container and text keep 3:1 contrast. The elevated style is at elevation 1, and 0 when disabled. [page]

**States.** Enabled, disabled, hovered, focused, pressed, plus selected and unselected for toggles. The outlined and text containers are invisible at rest, but state layers still apply. [page]

**Motion.** On press, the corners move toward the pressed radius in the table above. A toggle's resting shape goes from round when unselected to square when selected; if it starts square, it goes round. Keep a toggle's label about the same length in both states. On the web, use a modified curve for rapid repeated clicks. [page] The pages give no durations.

**Accessibility.** 3:1 contrast, measured as described above. At 200% text size, a label must fit in two lines. The accessibility label matches the visible label and may add context. Tab moves to the button; Space or Enter activates it. [page]

### Button groups

Sources: https://m3.material.io/components/button-groups/overview, /specs, /guidelines, /accessibility

**When to use.**
- **Standard group:** several key actions that react to each other, such as back, pause and next.
- **Connected group:** replaces the segmented button. Use it for single-select, multi-select or selection-required toggles, such as switching a view. Avoid it when none of the buttons can be toggled. [page]

**Anatomy.** A group is an invisible container that adds padding and changes button shapes. It holds buttons and icon buttons. A standard group hugs its buttons. A connected group spans the width of its surface, and the buttons grow to fill it; add a maximum width on large windows. A group stays on one line and never wraps. Groups have no colour of their own; use filled, tonal, outlined or elevated buttons, not standard icon buttons or text buttons. Do not mix colour styles inside a connected group. [page]

**Measurements** [page, https://m3.material.io/components/button-groups/specs]:
- Standard group inner padding: XS 18dp, S 12dp, M 8dp, L 8dp, XL 8dp. The padding keeps targets at 48dp. XS container height is 32dp, with 18dp between buttons.
- Connected group inner padding is 2dp at every size. The outer corners are fully round. The inner corners are XS 4dp, S 8dp, M 8dp, L 16dp, XL 20dp. A square connected group uses the same values for its outer corners.
- XS and S connected groups have 48dp targets and a 48dp minimum width.
- Use one size and one shape for every button in a group. Mix sizes only for hero moments, and use a different shape only for the selected button or to add meaning.

**States and motion.**
- **Standard group:** a pressed button changes width and shape, and the buttons next to it briefly change width. A selected toggle changes shape and colour.
- **Connected group:** only the pressed or selected button changes shape; neighbours do not move.
- In both, a selected button goes from round to square, or from square to round.
- Overflow collapses at the trailing end into a menu. Buttons outside the group are unaffected.

The pages give no percentages or timings for these changes. [page]

**Accessibility.** The container is not focusable. Focus lands on the first button, arrow keys move between buttons, and Space or Enter activates. Label each button, not the group. [page]

### Icon buttons

Sources: https://m3.material.io/components/icon-buttons/overview, /specs, /guidelines, /accessibility

**When to use.** Common, clearly understood actions. A default icon button can open a menu or search. A toggle icon button is for binary states such as favourite or bookmark; never use a toggle for something with no selected state, such as an overflow menu. Use only a few icon buttons at once. Use a container style when the button needs separation from the background. [page]

**Styles,** from most to least emphasis:
- **Filled:** key actions; use sparingly.
- **Tonal:** secondary actions next to a filled one.
- **Outlined:** medium emphasis.
- **Standard:** low emphasis, or on a coloured surface.
[page]

**Sizes.** Container height [page, https://m3.material.io/components/icon-buttons/guidelines]:

| Size | Height | Icon [token] | Narrow / default / wide width [token] |
|---|---|---|---|
| XS | 32dp | 20dp | 28 / 32 / 40dp |
| S (default) | 40dp | 24dp | 32 / 40 / 52dp |
| M | 56dp | 24dp | 48 / 56 / 72dp |
| L | 96dp | 32dp | 64 / 96 / 128dp |
| XL | 136dp | 40dp | 104 / 136 / 184dp |

XS and S must still have 48×48dp targets. Corners use the same table as buttons: round is full; square is 12/12/16/28/28dp; pressed is 8/8/12/16/16dp. [page]

**Colour roles** [page]:

| Style | Default | Toggle, unselected | Toggle, selected |
|---|---|---|---|
| Filled | primary / on primary | surface container / on surface variant | primary / on primary |
| Tonal | secondary container / on secondary container | secondary container / on secondary container | secondary / on secondary |
| Outlined | outline variant / on surface variant | outline variant / on surface variant | inverse surface / inverse on surface |
| Standard | on surface variant | on surface variant | primary |

**Icons.** A default icon button uses a filled icon. A toggle uses the outlined icon when unselected and the filled icon when selected. If no filled version exists, use semibold, or bold if semibold is not distinct enough. This guarantees two cues, not colour alone. [page]

**States and motion.** Disabled uses a 10% layer; hover 8%; focus 10%; press 10%. The standard style's container shows only when a state layer is applied. The shape morph on press and select is the same as for buttons. In a standard group, neighbours react. [page]

**Accessibility.** 3:1 contrast. The label names the action ("Add to favorites"), not the icon. Target at least 48dp, even when nested. A tooltip appears on the web on hover. [page]

### FAB

Sources: https://m3.material.io/components/floating-action-button/overview, /specs, /guidelines, /accessibility

**When to use.** The single most important positive action on a screen, such as create, share or start a process. Never for destructive, minor, overflow or unclear actions. Use one per screen. Not every screen needs a FAB. Individual components such as cards never get their own FAB. [page]

**Sizes.** FAB 56×56dp, icon 24dp [page]. The page names the medium FAB as the most recommended, and the medium FAB for mobile layouts. Medium FAB: 80dp, icon 28dp, radius 20dp [token]. Large FAB: 96dp, icon 36dp, radius 28dp [token]. FAB radius 16dp [token; the baseline extended FAB, which shares the FAB shape, states 16dp on its page]. The small FAB is deprecated. [page]

**Colour.** The default is primary container with on primary container. Secondary or tertiary container, or primary, secondary or tertiary, are also allowed. Surface FABs are deprecated. The state layer uses the icon colour. Hover raises it to elevation 4. [page]

**Placement.** Bottom trailing on phones, with 16dp margins. It can be centred or nested in a navigation bar. It stays in place on scroll. [page]

**Motion.** On appearing, the FAB expands from its centre. It can morph into a related surface with a container transform, or into a FAB menu. It hides and reappears when the screen or tab changes, and is not animated with the body content. [page]

**Accessibility.** Never disable a FAB; hide it if the action is unavailable. Icon contrast 3:1. Put it early in focus order. The label describes the action ("Compose a new message"). [page]

### Extended FAB

Sources: https://m3.material.io/components/extended-fab/overview, /specs, /guidelines, /accessibility

**When to use.** A primary action whose icon alone would be unclear, or one that needs persistent access over long scrolling content. One per screen. Never use it as one option in a set; use a filled button for that. [page]

**Sizes** [page for heights and the small row; token for the rest]:

| Size | Height | Icon | Leading / icon-label / trailing | Label | Radius |
|---|---|---|---|---|---|
| Small | 56dp | 24dp | 16 / 8 / 16dp | Title medium | 16dp |
| Medium | 80dp | 28dp | 26 / 12 / 26dp | Title large | 20dp |
| Large | 96dp | 36dp | 28 / 16 / 28dp | Headline small | 28dp |

Margin 16dp [page]. The container hugs its content. An icon is optional, but an icon without a label is not allowed. The label is 1–2 words and never wraps. [page]

**Placement.** Bottom of the screen, centred or trailing. Never in the top half, on cards, on toolbars, or next to a floating toolbar. [page]

**Motion.** Expands when it appears. On scroll it collapses to a FAB and expands again: the shape changes, the icon moves left, and the label fades in. A container transform can turn it into another surface. [page]

**Accessibility.** Icon and label are one focus stop, with no tooltip. The accessibility label starts with the same word as the visible label. [page]

### FAB menu

Sources: https://m3.material.io/components/fab-menu/overview, /specs, /guidelines, /accessibility

**When to use.** Opens from a FAB only, never from an extended FAB or any other component. Shows 2–6 closely related actions; never just one. Not used together with a floating toolbar or navigation rail. [page]

**Anatomy and size.** A close button and menu items. The items use the medium button specs: 56dp high, 24dp padding, 24dp icon, Title medium [page for "medium button specs"; token for the numbers]. The close button is always 56dp. Every item has both a label and an icon. Items hug their content: no fixed widths, no truncation, always round. [page]

**Placement and motion.** The FAB morphs into the close button at the same spot. The menu is anchored to the FAB's top trailing corner with 16dp margins, or 24dp on large windows. The items enter with the enter/exit transition. On short screens, the items scroll behind the close button. An item can container-transform into a new surface. [page]

**Colour.** Primary, secondary or tertiary set, matched to the FAB's colour. [page]

**Accessibility.** Focus starts on the close button, then moves from the top item down. The close button is labelled "Toggle menu", with role button and an expanded or collapsed state. Items have the button role and labels that match their text. [page]

### Bottom sheets

Sources: https://m3.material.io/components/bottom-sheets/overview, /specs, /guidelines, /accessibility

**When to use.** Secondary content and actions on phones.
- **Standard sheet:** coexists with the main content, such as a player while browsing.
- **Modal sheet:** blocks the app like a dialog. Use it instead of a menu or simple dialog for long lists of actions or items with icons and descriptions. [page]

**Anatomy.** The container is the only required part. The drag handle is optional. A modal sheet has a scrim. Content can include list items, dividers and media. [page]

**Measurements** [page unless marked]:
- Top corners 28dp.
- Full width up to 640dp. Above 640dp, 56dp top and side margins.
- Top margin 72dp.
- Drag handle centred, with 22dp padding above and below. The top 48dp of the sheet is the interactive resize area.
- Drag handle 32×4dp [token]. Scrim at 32% opacity [token].
- Height is variable.

**Colour.** Container is surface container low. Handle is on surface variant. Scrim uses the scrim role. [page]

**Behaviour.**
- A modal sheet opens at no more than 50% of the screen height. Taller content can then be pulled to full screen and scrolled inside.
- Dismiss by tapping an item, tapping the scrim, swiping down, or a close button.
- A full-screen sheet shows a close button.
- Sheets can have preset heights. Tapping the handle cycles through them or closes the sheet. Tapping the scrim always closes.
- Sheet content scrolls when it is taller than the visible height.
- On Android, predictive back detaches the sheet from the edges.
[page]

**Accessibility.**
- Resizing must not depend on touch gestures.
- The handle is focusable, has the button role, and is the only labelled element. Space or Enter cycles heights.
- If there is no handle but there are several heights, add a button that changes the height.
[page]

### Cards

Sources: https://m3.material.io/components/cards/overview, /specs, /guidelines, /accessibility

**When to use.** Content and actions about one subject, possibly an entry point to detail. Do not force content into cards when spacing, headlines or dividers give a simpler hierarchy. On compact screens, consider a list instead. [page]

**Variants.** Elevated (surface container low with a shadow), filled (surface container highest), outlined (surface with an outline variant stroke). They are equally functional; the choice is style. [page]

**Measurements.** 12dp corner radius, 16dp side padding, at most 8dp between cards, text start-aligned [page]. Outline 1dp [token].

**Anatomy.** Container (required), media, headline, subhead, supporting text, actions. Full-width dividers mark areas that can expand; inset dividers separate related content. Avoid text on images; if necessary, add a scrim. [page]

**States.** Hovered, focused, pressed, dragged, disabled. A dragged card rises in elevation. [page]

**Behaviour.**
- A card can expand with a container transform; reserve this for hero moments. It can also use a forward or backward navigation transition.
- On mobile, content never scrolls inside the card; the card expands instead.
- One swipe action per card, and nothing swipeable inside it.
- Pick up and move raises the card above everything except app bars and navigation.
- Filters for a collection sit outside the collection.
[page]

**Accessibility.**
- A card is either directly actionable (one target, with ripple, focusable, button or link role) or a plain container whose buttons are the targets. Never both.
- Swipe and drag need a menu alternative, for example a long press that opens a menu with move and delete.
- Hide decorative images from screen readers.
[page]

### Chips

Sources: https://m3.material.io/components/chips/overview, /specs, /guidelines, /accessibility

**When to use.** Contextual, supplementary options that appear in sets. They are not buttons and never perform the step that moves a task forward or finishes it; use a button for that. Never show a single chip.
- **Assist:** a smart contextual action; starts with a verb.
- **Filter:** filters a collection; selecting adds a leading check; labels are nouns.
- **Input:** user-entered information; the trailing remove icon is required.
- **Suggestion:** dynamic suggestions such as quick replies.
Do not mix single-select and multi-select chip sets on one page. [page]

**Measurements** [page, https://m3.material.io/components/chips/specs]:
- Height 32dp, radius 8dp, icon 18dp.
- Padding 16dp at the sides, or 8dp on the icon side; 8dp between elements.
- Input chip avatar 24dp with a 12dp radius; 4dp before the avatar and 8dp after it.
- The close-icon target is at least 48dp. A chip with a secondary action needs a 88dp minimum width, or 42dp for the label.
- Keep at least 8dp between chips. Each chip's target is 48dp; it may extend past the visible chip.
- Labels use the button type style [page], which is Label large [token]. Keep labels at 20 characters or fewer.
- Outline 1dp [token].

**Colour.** Outline variant stroke (since August 2024). Optional surface container low fill. Leading icon in primary, or on surface variant for less emphasis. A selected filter chip uses secondary container with on secondary container. Chips are elevated only on images, never directly on the page, and never to show a pressed state. [page]

**Layout.** Chips sit inline in a row. They wrap to new rows; if they would need more than two rows, scroll horizontally instead. [page]

**Accessibility.**
- Label contrast 3:1. An action chip has button semantics; a selectable chip is a checkbox or radio button.
- A remove action is labelled "Remove {label}".
- Chips need a second cue that they are interactive: a label before the set, page context, the outline colour role instead of outline variant, or a verb or icon.
- For horizontal overflow, provide a "Show all" option that reflows the set or opens a menu.
[page]

### Dialogs

Sources: https://m3.material.io/components/dialogs/overview, /specs, /guidelines, /accessibility

**When to use.** Only for high-importance prompts that block the app: critical information, a decision, or confirming a risky action such as deleting. For low-importance messages, use a snackbar. A full-screen dialog is for multi-step input tasks on phones. [page]

**Basic dialog measurements** [page, https://m3.material.io/components/dialogs/specs]:
- Corner radius 28dp. Width 280–560dp. Height dynamic.
- Padding 24dp on all sides.
- Icon 24dp, with 16dp between icon and title. With an icon, content is centre-aligned; without, start-aligned.
- 16dp between title and body; 24dp between body and actions; 8dp between buttons.
- Divider 1dp.
- Headline Headline small; body Body medium [token].

**Full-screen dialog measurements** [page]: 0dp radius; 56dp header; 24dp close icon; 56dp bottom action bar; 24dp padding at the top and sides; 8dp between elements.

**Colour.** Container surface container high; icon secondary; headline on surface; body on surface variant; buttons primary; scrim. [page]

**Rules.**
- The headline is a specific question, with no apology, alarm or "Are you sure?".
- At most two actions: confirm plus dismiss, or a single acknowledgement. No third "Learn more".
- Text buttons sit at the trailing edge, with confirm closest to the edge. Stack them only for long labels, with confirm on top.
- Disable confirm until a required choice is made. Never disable dismiss.
- If the content scrolls, the title and buttons stay pinned.
- In a full-screen dialog, Save is clear about what happens and is never disabled. Closing with unsaved changes asks to discard in a basic dialog.
- Field errors appear inline; general errors appear in a basic dialog.
[page]

**Motion.** Enter and exit transition. A FAB can container-transform into a full-screen dialog. [page]

**Accessibility.** Focus moves to the first interactive element and is trapped inside. Tab and Shift+Tab cycle; Escape closes. The label is the headline. At 200% text, the headline fits in four lines. [page]

### Lists

Sources: https://m3.material.io/components/lists/overview, /specs, /guidelines, /accessibility

**When to use.** Scannable vertical indexes for finding an item and acting on it, or for choosing discrete items. On phones, lists run edge to edge, and tapping an item opens a detail page. [page]

**Variants.** The expressive list (December 2025) is recommended. It has a standard or segmented style, highlighted selection, and leading, content and trailing slots. The baseline list is still available. [page]

**Anatomy.** The container and label text are required. Optional: overline, supporting text (1–3 lines), trailing text (metadata such as a date or count), a leading avatar, icon, image or video, a trailing icon (status only, not interactive), a trailing icon button, a selection control, and a divider. Keep every element in the same position in every row. [page]

**Measurements.**
- Baseline item height is set by its tallest element: 56, 72 or 88dp. [page]
- Content is centred vertically, or top-aligned when the item is 88dp or taller or has three or more lines. [page]
- Label 16dp from the leading edge; leading element 16dp from the leading edge. [page]
- Leading icon top padding 8dp, or 12dp when the item is 88dp or taller. [page]
- Trailing element 16dp before it and 24dp after it. [page]
- Divider: 0dp padding above and below; inset 16dp before and 24dp after. [page]
- Targets 48dp. [page]
- Expressive corners: 4dp inner and 16dp outer when unselected; 16dp all round when selected. [page]
- Type: label Body large, supporting text Body medium, trailing text Label small. Leading icon 24dp, avatar 40dp, leading image 56dp. Gap between segmented items 2dp. [token]

**Colour.** Surface; on surface (label); on surface variant (supporting text and icons); outline variant (divider); primary container with on primary container (selected). [page]

**Selection modes,** one per list:
- **Single-action:** the whole row does one thing.
- **Multi-action:** a primary area plus 2–3 trailing actions.
- **Single-select:** radio buttons.
- **Multi-select:** checkboxes or switches.
- **Non-interactive.**
Use only one selection interaction per item. [page]

**Separation.** Contained (segmented) lists use gaps. Use dividers only for uncontained or complex lists. [page]

**Motion.** Expand and collapse uses a container transform. Swipe to reveal is Android Views only; the primary action sits at the end, and a full swipe triggers it. [page]

**Accessibility.**
- Show selection with two cues, for example a fill plus a leading check.
- Swipe actions need an alternative: a more button, double tap or long press.
- Focus goes to the first item, or to the selected item. Arrow keys move and wrap; Space or Enter selects.
- The label is the label text plus the supporting text. A single-select item has the radio button role; a multi-select item has the checkbox role.
- Custom slots are not accessible by default and must keep standard padding and 48dp targets.
[page]

### Badges

Sources: https://m3.material.io/components/badges/overview, /specs, /guidelines, /accessibility

**When to use.** A notification, count or status on a navigation destination or an icon. Use the small dot for "unread" and the large badge for a count. Hide a navigation badge once its destination is selected. [page]

**Measurements** [page, https://m3.material.io/components/badges/specs]:
- Small: 6×6dp, 3dp radius, offset 6×6dp from the icon's top trailing corner.
- Large: 16dp high, 8dp radius, 4dp inner padding, offset 14×12dp. At four characters it is 16×34dp.
- At most four characters, including "+", for example "999+".
- Label Label small [token].

**Colour.** Error with on error. Do not change it; if you must, keep 3:1. [page]

**Placement.** Inside the icon bounds at the top trailing corner, mirrored for right-to-left. Never over the icon and never moved arbitrarily. In tight places such as app bars, use the small badge. When text follows the icon, put a large badge at the trailing edge. [page]

**Accessibility.** Read after the destination: the number for a count, "New notification" for a dot. [page]

### App bars

Sources: https://m3.material.io/components/app-bars/overview, /specs, /guidelines, /accessibility

**When to use.** The page title and navigation at the top, with one or two essential actions. Put more actions in a toolbar; avoid an overflow menu. [page]

**Variants.**
- **Search app bar:** home pages where search is key.
- **Small:** dense layouts, or when scrolled.
- **Medium flexible** and **large flexible:** larger headlines that wrap to two lines.
[page]

**Anatomy.** Container, leading button (back arrow or menu), headline, optional subtitle, and up to two trailing icon buttons with the most-used first. An image or logo can replace the headline in a small app bar. One trailing action may be a filled or tonal icon button, default or wide; never more than one. [page]

**Type.**
- Headline: Search Body large; Small Title large; Medium flexible Headline medium; Large flexible Display small. [page]
- Subtitle: Small Label medium; Medium flexible Label large; Large flexible Title medium. [page]
- Do not resize the headline. Do not wrap it in a small app bar. Never truncate it. [page]

**Measurements.** Square corners. Default height, never shorter. Full window width. [page] The pixel values are image-only. Small app bar 64dp high, with 4dp padding at each side around 48dp icon-button targets, and the title 16dp from the leading edge when there is no leading icon [token]. Medium flexible 112dp, or 136dp with a subtitle; large flexible 120dp, or 152dp with a subtitle [token].

**Colour and scroll.** At rest the app bar matches the surface. On scroll it fills with surface container; there is no shadow. Alternatively it can stay transparent on scroll, with the icon buttons given filled containers. It can hide on scroll and reappear. Medium and large flexible app bars compress into a small app bar on scroll. [page]

**Accessibility.** Initial focus lands on the leading button. The headline's label matches its text and may add context. Icon buttons are labelled by their action. Search text has 3:1 contrast with its container. [page]

### Dividers

Sources: https://m3.material.io/components/divider/overview, /specs, /guidelines, /accessibility

**When to use.** Only when open space cannot group the content. Use them to group, not to separate every item. Full-width dividers separate sections, or interactive areas from non-interactive ones. Inset dividers separate related items. Lists with a repeating layout often need no divider. [page]

**Measurements.** Thickness 1dp [page, as dialog divider height]. Full-width 100%. Inset 16dp before and 0dp after. Middle inset 16dp on both sides. 4dp to supporting text. 8dp right margin and 8dp bottom margin. [page]

**Colour.** Outline variant. Dividers are decorative and have no contrast minimum. [page]

### Others in this range (brief)

- **Carousel** (https://m3.material.io/components/carousel/specs, /guidelines, /accessibility):
  - Item radius 28dp; 16dp padding at the sides, 8dp at top and bottom, 8dp between items; small items 40–56dp.
  - The full-screen layout has 0dp padding and 16dp between items.
  - Snap-scroll except for uncontained layouts.
  - Accessibility: a "Show all" button (4dp padding) or an arrow icon button (48dp) beside the header. Labels read the position and total ("item 2 of 8").
  - Reduced motion: no parallax and equal-size items.
- **Checkbox** (https://m3.material.io/components/checkbox/specs): 18dp box, 2dp radius, 18dp icon, 40dp state layer, 48dp target. The adjacent label stays on surface and is also a tap target.
- **Date pickers** (https://m3.material.io/components/date-pickers/guidelines, /accessibility):
  - Full-screen modal on phones. Swipe horizontally for months.
  - Typed entry is always available. Format the date after entry; no input masks; accept many separators.
  - 48dp targets; date contrast 4.5:1.
  - Announce full dates, for example "Monday, August 17".
- **Loading indicator, accessibility** (https://m3.material.io/components/loading-indicator/accessibility): indicator contrast 3:1 (the container is exempt). Progress-bar role with a purpose label such as "Refreshing page". Pull to refresh needs a button alternative.

---

## c. Rules for Ting

NitroUI has no Material components. Each rule below names the M3 component, the exact numbers to build it from `View`, `Text`, `TextInput`, `Image`, `ScrollView`, `List`, gestures and animations, and the source.

### Colour mapping on true black [Ting]

M3 roles mapped to Ting's black and white. These are proposals for the design-system owner; the contrast figures are computed.

| M3 role | Ting value | Note |
|---|---|---|
| surface, background | #000000 | |
| on surface | #FFFFFF | |
| on surface variant | #A3A3A3 | About 8.6:1 on black. |
| surface container low (sheets) | #121212 | Decorative separation only. |
| surface container high (dialogs) | #1C1C1C | Decorative separation only. |
| outline variant (dividers, decorative strokes) | #2E2E2E | About 1.5:1; allowed because dividers are decorative. |
| outline (interactive strokes) | #6B6B6B | About 3.9:1, which meets 3:1. |
| primary / on primary | #FFFFFF / #000000 | The single high-emphasis fill. |
| State layers | White at 8% hover, 10% focus, 10% press | |
| Disabled | Content white at 38%; container white at 10% | |

**Contrast consequence.** M3 measures a filled or tonal button's 3:1 contrast from its container (https://m3.material.io/components/buttons/accessibility). A grey container darker than about #595959 on #000000 does not reach 3:1. So:

- Ting's secondary buttons should follow the outlined or text rule: no fill, or a decorative fill, with the label or icon providing the ≥3:1 contrast. Stroke them with #6B6B6B or lighter.
- Only the one white primary uses a counted fill.

### Shared build rules [Ting, derived from the pages above]

- **Hit areas.** Every touchable view has at least a 48×48 hit area. Use hit-slop when the visible shape is smaller: 32 and 40 sizes, inline words, badges.
- **Press motion.** Animate `borderRadius` from the rest value to the pressed value in the corner table. Example for M: full (28) → 12; for a square M: 16 → 12. On release, return to the rest value. Use one spring from the motion tokens (part B); the pages here give no durations.
- **Toggles.** A toggle changes three things together: shape (round ↔ square), icon (outlined ↔ filled, or regular ↔ semibold), and colour. Never colour alone.
- **Accessibility.** Each icon-only control gets an accessibility label that names the action, plus a role. A toggle also exposes its selected or expanded state.
- **Reduced motion.** Under reduced motion, drop width reflow, parallax and container transforms. Keep the state change and use a cross-fade.

### 1. Live transcript (major thing: the transcript text)

- **No app bar.** This is the home screen and the transcript fills it. If a screen name is needed, the app's mark or a small Title large label at the top is enough (https://m3.material.io/components/app-bars/guidelines allows a logo in place of the title).
- **Transcript.** A `ScrollView` or `List` of utterance blocks:
  - Chinese line in very large white type, with the English line under it in on surface variant.
  - Speaker name in Label large, on surface variant, tappable to rename. Give it a 48-high hit area even though the text is short.
  - Use spacing between utterances, not dividers. Divider guidance prefers space when space can group (https://m3.material.io/components/divider/guidelines). Lists guidance says a repeating layout needs no divider.
- **Tappable words.** Words carry a state (New, Heard, Practising, Known). Show the state with a second cue besides colour, such as a dotted, solid or no underline, and weight. This follows the "more than colour" rule (https://m3.material.io/components/lists/accessibility). Each word needs an accessibility label of the form "{hanzi}, {pinyin}, {state}".
  - Inline words cannot have 48dp-tall boxes without spacing the lines apart. Use a line height of at least 44 and extend each word's hit area vertically to the line box. See Tensions.
- **Bottom controls.** One standard button group, M size, all one size and shape (https://m3.material.io/components/button-groups/specs):
  - Container height 56. Inner padding 8 between buttons.
  - The group is centred, with 16 from the screen edges and 16 above the bottom safe area.
  - **Primary: listen on/off.** A toggle icon button, M wide, 72×56, icon 24. Filled white with a black icon. At rest it is round (radius 28); pressed radius 12; while listening it is square (radius 16) with a filled icon. Accessibility: label "Listening", role button, state on or off.
  - **Secondary** (for example ear swap or the "more" menu): standard or outlined icon buttons, M default 56×56, icon 24, white icon. If outlined, stroke 1 in #6B6B6B. Round, with pressed radius 12.
  - **Press motion.** The pressed button widens and its neighbours narrow briefly. The page gives no amount; choose it in the motion spec and keep the group width fixed so the layout never shifts.
- **No FAB** on this screen. The listen toggle is the primary action, and a FAB would be a second competing primary (https://m3.material.io/components/floating-action-button/guidelines: one per screen).
- **Connection or key errors.** Show them inline above the controls in error colour, with the fix. Use a dialog only if the error blocks everything; for example, a missing API key could be a basic dialog with one acknowledgement that leads to Settings (https://m3.material.io/components/dialogs/guidelines).

### 2. Word detail sheet (major thing: one word)

A modal bottom sheet (https://m3.material.io/components/bottom-sheets/specs, /guidelines, /accessibility).

**Container.**
- Full width (390 on iPhone 14, which is under 640).
- Top corners 28, bottom corners 0. Background #121212 (surface container low).
- Scrim: black at about 32%. Tapping the scrim closes the sheet.

**Handle.**
- A 32×4 pill, colour #A3A3A3 (on surface variant), centred, with 22 above and below. The top 48 of the sheet is the handle's touch zone.
- Tapping the handle cycles between half height and full height. Accessibility: role button, label "Resize" or "Close".

**Height and gestures.**
- Opens at no more than 50% of the screen height and can be pulled to full height. Content scrolls inside once the sheet is at full height.
- Swipe down closes.
- At full height, show a close icon button: S, 40 visible, 48 target, at the top trailing edge.

**Content,** with 24 side padding:
- Hanzi in display size; pinyin; meaning in Body large.
- One actions row, a standard button group, S size:
  - Play: icon button S, 40×40, icon 24, standard style.
  - Add to practice: toggle icon button S. Outlined bookmark icon when off, filled when on, and the shape goes from round to square when on.
  - Mark known: text button S, 40 high, 16 padding, Label large.
  - Inner padding between buttons 12 (the S value).
- Example sentences: a non-interactive list, Body medium, with 16 between items and no dividers.

**Accessibility.** Focus moves into the sheet and returns to the word on close.

### 3. Review cards (major thing: the current card)

- **Do not use a card container on a black page.** The card guidance itself says not to force content into cards when space does the job (https://m3.material.io/components/cards/guidelines). If a surface is needed for the flip, use one filled-card-style surface: radius 12, padding 16, #121212.
- **One card at a time.** The card is directly actionable: tap to reveal. Because of that, it contains no buttons; M3 forbids actions on an actionable surface (https://m3.material.io/components/cards/accessibility).
- **Rating actions** sit below the card in one standard button group, M size: 56 high, 8 between buttons, 16 screen margins.
  - Four options: Again, Hard, Good, Easy. All the same size and shape.
  - Good is the one filled white button (24 padding, Title medium).
  - The others are text or outlined buttons, with label contrast at least 3:1.
  - Labels are one word, in sentence case.
- **Swipe to rate** is allowed: one swipe action per card, nothing swipeable inside the card. The buttons are the single-pointer alternative, which is required (https://m3.material.io/components/cards/guidelines, /accessibility).
- **Reveal motion.** A container transform is reserved for hero moments; use a simple cross-fade or flip. Under reduced motion, cross-fade.

### 4. Speaking practice (major thing: the prompt and the record control)

- **Record control.** A toggle icon button at L (96 high, icon 32) or XL (136, icon 40), default width.
  - Filled white with a black microphone icon. Round at rest, pressed radius 16, square while recording (radius 28).
  - The icon goes from outlined to filled. Accessibility: label "Record", state on or off.
  - This is the screen's hero action. M3 allows mixed sizes only for hero moments (https://m3.material.io/components/button-groups/guidelines).
- **Secondary controls** (replay my attempt, hear native, skip): S or M standard icon buttons beside it in the same standard group, with the record button as the centre item.
- **Suggested reply.** One quiet line of plain text in on surface variant. Do not use a single suggestion chip; M3 forbids single chips (https://m3.material.io/components/chips/guidelines). If several replies are offered, they may become a suggestion chip set: 32 high, radius 8, 16 padding, stroke #6B6B6B, 8 apart, 48 targets.
- **Tone result.** Shown as content, not as a badge.

### 5. Conversation history (major thing: the list of sessions)

- **App bar.** Small app bar:
  - Leading back icon button: 48 target, 24 icon.
  - Headline in Title large, start-aligned, not truncated.
  - At most one trailing action (search). Transparent at rest; fills with surface container on scroll. In Ting, consider keeping it transparent on black. Square corners. [height 64, token]
- **List.** Edge-to-edge, single-action rows that open the detail page (https://m3.material.io/components/lists/guidelines, /specs):
  - Two-line row 72 high: label (speaker names or first line) in Body large, white; supporting text (one line of the conversation) in Body medium, #A3A3A3, truncated to one line; trailing text (time) in Label small, #A3A3A3.
  - 16 leading, 16 before the trailing element, 24 trailing.
  - Separate rows with spacing or, at most, an inset divider (1, #2E2E2E, inset 16 and 24). Do not use segmented boxes.
- **Delete.** Long press opens a small menu or sheet with Delete. A swipe is optional and needs this alternative (https://m3.material.io/components/lists/accessibility).
- **Confirm delete-all** with a basic dialog: radius 28, 24 padding, a headline such as "Delete all conversations?", two text buttons at the trailing edge (Cancel, then Delete closest to the edge), 8 between them.
- **No counts or badges** for empty states.

### 6. Settings (major thing: the list of settings)

- **App bar.** Small app bar with back and the title "Settings".
- **Settings list** (single-line rows 56 high, two-line 72):
  - Owner's ear: Left or Right as a connected button group, S size. Two toggles, single-select, selection required; 2 between them; outer corners full; inner corners 8; 48 targets; 48 minimum width. The selected side shows a filled icon or a check plus the fill, which gives two cues (https://m3.material.io/components/button-groups/specs, /guidelines).
  - API key: a row that shows its current value ("Set" or "Not set") and opens an input screen or sheet. The text field rules are in part B.
  - On/off settings: trailing switch rows. Switch specs are in part B.
- **Rarely used settings** sit at the bottom of the list, not on the home screen.

### Where not to use the components in this range

- **Badges:** none. Ting has no navigation destinations with counts. Word state lives in underline and weight.
- **FAB menu:** none. It conflicts with toolbars and button groups, and Ting has no set of 2–6 creation actions.
- **Carousel and date pickers:** not needed.
- **Elevated styles:** shadows are invisible on #000000 and imply a glow. Do not use them.

---

## d. Tensions with the owner's minimal-ui rules

Noted, not resolved. The minimal-ui rules come from the owner's minimal-ui skill.

1. **Expressive segmented lists vs. no box per item.** M3 Expressive recommends contained, segmented list items with gaps and a filled selected item (https://m3.material.io/components/lists/guidelines, /specs). Minimal-ui forbids a pill, tile or box around each list row, and a filled box marking the active item.
2. **Toggle selection uses a filled container and a shape change.** M3 marks selected toggles and connected-group items with a filled container (https://m3.material.io/components/buttons/specs, /button-groups/specs). Minimal-ui says to mark selection with ink, weight or a check, not a filled box. M3's own two-cue rule (an outlined-to-filled icon or a check) agrees with minimal-ui. The fill is the disputed part.
3. **Connected button groups are a row of boxed segments.** The 2dp gaps make one container per option (https://m3.material.io/components/button-groups/specs). Minimal-ui counts each bordered or filled item as a surface.
4. **Chips are a bordered pill per item.** M3 also requires a second "this is interactive" cue: a label before the set such as "Select type", page context, or a darker outline (https://m3.material.io/components/chips/accessibility). Minimal-ui forbids explanatory labels and a box per choice. Minimal-ui's own reference example does show small suggestion chips under the composer as a minor support.
5. **3:1 contrast for filled and tonal containers vs. quiet secondary controls.** On #000000, a grey container must be at least about #595959 to count (https://m3.material.io/components/buttons/accessibility). Minimal-ui wants secondary controls to barely register and forbids coloured fills on secondary buttons. Both are satisfiable only if secondary buttons are outlined or text style, which shifts the contrast to the label.
6. **48dp targets vs. inline tappable words in a very large transcript.** M3 requires 48×48dp for every target (https://m3.material.io/components/icon-buttons/accessibility, /lists/specs). Tappable words inside running text, as in the owner's reference look, cannot each meet that without loose line spacing or hit areas that overlap.
7. **Word-state colour coding vs. one accent.** The owner asked for colour coding of New, Heard, Practising and Known words. Minimal-ui allows colour only to find what matters and the brief says one accent at most. M3 requires a non-colour second cue for any state (https://m3.material.io/components/lists/accessibility). Minimal-ui says the owner's newest explicit decision wins; which decision is newest is the coordinator's call.
8. **Screen name.** Minimal-ui keeps "a short way to tell where you are" on every screen. M3 app bars give that, but the transcript screen as designed has no app bar. A small logo in place of the title is an M3-sanctioned middle ground (https://m3.material.io/components/app-bars/guidelines).
9. **Badges use Error red for counts.** The default badge colour is Error (https://m3.material.io/components/badges/specs). Minimal-ui reserves colour for things that need attention and forbids decorative badges and zero counts. A badge for "new words this session" would collide with both.
10. **Things placed over the title.** The M3 list anatomy includes an **overline** above the label (https://m3.material.io/components/lists/specs). Large app bars can place a logo **above** the headline (https://m3.material.io/components/app-bars/guidelines). Minimal-ui forbids anything above a title.
11. **Dividers.** M3 offers full-width and inset dividers for cards, sheets, dialogs and lists (https://m3.material.io/components/divider/guidelines). Minimal-ui lists dividers that only separate as a "must not". M3's own guidance agrees in part: use them only when space cannot group, and not for repeating list items.
12. **Dialog supporting text and chip-group labels** can drift into explanation. M3 dialogs carry supporting text (https://m3.material.io/components/dialogs/specs). Minimal-ui allows only text that states a blocked reason, an error, a fix or a safety boundary. A delete-confirmation sentence passes; a "here's what this does" sentence does not.
13. **Carousel "Show all" requirement.** If Ting ever adds a carousel, M3 requires a visible "Show all" button or arrow (https://m3.material.io/components/carousel/accessibility). That adds a control minimal-ui might remove.
14. **The drag handle passes minimal-ui's removal test visually but is an accessibility requirement.** M3 needs the handle, or a resize button, as the single-pointer resize alternative and as the focusable control (https://m3.material.io/components/bottom-sheets/accessibility). Removing it breaks accessibility.
15. **Standard button-group width reflow** is motion that exists for expression, not information (https://m3.material.io/components/button-groups/guidelines). Minimal-ui does not address motion directly. The brief asks for Material 3 Expressive ideas, so it is compatible, but it adds motion the removal test could question.
