# M3 components digest, part B (loading indicator → tooltips)

Source: the saved text of m3.material.io, component files 72–150 of the 150 sorted component files (79 files, 20 components). Every file below was read in full. Another digest covers component files 1–71 (the components alphabetically before loading indicator, including **button groups / connected button groups**, buttons, icon buttons, FAB, bottom sheets, dialogs, chips, cards, lists).

## How to read the numbers

- **[page]**: the value is printed in the saved page text.
- **[token, not in capture]**: the saved page shows the measurement only as an image or a collapsed token table, so the number is not in the text. The value given is the published M3 token value as I know it. Check it against the live page before treating it as final.
- 1dp = 1pt on iOS. Every size here can be used as a NitroUI `View` style value directly.
- Most spec pages hold their real numbers in collapsed token tables and measurement images. The capture kept the table headings but not the rows, so several components (navigation bar, vertical menu, snackbar, floating toolbar, rich/plain tooltip shape) have fewer printed numbers than the live site.

---

## a. Pages read

| # | URL | One-line takeaway |
|---|---|---|
| 72 | https://m3.material.io/components/loading-indicator/guidelines | Under 200ms: no indicator. 200ms–5s: loading indicator. Over 5s: progress indicator. Never turn a loading indicator into a determinate bar. |
| 73 | https://m3.material.io/components/loading-indicator/overview | Expressive (May 2025) shape-morph indicator that replaces most indeterminate circular indicators; contained or uncontained. |
| 74 | https://m3.material.io/components/loading-indicator/specs | 48dp default with a 38dp shape; colours primary, or on-primary-container on a primary-container circle. |
| 75 | https://m3.material.io/components/menus/accessibility | First item gets focus on open; selected items need a second cue (checkmark), not only colour; 48dp targets; one action per item. |
| 76 | https://m3.material.io/components/menus/guidelines | Temporary list of actions; standard vs vibrant colour; gaps or dividers to group; on compact screens a bottom sheet can replace a menu. |
| 77 | https://m3.material.io/components/menus/overview | Nov 2025: vertical menus (rounded, standard/vibrant, more selection states) recommended over baseline. |
| 78 | https://m3.material.io/components/menus/specs | Baseline menu numbers: 112–280dp wide, 48dp rows, 12dp padding, 24dp icons, 4dp radius. Vertical menu numbers are image-only. |
| 79 | https://m3.material.io/components/navigation-bar/accessibility | Selected item: filled icon + bold label; labels must stay fully visible up to 2× text size. |
| 80 | https://m3.material.io/components/navigation-bar/guidelines | 3–5 top-level destinations, always labelled, fixed positions; re-tap scrolls to top; no swipe between destinations. |
| 81 | https://m3.material.io/components/navigation-bar/overview | Flexible (shorter) nav bar replaces the baseline one; active label colour is secondary. |
| 82 | https://m3.material.io/components/navigation-bar/specs | Colour roles and state-layer percentages (8/10/10%); heights are image-only. |
| 83 | https://m3.material.io/components/navigation-drawer/accessibility | Drawer is no longer recommended; scrim tap closes; filled icon for the selected destination. |
| 84 | https://m3.material.io/components/navigation-drawer/guidelines | Replaced by the expanded navigation rail; modal drawer for compact screens if used at all. |
| 85 | https://m3.material.io/components/navigation-drawer/overview | Not recommended since May 2025. |
| 86 | https://m3.material.io/components/navigation-drawer/specs | 360dp wide, 56dp indicator with 28dp radius, 28dp side padding. |
| 87 | https://m3.material.io/components/navigation-rail/accessibility | Target spans the full rail width; filled icon when active; labels to 2× text size. |
| 88 | https://m3.material.io/components/navigation-rail/guidelines | Medium and larger windows only; compact windows always use a navigation bar. |
| 89 | https://m3.material.io/components/navigation-rail/overview | Collapsed and expanded rails replace the baseline rail and the drawer. |
| 90 | https://m3.material.io/components/navigation-rail/specs | Colour roles and states; measurements image-only. |
| 91 | https://m3.material.io/components/progress-indicators/accessibility | 3:1 contrast for the active indicator; stop indicator required when the track is under 3:1; label "Loading news article"-style. |
| 92 | https://m3.material.io/components/progress-indicators/guidelines | Linear on an edge, circular centred; one indicator per group; 4dp stop dot; wavy shape optional; indeterminate→determinate allowed. |
| 93 | https://m3.material.io/components/progress-indicators/overview | Expressive adds configurable thickness and a wavy shape. |
| 94 | https://m3.material.io/components/progress-indicators/specs | Default track thickness 4dp; linear inset 4dp from the edge; primary on secondary-container. |
| 95 | https://m3.material.io/components/radio-button/accessibility | Label or circle both select; never lower targets below 48dp by default. |
| 96 | https://m3.material.io/components/radio-button/guidelines | Single choice from 5 or fewer options, stacked vertically, one preselected, takes effect immediately. |
| 97 | https://m3.material.io/components/radio-button/overview | Selected items more prominent; labels scannable. |
| 98 | https://m3.material.io/components/radio-button/specs | Icon 20dp, state layer 40dp, target 48dp; label stays on-surface whatever the state. |
| 99 | https://m3.material.io/components/scroll-fields/accessibility | Must also allow keyboard entry; inactive values need 48dp-tall targets. |
| 100 | https://m3.material.io/components/scroll-fields/guidelines | Wheel for numbers; snaps to centre; min widths 100/144/186dp; corner radius at least 16dp. |
| 101 | https://m3.material.io/components/scroll-fields/overview | New expressive component; finite or looping lists. |
| 102 | https://m3.material.io/components/scroll-fields/specs | Colour roles (surface-container-lowest, outline, on-surface, primary); measurements image-only. |
| 103 | https://m3.material.io/components/search/accessibility | Hint text is the accessibility label; announce suggestions when they appear; iOS role is search field. |
| 104 | https://m3.material.io/components/search/guidelines | Bar at the top of searchable content; focused search is full-screen on phones; at most 2 trailing icons; back releases focus. |
| 105 | https://m3.material.io/components/search/overview | Search bar and search view merged into "search"; contained style recommended; bar widens on focus. |
| 106 | https://m3.material.io/components/search/specs | 56dp tall, 360–720dp wide, margins 24dp unfocused → 12dp focused, avatar 30dp. |
| 107 | https://m3.material.io/components/segmented-buttons/accessibility | No longer recommended; use connected button group. Checkmark plus colour for selection; 3:1 outline. |
| 108 | https://m3.material.io/components/segmented-buttons/guidelines | 2–5 segments, fully rounded, all icons or all text, never wrap; icon becomes a checkmark when selected. |
| 109 | https://m3.material.io/components/segmented-buttons/overview | Replaced by connected button group (May 2025); was 40dp tall. |
| 110 | https://m3.material.io/components/segmented-buttons/specs | 40dp tall, 1dp outline, min 12dp side padding, 8dp between icon and label, 48dp target. |
| 111 | https://m3.material.io/components/side-sheets/accessibility | Always include a close button; role Dialog. |
| 112 | https://m3.material.io/components/side-sheets/guidelines | Mainly tablet/desktop; modal side sheet on phones; vertical scroll only. |
| 113 | https://m3.material.io/components/side-sheets/overview | Modal side sheets have a 16dp corner radius. |
| 114 | https://m3.material.io/components/side-sheets/specs | 24dp padding, 400dp max width, 72dp action row, 16dp detached margin. |
| 115 | https://m3.material.io/components/sliders/accessibility | Handle narrows and the value appears on press; stop indicator or end icons for 3:1 end contrast. |
| 116 | https://m3.material.io/components/sliders/guidelines | Changes take effect live; standard/centered/range; sizes XS–XL; inset icon only on M and larger. |
| 117 | https://m3.material.io/components/sliders/overview | Expressive adds vertical orientation, five sizes, inset icon. |
| 118 | https://m3.material.io/components/sliders/specs | Track 16/24/40/56/96dp; handle 4dp wide, 44–108dp tall; value label 48×44dp. |
| 119 | https://m3.material.io/components/snackbar/accessibility | Announce politely, never take focus; with an action, don't auto-dismiss; 4–10s otherwise. |
| 120 | https://m3.material.io/components/snackbar/guidelines | One at a time, one action at most, no icons, bottom of screen above FABs and toolbars, 48→64dp tall on phones. |
| 121 | https://m3.material.io/components/snackbar/overview | Either temporary or persists until acted on. |
| 122 | https://m3.material.io/components/snackbar/specs | Colours: inverse-surface container, inverse-on-surface text, inverse-primary action. Sizes image-only. |
| 123 | https://m3.material.io/components/split-button/accessibility | Each half needs a 48×48dp target; trailing half announces expanded/collapsed and "More … options". |
| 124 | https://m3.material.io/components/split-button/guidelines | Main action + menu of related actions; trailing chevron rotates 180°; menu sits 4dp away, aligned to the trailing half. |
| 125 | https://m3.material.io/components/split-button/overview | New expressive component; sizes XS–XL; elevated/filled/tonal/outlined. |
| 126 | https://m3.material.io/components/split-button/specs | XS tokens printed: 32dp tall, 2dp gap, 4dp inner corners, full outer corners; inner corner per size 4/4/4/8/12dp. |
| 127 | https://m3.material.io/components/switch/accessibility | Handle grows on press; label is the accessibility name; 48dp targets. |
| 128 | https://m3.material.io/components/switch/guidelines | Standalone on/off settings that apply immediately; opposing options use a connected button group instead. |
| 129 | https://m3.material.io/components/switch/overview | Taller, wider track than M2; optional icon in the handle. |
| 130 | https://m3.material.io/components/switch/specs | Track 52×32dp, 2dp outline; handle 16 → 24 → 28dp; target 48dp. |
| 131 | https://m3.material.io/components/tabs/accessibility | Don't loop scrollable tabs; keep 48dp targets; descriptive label for icon-only tabs. |
| 132 | https://m3.material.io/components/tabs/guidelines | Related content at one level; full-width equal sections; underline + colour marks the active tab; 4 tabs max. |
| 133 | https://m3.material.io/components/tabs/overview | Primary and secondary tabs; icons and labels vertically centred. |
| 134 | https://m3.material.io/components/tabs/specs | 48dp (text) or 64dp (icon+text) tall; indicator 3dp primary / 2dp secondary, min 24dp long, 2dp inset. |
| 135 | https://m3.material.io/components/text-fields/accessibility | Accessibility label = field label; error text gets the alert role; trailing icon labels describe the action ("Show password"). |
| 136 | https://m3.material.io/components/text-fields/guidelines | Filled or outlined; label always visible; error text replaces supporting text; error icon strongly recommended. |
| 137 | https://m3.material.io/components/text-fields/overview | State visible at a glance; brief labels and errors. |
| 138 | https://m3.material.io/components/text-fields/specs | 56dp tall, 16dp side padding (12dp with icons), 16dp icon-to-text, 4dp to supporting text. |
| 139 | https://m3.material.io/components/time-pickers/accessibility | Always offer text input; 48dp targets; field roles differ per picker (rotor, toggle, text input). |
| 140 | https://m3.material.io/components/time-pickers/guidelines | Scroll picker inline, dial picker modal only; use a button group or menu for preset times. |
| 141 | https://m3.material.io/components/time-pickers/overview | Oct 2026 expressive update adds the scroll time picker. |
| 142 | https://m3.material.io/components/time-pickers/specs | Baseline input field 96×72dp, dial 256dp, dial handle 48dp; expressive measurements image-only. |
| 143 | https://m3.material.io/components/toolbars/accessibility | Toolbar itself has no interactions; on mobile it can be a generic container. |
| 144 | https://m3.material.io/components/toolbars/guidelines | Docked (global) or floating (contextual); never with a nav bar; emphasise one action; 16dp margin; 48dp targets. |
| 145 | https://m3.material.io/components/toolbars/overview | Docked toolbar replaces the bottom app bar; floating toolbar can pair with a FAB. |
| 146 | https://m3.material.io/components/toolbars/specs | All toolbars 64dp tall, centre-aligned, min 16dp outside padding. Standard and vibrant colour roles. |
| 147 | https://m3.material.io/components/tooltips/accessibility | Tooltip role; never hide crucial info; never trap focus. |
| 148 | https://m3.material.io/components/tooltips/guidelines | Plain tooltip labels icon-only buttons (tap-and-hold on mobile); 4dp/8dp gap; gone 1.5s after leaving. |
| 149 | https://m3.material.io/components/tooltips/overview | Plain and rich variants; rich ones have rounder corners. |
| 150 | https://m3.material.io/components/tooltips/specs | Plain 24dp tall, 8dp padding, inverse colours; rich 12/8/16dp padding. |

The # column is the file's position in the sorted list of component files. One row per file, 79 rows.

Empty or stub files: none. Every file has real text. Thin files (measurements only as images or collapsed token tables): loading-indicator/specs, navigation-bar/specs, navigation-rail/specs, progress-indicators/specs, scroll-fields/specs, snackbar/specs, toolbars/specs (floating part), menus/specs (vertical menu part), time-pickers/specs (expressive part), tooltips/specs (shape and type).

---

## b. Components

Cross-cutting facts that apply to everything below:

- **Targets:** 48×48dp minimum for every interactive element, even when the visible control is smaller ([menus a11y](https://m3.material.io/components/menus/accessibility), [split button a11y](https://m3.material.io/components/split-button/accessibility), [toolbars guidelines](https://m3.material.io/components/toolbars/guidelines)). Don't apply density by default ([switch a11y](https://m3.material.io/components/switch/accessibility), [radio a11y](https://m3.material.io/components/radio-button/accessibility), [tabs a11y](https://m3.material.io/components/tabs/accessibility), [text fields guidelines](https://m3.material.io/components/text-fields/guidelines)).
- **Non-text contrast:** 3:1 for indicators, outlines, track ends and icons against their container ([progress a11y](https://m3.material.io/components/progress-indicators/accessibility), [nav bar guidelines](https://m3.material.io/components/navigation-bar/guidelines), [segmented a11y](https://m3.material.io/components/segmented-buttons/accessibility), [sliders a11y](https://m3.material.io/components/sliders/accessibility)).
- **Selection never by colour alone:** add a checkmark, a filled icon or a weight change ([menus a11y](https://m3.material.io/components/menus/accessibility), [segmented a11y](https://m3.material.io/components/segmented-buttons/accessibility), [nav bar a11y](https://m3.material.io/components/navigation-bar/accessibility)).
- **State layers:** hovered 8%, focused 10%, pressed 10% of the content colour over the container ([nav bar specs](https://m3.material.io/components/navigation-bar/specs)). On Ting that means white at 10% over black or dark grey for pressed.
- **Wait-time ladder:** under 200ms show nothing; 200ms–5s loading indicator; over 5s progress indicator ([loading indicator guidelines](https://m3.material.io/components/loading-indicator/guidelines), [progress guidelines](https://m3.material.io/components/progress-indicators/guidelines)).
- **Type scale:** these pages almost never print type styles. Where a style is named below it is marked [token, not in capture]; the type scale itself is in the styles pages (other digest). Reference values used below: Label Large 14/20 weight 500, Label Medium 12/16 weight 500, Body Large 16/24, Body Medium 14/20, Body Small 12/16, Title Small 14/20 weight 500.

### Loading indicator (Ting uses it)

- **When:** a background process with unknown progress expected to take 200ms–5s. Recommended replacement for the indeterminate circular progress indicator. Never decorative; always means something is running. Not for processes that will become determinate: "Don't transition a loading indicator into a progress indicator." Used for pull-to-refresh. https://m3.material.io/components/loading-indicator/guidelines, https://m3.material.io/components/loading-indicator/overview
- **Anatomy:** active indicator (a looping shape-morph sequence through seven M3 shapes) and an optional container (a circle). Show the container when the indicator sits over other content, and for pull-to-refresh; omit it when it sits directly on a surface. https://m3.material.io/components/loading-indicator/guidelines
- **Measurements:** default 48dp box with a 38dp shape inside it [page]. Flexible size 24–240dp; the container-to-indicator ratio stays fixed when scaled; keep the default on phones [page]. https://m3.material.io/components/loading-indicator/specs, https://m3.material.io/components/loading-indicator/guidelines
- **Colour:** uncontained: active = primary. Contained: active = on-primary-container, container = primary-container. (The guidelines text says the active indicator changes "from primary to on-primary-container" when contained.) https://m3.material.io/components/loading-indicator/specs
- **Placement:** centred in the page or container that is loading; when loading more items, centred in the empty space where the new content will appear, never overlapping existing content; can sit inside a button whose action takes a few seconds. https://m3.material.io/components/loading-indicator/guidelines
- **Motion:** continuous shape morph to "capture attention". Pull-to-refresh: must pass a threshold before refreshing; reversing past the threshold cancels; stays visible until new content is visible; never scroll it off-screen. https://m3.material.io/components/loading-indicator/guidelines
- **Accessibility:** its own accessibility page (https://m3.material.io/components/loading-indicator/accessibility) is file 71, covered by the other digest. Until that is merged, apply the progress-indicator rule: progressbar role and a label naming the process and the content ("Refreshing page"). https://m3.material.io/components/progress-indicators/accessibility

### Progress indicators (Ting uses them)

- **When:** show status of an ongoing process (loading an app, submitting, saving). Determinate when progress is known, indeterminate when not; switch from indeterminate to determinate as information arrives. One indicator for a group, never one per item. Over 5s → progress indicator. Use one variant for a given process everywhere in the product. https://m3.material.io/components/progress-indicators/guidelines
- **Variants:** linear (best on the edge of a container) and circular (best centred in an element). https://m3.material.io/components/progress-indicators/guidelines
- **Anatomy:** active indicator, track, stop indicator. At low percentages the active indicator first appears as a dot. Shape: flat or wavy (wavy raises the overall height; less visible at small sizes). https://m3.material.io/components/progress-indicators/guidelines
- **Measurements:**
  - Track thickness: 4dp default, configurable in Expressive [page]. https://m3.material.io/components/progress-indicators/specs
  - Stop indicator: 4dp circle at the end of a linear determinate indicator; not used for indeterminate or circular [page]. Required whenever the track has under 3:1 contrast with its container or the surface behind. https://m3.material.io/components/progress-indicators/guidelines
  - Linear: spans the width of its element, inset 4dp minimum at each end; not used in elements narrower than 40dp [page]. https://m3.material.io/components/progress-indicators/guidelines, https://m3.material.io/components/progress-indicators/specs
  - Circular: 24–240dp [page]; default 40dp diameter with a 4dp stroke [token, not in capture]. Gap between active indicator and track 4dp [token, not in capture]. Wave measured by amplitude (rest line to peak centre) and wavelength (peak to peak); values image-only.
- **Colour:** active indicator and stop indicator = primary; track = secondary-container. Inside a button: active indicator takes the button's icon/label colour and the track is removed, for 3:1. https://m3.material.io/components/progress-indicators/specs, https://m3.material.io/components/progress-indicators/accessibility
- **Placement:** linear on the edge of the loading container (or the animating edge if the container changes shape); at the top of the page for whole-page loading; circular centred on the loading element or in the empty space for new items. In very small buttons use the flat shape. Don't put indicators on every button in a list. https://m3.material.io/components/progress-indicators/guidelines
- **Motion:** linear animates leading → trailing; circular from the top, clockwise. Indeterminate grows and shrinks along the track. Mirror linear for RTL; circular is not mirrored. https://m3.material.io/components/progress-indicators/guidelines
- **Accessibility:** active indicator ≥3:1 against most backgrounds; progressbar role; label = process + content ("Loading news article", "Loading my episodes"). https://m3.material.io/components/progress-indicators/accessibility

### Menus (Ting uses them)

- **When:** a temporary set of actions or choices; anything that must be always visible belongs in a toolbar instead. Takes less space than radio buttons or chips. Uses: overflow menus, text-field dropdowns, select menus, context menus (secondary click / press-and-hold). On compact screens consider a bottom sheet instead, for more room and longer labels. https://m3.material.io/components/menus/guidelines, https://m3.material.io/components/menus/overview
- **Variants:** vertical menu (Expressive, recommended: rounded corners, standard/vibrant colour, richer selection states, submenu motion) and baseline menu (square-ish 4dp corners). Colour mappings: standard (surface-based, low emphasis) and vibrant (tertiary-based, use sparingly). Layout: standard or grouped. https://m3.material.io/components/menus/specs
- **Anatomy:** menu item, leading icon, item text, trailing icon, badge, trailing text, container, supporting text, label text, gap, divider. Disabled items stay in the list (greyed), not removed. https://m3.material.io/components/menus/guidelines
- **Measurements (baseline menu, printed) [page]:** container width 112dp min, 280dp max; corner radius 4dp; item height 48dp; left/right padding 12dp (also 12dp with icons); 12dp between elements in an item; leading/trailing icons 24dp; divider 1dp tall with 8dp top/bottom padding; label start-aligned, vertically centred. https://m3.material.io/components/menus/specs
- **Measurements (vertical menu):** image-only in the capture. [token, not in capture] container corner 16dp (large), selected item with its own rounded shape; treat as unverified.
- **Colour (vertical, standard):** container surface-container-low; text on-surface; icons/supporting on-surface-variant; selected item tertiary-container with on-tertiary-container content. Vibrant: tertiary-container container, selected tertiary / on-tertiary. Baseline: surface-container, divider outline-variant. https://m3.material.io/components/menus/specs
- **Groups:** gaps (more expressive; keep one size; one or two per menu; not in scrolling menus) or dividers (scrolling menus, text-field dropdowns). https://m3.material.io/components/menus/guidelines
- **States:** enabled, disabled, hovered, focused, pressed, active (main menu revealing a submenu); selected variants of each. https://m3.material.io/components/menus/specs
- **Behavior and motion:** opens below, beside or in front of its trigger and repositions to avoid being cut off; enter/exit transition ties it to the trigger; the trigger shows a pressed state but does not change its icon; ripple on item tap; single-select closes on choice, multi-select stays open until dismissed; scrolling menus show a persistent scrollbar; submenus open beside the parent without covering it, and on mobile use the adaptive alternatives. Dense desktop menus can open instantly. https://m3.material.io/components/menus/guidelines
- **Slots:** custom content (images, progress indicators, colour swatches) allowed if padding, 48dp targets and one action per item are kept; no buttons or switches inside items. https://m3.material.io/components/menus/guidelines
- **Accessibility:** focus on the first item when opened; exit by choosing, tapping outside, Escape or system back; disabled items focusable but not selectable; dividers/gaps never focusable; accessibility label = item text; icon next to text is decorative; selected: 3:1 between selected and unselected plus a checkmark. https://m3.material.io/components/menus/accessibility

### Navigation bar (Ting decision pending, see Rules)

- **When:** 3–5 top-level destinations of equal importance on phones/tablets; destinations never change between screens. Not for fewer than 3 (use tabs) or more than 5. Not for a single task. Not with a docked toolbar at the same time. https://m3.material.io/components/navigation-bar/guidelines, https://m3.material.io/components/navigation-bar/overview, https://m3.material.io/components/toolbars/guidelines
- **Variants:** flexible navigation bar (Expressive, shorter, recommended) with vertical items (phones) or horizontal items (tablets). Baseline bar is no longer recommended. https://m3.material.io/components/navigation-bar/specs
- **Anatomy:** container (full width, colour fill), icon, label text, active indicator (one destination only), small and large badges. Labels required, 1–2 words, never truncated, wrapped or shrunk. https://m3.material.io/components/navigation-bar/guidelines
- **Measurements:** full window width [page]; vertical items share width equally, horizontal items have a fixed width with spare space at the ends [page]. Everything else image-only. [token, not in capture] flexible bar 64dp tall; vertical item active indicator 56×32dp, fully rounded; icon 24dp; label Label Medium 12sp; 4dp between indicator and label; horizontal-item indicator 40dp tall. Baseline bar was 80dp with a 64×32dp indicator.
- **Colour:** container surface-container; active icon on-secondary-container; active label secondary; active indicator secondary-container; inactive icon and label on-surface-variant. https://m3.material.io/components/navigation-bar/specs
- **States:** enabled, hovered 8%, focused 10%, pressed 10%. https://m3.material.io/components/navigation-bar/specs
- **Motion:** on select, the icon fills and the active indicator expands from the icon's centre along one axis only; destination screens use the top-level transition; re-selecting the current destination scrolls to top; bar may hide on scroll down and return on scroll up, but never while a screen reader is on; no swipe between destinations. https://m3.material.io/components/navigation-bar/guidelines
- **Accessibility:** selected = filled icon + bold label, unselected = outlined icon + medium label (semibold icon if no filled version); 3:1 for icons against the container; full labels visible up to 2× text size; accessibility label = destination name, more descriptive when the visible label is vague. https://m3.material.io/components/navigation-bar/accessibility

### Navigation drawer and navigation rail (not for Ting)

- Drawer is "no longer recommended" (May 2025); use the expanded navigation rail. If used, modal on phones, dismissed by scrim tap, item tap or swipe to its edge. Standard drawer: 360dp wide, corners 0/16/16/0dp, indicator 336×56dp with 28dp radius, 28dp side padding, 12dp indicator padding, 24dp icons [page]. https://m3.material.io/components/navigation-drawer/overview, https://m3.material.io/components/navigation-drawer/guidelines, https://m3.material.io/components/navigation-drawer/specs, https://m3.material.io/components/navigation-drawer/accessibility
- Rail is for medium windows and larger; "Compact windows should always use a navigation bar." 3–7 items, filled icon for the active one, target spans full rail width, label one word. Expanded rail replaces the drawer. Never shown together with a nav bar. https://m3.material.io/components/navigation-rail/guidelines, https://m3.material.io/components/navigation-rail/overview, https://m3.material.io/components/navigation-rail/specs, https://m3.material.io/components/navigation-rail/accessibility
- Ting is an iPhone-only app, so neither applies.

### Radio button (Settings, if a 3–5 way choice appears)

- **When:** one choice from 5 or fewer, all visible; stacked vertically; one option preselected; takes effect immediately unless inside a dialog that saves. More options or tight space: a menu. Never nested, never horizontal. https://m3.material.io/components/radio-button/guidelines
- **Anatomy:** selected icon, unselected icon, adjacent label (required). https://m3.material.io/components/radio-button/guidelines
- **Measurements [page]:** icon 20dp, state layer 40dp, target 48dp. https://m3.material.io/components/radio-button/specs
- **Colour:** selected primary, unselected on-surface-variant; label on-surface in every state. https://m3.material.io/components/radio-button/specs
- **States:** enabled, hover, focus, pressed, disabled. https://m3.material.io/components/radio-button/specs
- **Accessibility:** tapping the label also selects; group role Radio group labelled by its title; each button labelled by its text; once chosen the group can't be emptied (offer "None" if needed). https://m3.material.io/components/radio-button/accessibility

### Scroll fields (Settings reminder time, via the scroll time picker)

- **When:** pick from a short numeric list (time, temperature, weight); for time use a time picker. Always paired with a keyboard-entry toggle. Up to 4 digits; avoid long consecutive lists. Inline preferred, then non-modal dialog, rarely modal. https://m3.material.io/components/scroll-fields/guidelines, https://m3.material.io/components/scroll-fields/accessibility
- **Anatomy:** container, inactive values, active value; when selected: highlighted container, selected value, cursor. https://m3.material.io/components/scroll-fields/guidelines
- **Measurements [page]:** min widths small (1–2 digits) 100dp, medium (3) 144dp, large (4) 186dp; corner radius never under 16dp; inactive value targets at least 48dp tall (they may extend outside the container). Hugs content otherwise. https://m3.material.io/components/scroll-fields/guidelines, https://m3.material.io/components/scroll-fields/accessibility, https://m3.material.io/components/scroll-fields/specs
- **Colour:** container surface-container-lowest, outline, values on-surface, selected/cursor primary. https://m3.material.io/components/scroll-fields/specs
- **Motion:** swipe or tap the value above/below; values snap to the vertical centre; the active value is darker and larger. Crop inactive values visually so more are implied. https://m3.material.io/components/scroll-fields/guidelines
- **Accessibility:** Tab focuses, Space/Enter activates, Up/Down move; errors below the fields, highlighting the bad value. https://m3.material.io/components/scroll-fields/accessibility

### Search (Ting uses it in Conversation history)

- **When:** many items to search (messages, files). Entry points: search bar (search one view's content), search app bar (search is the primary global function), search icon button (secondary). Focused search can also be its own destination. https://m3.material.io/components/search/guidelines
- **Styles:** contained (recommended; persistent filled container, rounded, expressive motion) and divided (baseline, divider between bar and results). Focused layouts: full-screen (default on phones) and docked (tablets). https://m3.material.io/components/search/specs
- **Anatomy:** bar container, leading icon (navigation icon button or non-functional search icon), supporting/hint text, up to two trailing icons or an avatar plus one icon, input text, results container (empty by default; filled with a list). Optional clear (×) icon in focused search. https://m3.material.io/components/search/guidelines
- **Measurements [page]:**
  - Unfocused bar: height 56dp; width 360dp min, 720dp max; leading/trailing outside margin 24dp; 4dp between leading icon tap target and label, and between label and trailing icon tap target; avatar 30dp. https://m3.material.io/components/search/specs
  - Focused (contained): margins shrink to 12dp, bar height 56dp, internal leading/trailing padding 16dp, 4dp icon-to-label from tap targets. Full-screen container = full width and height. Docked container 360–720dp wide, 240dp min tall, max two thirds of screen height. https://m3.material.io/components/search/specs
  - [token, not in capture] bar corner fully rounded (28dp); input type Body Large 16sp; icons 24dp in 48dp targets.
- **Colour:** bar surface-container-high; avoid it on a surface-container background (keep roles more than one step apart); full-screen focused view surface-container-low with the bar in surface-container-high; icons and hint on-surface-variant; input on-surface. https://m3.material.io/components/search/guidelines, https://m3.material.io/components/search/specs
- **States:** bar enabled/hovered/focused/pressed; each result row keeps its own states. https://m3.material.io/components/search/specs
- **Behavior and motion:** bar widens on focus (margins 24 → 12dp); focused search can show recent suggestions before typing, live results while typing, or wait for Enter; results scroll beneath the bar; after querying, input text stays visible but not focused; back icon releases focus and restores the bar; bar can scroll away and return on scroll up, or stay fixed; gaps separate result groups; show a status cue that results are search results. https://m3.material.io/components/search/guidelines, https://m3.material.io/components/search/overview
- **Accessibility:** hint text is the accessibility label; iOS role search field; screen reader announces new suggestions; focus lands on the leading icon button, else the field; results are a list with list accessibility; label icon buttons. https://m3.material.io/components/search/accessibility

### Segmented buttons → connected button group (Ting uses the pattern)

- **Status:** segmented buttons are "no longer recommended"; the connected button group replaces them with "mostly the same functionality". The connected button group's own spec is in the other digest (button groups). https://m3.material.io/components/segmented-buttons/overview
- **When (still applies to the replacement):** select options, switch views, or sort, among 2–5 choices; single-select (radio-like, one always selected) or multi-select (checkbox-like, zero to all). Over 5 → chips. Opposing options such as list vs map use a connected button group, not a switch. https://m3.material.io/components/segmented-buttons/guidelines, https://m3.material.io/components/switch/guidelines
- **Anatomy:** segments, container, optional icon, optional label, selected checkmark. All segments use the same label type: all icons or all text, never mixed; labels short and similar in length; never wrap to a second line. https://m3.material.io/components/segmented-buttons/guidelines
- **Measurements (segmented, printed) [page]:** height 40dp; width from labels, segments equal (container width ÷ segments); outline 1dp; label centred; side padding min 12dp; 8dp between icon and label; target 48dp; each density step removes 4dp of height. https://m3.material.io/components/segmented-buttons/specs. Fully rounded outer corners. https://m3.material.io/components/segmented-buttons/guidelines
- **Colour:** label on-surface; outline outline; selected segment secondary-container with on-secondary-container content. https://m3.material.io/components/segmented-buttons/specs
- **States:** unselected enabled/disabled/hovered/focused/pressed; selected, hovered-on-selected, focused-on-selected, pressed-on-selected. https://m3.material.io/components/segmented-buttons/specs
- **Behavior:** when icon + text, the icon is replaced by a checkmark on selection. Keep margins from the screen edge; cap padding so it never spans a wide screen. https://m3.material.io/components/segmented-buttons/guidelines
- **Accessibility:** outline ≥3:1; checkmark plus colour, not colour alone; focus starts on the first segment (leftmost in LTR); single-select role radiogroup, multi-select role checkbox; icon-only segments labelled by meaning ("Inexpensive"). https://m3.material.io/components/segmented-buttons/accessibility

### Side sheets (not for Ting)

- Supplementary surface for tablets/desktop; modal side sheet on phones. Must include a close button; role Dialog; vertical scroll only. Measurements [page]: 24dp start/end padding (16dp start with a back icon), 12dp between top elements, 72dp action row (16dp top, 24dp bottom padding), max width 400dp, 16dp margins when detached; modal corner radius 16dp. https://m3.material.io/components/side-sheets/guidelines, https://m3.material.io/components/side-sheets/specs, https://m3.material.io/components/side-sheets/overview, https://m3.material.io/components/side-sheets/accessibility
- On iPhone, Ting uses bottom sheets (other digest) instead.

### Sliders (Ting may use one in Settings or practice)

- **When:** choose a value along a range (volume, brightness, filter intensity). Changes must take effect live while dragging. Variants: standard (starts at 0), centered (± around a middle default), range (two handles; never vertical). https://m3.material.io/components/sliders/guidelines
- **Anatomy:** value indicator (optional), stop indicators (optional), active track, handle (a vertical bar), inactive track, inset icon (optional, standard sliders M/L/XL only, moves to the inactive track at low values, can swap at zero e.g. volume → mute). https://m3.material.io/components/sliders/guidelines
- **Measurements [page]:**

  | Size | Track height | Handle height | Track corner | Inset icon |
  |---|---|---|---|---|
  | XS (default) | 16dp | 44dp | 8dp | none |
  | S | 24dp | 44dp | 8dp | none |
  | M | 40dp | 52dp | 12dp | 24dp |
  | L | 56dp | 68dp | 16dp | 24dp |
  | XL | 96dp | 108dp | 28dp | 32dp |

  Handle width 4dp at every size; value label container 48dp wide × 44dp tall. Active and inactive tracks always the same thickness. No inset icon below 40dp track. XL only for hero moments where the slider is the main element. https://m3.material.io/components/sliders/specs, https://m3.material.io/components/sliders/guidelines
  [token, not in capture] handle narrows to 2dp while pressed; 6dp gap between handle and each track end; stop indicator 4dp dot.
- **Colour:** active track and handle primary; inactive track secondary-container; stop indicators on-secondary-container (on inactive) / on-primary (on active); value label inverse-surface with inverse-on-surface text; inset icon on-primary / on-secondary-container. https://m3.material.io/components/sliders/specs
- **States:** enabled, disabled, hovered, focused, pressed. https://m3.material.io/components/sliders/specs
- **Motion:** handle width shrinks on press/drag and the value appears; smooth drag, or snap to the nearest stop; tapping the track jumps the handle; tracks change shape at the edges. https://m3.material.io/components/sliders/accessibility, https://m3.material.io/components/sliders/guidelines, https://m3.material.io/components/sliders/overview
- **Accessibility:** end of the inactive track ≥3:1 (stop indicator or end icons); slider role labelled by the adjacent text; focus on the handle; arrows step by one value, Home/End to the ends; an external text field, if used, updates with the slider and is next in tab order; end icon buttons have the button role. https://m3.material.io/components/sliders/accessibility

### Snackbar (Ting uses it)

- **When:** short, low-priority update about something the app did or will do; never blocks; dialogs are for messages that need action. One at a time; at most one action (often Undo); a dismiss action is unnecessary. Must not be the only way to reach a core capability. https://m3.material.io/components/snackbar/guidelines
- **Anatomy:** container, supporting text, optional action (text button), optional close icon. No icons in the message, no bold or links. https://m3.material.io/components/snackbar/guidelines, https://m3.material.io/components/snackbar/specs
- **Measurements:** phones: height grows from 48dp (one line) to 64dp (two lines) [page], fixed distance from the leading, trailing and bottom edges. Long action can go on a third line [page]. https://m3.material.io/components/snackbar/guidelines. [token, not in capture] corner 4dp (extra small); text Body Medium 14sp; 16dp leading padding, 8dp trailing when there is an action; shadow elevation level 3; side and bottom margin 16dp; two-line height in the token table is 68dp, which disagrees with the 64dp printed in the guidelines.
- **Colour:** container inverse-surface, text inverse-on-surface, action inverse-primary, close icon inverse-on-surface. Container opaque (slight transparency allowed only if text stays legible); action colour must differ from the text colour; no filled or elevated button inside. https://m3.material.io/components/snackbar/specs, https://m3.material.io/components/snackbar/guidelines
- **Placement:** bottom, in front of content; nudged up above FABs and docked/floating toolbars; never in front of navigation or frequently used targets. https://m3.material.io/components/snackbar/guidelines
- **Behavior:** without an action, auto-dismiss after 4–10s; with an action, stay until acted on or dismissed. Consecutive snackbars one at a time; a newer one can replace an outdated one immediately; never stack; don't animate other components with it. https://m3.material.io/components/snackbar/guidelines, https://m3.material.io/components/snackbar/accessibility
- **Accessibility:** announce politely (iOS 17+ polite by default), never move or trap focus; Esc dismisses when focused; focus returns to the trigger or the next logical element. https://m3.material.io/components/snackbar/accessibility

### Split button (Ting may use one in practice)

- **When:** a main action plus a menu of related actions, hiding the extras. Works next to ordinary buttons and icon buttons; can be larger than surrounding buttons for emphasis. Example on the page: a media player's speed control (tap = quick change, chevron = menu). https://m3.material.io/components/split-button/guidelines
- **Anatomy:** leading button (icon, label or both; label one or two words), trailing button (always the expand/collapse chevron; don't replace it). https://m3.material.io/components/split-button/guidelines, https://m3.material.io/components/split-button/specs
- **Measurements:**
  - XS tokens [page]: container 32dp tall; 2dp between halves; inner corners 4dp, outer corners 50% (fully round); leading half 12dp leading / 10dp trailing space; trailing half 13dp each side; chevron 22dp; inner corner 8dp when hovered or pressed; trailing inner corner 50% when selected (menu open). https://m3.material.io/components/split-button/specs
  - Inner corner per size [page]: XS 4dp, S 4dp, M 4dp, L 8dp, XL 12dp; gap always 2dp. Chevron sits off-centre when unselected by −1dp (XS, S), −2dp (M), −3dp (L), −6dp (XL), and centres when selected. https://m3.material.io/components/split-button/specs
  - [token, not in capture] heights follow buttons: S (default) 40dp, M 56dp, L 96dp, XL 136dp.
  - Every half needs a 48×48dp target, so XS and S need invisible padding. https://m3.material.io/components/split-button/accessibility
- **Colour:** same schemes as buttons (elevated, filled, tonal, outlined); colour does not change when selected, only a state layer. https://m3.material.io/components/split-button/specs
- **Motion:** standard (not expressive) motion scheme for the chevron, which rotates inward 180° on open and close; inner corners morph on hover/focus/press. Menu 4dp from the button, aligned to the trailing half when possible, otherwise to one edge of the button. https://m3.material.io/components/split-button/guidelines
- **Accessibility:** focus leading then trailing; leading half labelled like a button; trailing half announces expanded/collapsed and is labelled like "More watch options". https://m3.material.io/components/split-button/accessibility

### Switch (Ting uses it in Settings)

- **When:** a standalone binary setting that applies immediately, without saving. Not for opposing options (use a connected button group), not for multi-select lists that are saved (checkboxes), not as a call to action (button). https://m3.material.io/components/switch/guidelines
- **Anatomy:** track, handle (formerly thumb), optional icon in the handle (must state on/off clearly, e.g. ✕ and ✓). Always an inline label describing what "on" does; never text inside the switch. https://m3.material.io/components/switch/guidelines
- **Measurements [page]:** track 52×32dp, fully rounded, 2dp outline when off. Handle 16dp off, 24dp off-with-icon, 24dp on, 28dp pressed, fully round. State layer 40dp. Target 48dp. Handle icons 16dp. https://m3.material.io/components/switch/specs
- **Colour:** off track surface-container-highest with outline border, off handle outline; on track primary, on handle on-primary, on icon on-primary-container. Adjacent label on-surface; supporting text on-surface-variant. https://m3.material.io/components/switch/specs
- **States:** enabled, hovered, focused, pressed, disabled. https://m3.material.io/components/switch/specs
- **Motion:** handle slides to the other end; grows on press and drag; the "on" state is the larger handle. https://m3.material.io/components/switch/guidelines, https://m3.material.io/components/switch/accessibility
- **Accessibility:** focus on the handle; Space/Enter toggles; accessibility label from the adjacent text, more descriptive if the visible label is vague. https://m3.material.io/components/switch/accessibility

### Tabs (Ting may use them in Conversation history)

- **When:** related content at the same level of hierarchy; not for sequential content. Primary tabs at the top of the content pane; secondary tabs inside content for a second level. https://m3.material.io/components/tabs/guidelines
- **Anatomy:** container (full window width, equal sections, divider on the bottom edge), optional icon, optional badge (≤4 characters), label, divider, active indicator (underline plus colour change). Icons on all tabs or none. https://m3.material.io/components/tabs/guidelines
- **Measurements [page]:** height 48dp (text only) or 64dp (icon + text); icon 24dp; divider 1dp, inside the height; primary indicator 3dp tall, secondary 2dp; indicator shape 3,3,0,0 (rounded top only); indicator min length 24dp, inset 2dp each side; 8dp between inline icon and text; 4dp text to badge; badge overlaps a stacked icon by 6dp. Scrollable tabs: first tab offset 52dp from the leading edge, width from the label. Fixed tabs: each as wide as the widest; 4 tabs max. https://m3.material.io/components/tabs/specs, https://m3.material.io/components/tabs/guidelines. [token, not in capture] label Title Small 14sp weight 500.
- **Colour:** container surface; active label/icon/indicator primary (secondary tabs: active label on-surface); inactive on-surface-variant; divider outline-variant. https://m3.material.io/components/tabs/specs
- **States:** active/inactive × enabled, hover, focused, pressed. https://m3.material.io/components/tabs/specs
- **Behavior and motion:** tap a tab or swipe the content area; the indicator slides into position; avoid other swipeable content inside tabbed content; tabs either stay pinned or scroll away and return on scroll up, moving as one unit with any attached bar; never loop scrollable tabs. https://m3.material.io/components/tabs/guidelines, https://m3.material.io/components/tabs/accessibility
- **Accessibility:** arrows move between tabs, Space/Enter activates; icon-only tabs need descriptive labels; 48dp targets. https://m3.material.io/components/tabs/accessibility

### Text fields (Ting uses them: API key, speaker rename)

- **When:** any free text entry. Filled or outlined; same behavior; pick by style; never mix the two in one region. https://m3.material.io/components/text-fields/guidelines
- **Anatomy (filled):** container (rounded top, square bottom), leading icon, label (centred when empty, moves to the top when focused or filled), trailing icon, active indicator line (thicker/coloured when focused), caret, input text, supporting text. Outlined: full rounded outline instead of fill + line, label sits in a notch. Single-line, multi-line (grows), or text area (fixed height, scrolls). Prefix/suffix text allowed. https://m3.material.io/components/text-fields/guidelines, https://m3.material.io/components/text-fields/specs
- **Measurements [page]:** container height 56dp; top/bottom padding 8dp (filled); left/right padding 16dp without icons, 12dp with icons; 16dp between icon and text; icons vertically centred; supporting text and counter 4dp below; 16dp between supporting text and counter; outlined populated label has 4dp padding in its notch; target 56dp; images inside a field 24dp tall. https://m3.material.io/components/text-fields/specs, https://m3.material.io/components/text-fields/guidelines. [token, not in capture] input Body Large 16sp; floating label Body Small 12sp; active indicator 1dp enabled, 2dp focused; outline 1dp enabled, 2dp focused; outlined corner 4dp.
- **Colour:** filled container surface-container-highest; label/icons/supporting on-surface-variant; focused label, caret and indicator primary; input on-surface. Outlined: outline enabled, primary focused. https://m3.material.io/components/text-fields/specs
- **States:** enabled, focused, hovered, disabled, each empty and populated; error enabled/focused/hovered. https://m3.material.io/components/text-fields/specs
- **Rules:** every field has a label that is always visible, one line, not truncated (or an adjacent label aligned to the field's leading edge); required fields use an asterisk; error text replaces supporting text so the layout doesn't jump; show an error icon too; clear (×) icon appears only when there is text; read-only fields look the same but are marked read-only. https://m3.material.io/components/text-fields/guidelines
- **Accessibility:** accessibility label = field label (with asterisk if required); trailing icon label describes its action and flips ("Show password" / "Hide password"); a non-actionable error icon is labelled "Error"; error text gets the alert role; supporting text has its own label; counter reads "Character count, 5/20"; outline ≥3:1 against the background. https://m3.material.io/components/text-fields/accessibility

### Time pickers (Settings review reminder, if built)

- **When:** any time down to the minute. Preset times → button group, menu or combo box. Scroll picker inline (preferred), input picker inline or modal, dial picker modal only. Every picker must offer text input via a keyboard toggle. Auto-adapts to 24-hour (no AM/PM). https://m3.material.io/components/time-pickers/guidelines, https://m3.material.io/components/time-pickers/overview
- **Anatomy (scroll):** scroll fields, separator, period (AM/PM) selector, input-mode toggle. https://m3.material.io/components/time-pickers/specs
- **Measurements:** expressive measurements image-only. Baseline input field 96×72dp; period selector 52×72dp; container padding 24dp; dial 256dp, dial handle 48dp, centre dot 8dp, dial track 2dp [page]. Targets: scroll values ≥48dp tall; AM/PM and toggle ≥48×48dp; dial items ≥48×48dp [page]. https://m3.material.io/components/time-pickers/specs, https://m3.material.io/components/time-pickers/accessibility
- **Colour (scroll):** surface-container-lowest fields, on-surface values, outline, selected primary-container / on-primary-container. https://m3.material.io/components/time-pickers/specs
- **Behavior:** values snap on release; tap the value above/below; when typography is made larger use taller fields so neighbours stay at least half visible; modal OK confirms, Cancel or scrim tap discards. https://m3.material.io/components/time-pickers/guidelines
- **Accessibility:** scroll fields are rotors, dial fields toggles, input fields text inputs; AM/PM is a radio group; dial items read "Hour 7 of 12", "Minute 24 of 60"; initial focus on the hour. https://m3.material.io/components/time-pickers/accessibility

### Toolbars, floating and docked (Ting uses the floating toolbar)

- **When:** actions for the current page. Docked toolbar: full width, global actions repeated across pages, bottom only. Floating toolbar: floats over content, contextual actions for this page; can also act as local tabs between related pages. Toolbars and the navigation bar both live at the bottom and are never shown together: nav bar on primary pages, toolbar on subsequent pages. Overflow actions go in a menu. https://m3.material.io/components/toolbars/guidelines, https://m3.material.io/components/toolbars/overview
- **Colour schemes:** standard (low emphasis, keeps focus on content) and vibrant (high emphasis, or a temporary mode such as editing). Standard: container surface-container; filled icon button primary/on-primary; toggle tonal secondary-container/on-secondary-container; standard icon button primary. Vibrant: container primary-container; filled primary/on-primary; tonal surface-container/on-surface; standard on-primary-container. https://m3.material.io/components/toolbars/guidelines, https://m3.material.io/components/toolbars/specs
- **Anatomy:** container + slots (icon buttons, buttons, text fields, images, custom). Emphasise one action only (filled icon button, a different colour role, a wide icon button, or a paired FAB), never two. Keep control styles consistent. No square icon buttons in a floating toolbar (its container is fully round). https://m3.material.io/components/toolbars/guidelines
- **Measurements:**
  - All toolbars: 64dp tall, centre-aligned, equal padding between items, min 16dp outside padding [page]. https://m3.material.io/components/toolbars/specs
  - Docked: 100% width; square corners on phones; min 16dp leading/trailing padding; 32dp between items by default (8dp in a centre-aligned variant); items evenly spaced on phones [page]. https://m3.material.io/components/toolbars/guidelines, https://m3.material.io/components/toolbars/specs
  - Floating horizontal: at least 16dp from the window edges; as wide as its items and no wider; fully visible on screen, overflow menu in the trailing slot when items don't fit [page]. Vertical floating toolbars: 24dp margin, not recommended on phones [page]. https://m3.material.io/components/toolbars/guidelines
  - [token, not in capture] floating container corner fully round (32dp at 64dp tall); 8dp internal leading/trailing padding; 4dp between items; elevation level 3; icon buttons 48dp with 24dp icons.
  - Every element: 48×48dp target [page].
- **Elevation:** floating toolbars have elevation by default; it can be removed when the content under it is visually distinct. https://m3.material.io/components/toolbars/guidelines
- **Motion:** docked can stay or animate off-screen on scroll; floating can stay, animate off, or collapse into a single high-emphasis action; never both collapse and scroll off; trailing actions collapse into overflow on smaller windows. https://m3.material.io/components/toolbars/guidelines
- **Accessibility:** the toolbar has no interactions of its own; on mobile it can be a generic container; focus starts on the first element; each control follows its own rules; controls stay reachable when content scrolls. https://m3.material.io/components/toolbars/accessibility

### Tooltips (Ting uses plain tooltips)

- **When:** plain tooltip labels a UI element with no text, like an icon-only button; not needed when the element already has a label. Rich tooltip: longer context (definition, explanation, new feature), optional subhead, up to two text buttons, links. Never hide critical information in a tooltip. https://m3.material.io/components/tooltips/guidelines
- **Anatomy:** plain: container + one line of supporting text. Rich: subhead (one line), container, supporting text, up to two side-by-side text buttons. https://m3.material.io/components/tooltips/guidelines
- **Measurements [page]:** plain container 24dp tall, 8dp padding; rich top 12dp, bottom 8dp, left/right 16dp. Plain sits above its element: 4dp from an element with a visible boundary (a button), 8dp from one without (a text baseline); below it when the element is in an app bar. Rich: bottom-right of the element, shifting in 8dp steps to stay on screen, never covering the element. https://m3.material.io/components/tooltips/specs, https://m3.material.io/components/tooltips/guidelines. [token, not in capture] plain corner 4dp, text Body Small 12sp; rich corner 12dp, max width 320dp.
- **Colour:** plain inverse-surface container with inverse-on-surface text. Rich surface-container, on-surface-variant text, primary buttons. https://m3.material.io/components/tooltips/specs
- **Behavior:** desktop hover; on mobile tap-and-hold; disappears 1.5s after leaving the target; only one tooltip at a time. Persistent rich tooltips open on click or on page load for a new feature and stay until another interaction; never use them on icon buttons. https://m3.material.io/components/tooltips/guidelines
- **Accessibility:** tooltip role; doesn't block content or actions; focus order inside rich tooltips top to bottom, never trapped. https://m3.material.io/components/tooltips/accessibility

---

## c. Rules for Ting

Constraints these rules work within: true black background, white as the single complementary colour, one accent at most; NitroUI gives `View`, `Text`, `TextInput`, `Image`, `ScrollView`, `List`, gestures and animations, so every component below is hand-built from those. 1dp = 1pt.

### Role mapping (proposal for whoever writes the design system)

M3 states its colours as roles. Ting has to map them onto black and white. The pages give only the roles; these mappings are mine:

| M3 role used by these components | Ting value (proposal) |
|---|---|
| surface (screen) | #000000 |
| primary, active indicator, switch-on track, slider active track | #FFFFFF |
| on-primary (glyph on a white fill) | #000000 |
| surface-container / -high (toolbar, search bar, filled field) | a dark grey that reads against black (around #1C1C1E); one value for every container |
| secondary-container (progress track, slider inactive track, selected segment) | a mid-dark grey (around #3A3A3C) |
| on-surface-variant (inactive icons, hint text) | white at about 60% |
| outline (switch off border) | white at about 40%; check 3:1 against black |
| inverse-surface / inverse-on-surface (snackbar, plain tooltip, slider value label) | #FFFFFF container, #000000 text |
| pressed state layer | white at 10% |

Check every grey for the 3:1 non-text contrast the pages require before using it.

### Global rules

1. Touch targets: 48×48 minimum everywhere (M3). iOS asks 44; 48 satisfies both.
2. Selection is never colour alone: a checkmark, a filled vs outlined icon, or a weight change.
3. Waiting: under 200ms nothing; 200ms–5s the loading indicator; over 5s a linear progress indicator.
4. One emphasised action per screen: the white-filled control.
5. Every icon-only control gets an accessibility label and a plain tooltip on long-press.

### Live transcript (home screen)

The major thing is the transcript. Controls live in one floating toolbar.

- **Floating toolbar (bottom).** `View`, height 64, `borderRadius: 32`, horizontal, centred, sitting 16 above the bottom safe-area inset, at least 16 from the left and right edges, width = its items and no wider. Internal padding 8 at each end, 4 between items [token values]. Items are 48×48 hit areas with 24 icons. The listen/pause control is the one filled icon button (white circle, black glyph); every other item is a white glyph with no fill. Container colour: the single container grey. Drop the shadow: the toolbar sits over black text, which M3 counts as visually distinct, and a shadow is invisible on black anyway. Last slot: an overflow (⋯) that opens a menu. Keep it on screen while scrolling (always-listening controls must stay reachable); never collapse and scroll off together.
- **No navigation bar on this screen.** M3 forbids a nav bar and a toolbar together. Other destinations open from the toolbar's overflow menu (see Tensions for the open question).
- **Connecting / reconnecting.** First connect expected under 5s: loading indicator, 48 box with a 38 shape, centred in the empty transcript area, white, no container (it sits directly on black). Over 5s, or any reconnect with unknown length: a 4-thick linear indeterminate bar on the top edge of the transcript, inset 4 at each end, white active on the mid-grey track. Never morph the loading indicator into a determinate bar. While the listen button itself is waiting, draw a small flat circular indicator inside it in the glyph's colour (black on white), with no track.
- **Tappable words.** The dotted underline opens the word detail sheet. Long-press marks Known (project decision). That long-press is not a tooltip; tooltips belong only to icon buttons.
- **Plain tooltip** on long-press of each toolbar icon: `View` height 24, horizontal padding 8, white container, black 12pt text, 4 above the button, removed 1.5s after the finger lifts, only one at a time, accessibility role tooltip.
- **Snackbar** for "Line saved · Undo": white container, black 14pt text, one text action in a colour that differs from the text, 48 tall for one line and 64 for two, 16 from the side edges, placed above the toolbar (never over it), one at a time, a new one replaces the old one. Announce politely with VoiceOver; never move focus. With Undo it stays until acted on or dismissed (M3 rule); without an action it leaves after 4–10s.
- **Errors that stop translation** (bad key, socket closed, microphone denied) are not snackbar material: M3 calls snackbars low priority. Show them where the eye already is, as one line in the transcript area or in place of the listen button's state, until fixed.
- **Speaker rename.** Tapping "Speaker 1" swaps the name for a single-line `TextInput` in place: same type size as the name, 48 tall hit area, one hairline under it, Done on return. Its accessibility label is the field's purpose ("Speaker name"); the label stays available to VoiceOver even though the visible label is the old name.

### Word detail sheet

A bottom sheet (spec in the other digest) whose major thing is the word: Hanzi large, pinyin, meanings, play audio.

- **Actions:** one primary action, Add to review / In review (a button, not a switch; a switch is for settings). Everything else (Mark known, Copy, Show in history) in a menu opened from an overflow icon.
- **Menu (hand-built).** Use the baseline numbers, which are the only printed ones: width 112–280, item height 48, side padding 12, 12 between icon and text, icons 24, corner 4 (the Expressive vertical menu is rounder; use 16 if matching that look [token]). Container: the container grey. Selected item marked with a checkmark, not a fill. Opens next to its trigger, flips upward if it would be cut off, first item focused for VoiceOver, closes on choice, outside tap, or back. Disabled items stay visible and greyed. If more than about 6 items, M3 suggests a bottom sheet instead on phones.
- **Word state** (New / Heard / Practising / Known) is mostly automatic. If the owner wants to set it by hand, the M3 pattern is a single-select connected button group of 4 (spec in the other digest; segmented fallback: 40 tall, 1 outline, 12 side padding, 48 targets, checkmark on the selected one, all segments text-only, never wrapping).

### Review cards

- **Deck progress:** linear determinate indicator along the top edge: 4 thick, inset 4 at each end, white active on the mid-grey track, the 4-dot stop indicator at the end (required because the grey track is under 3:1 on black), the first step drawn as a dot. Accessibility: progressbar role, "Review progress, 7 of 20".
- **Rating:** a single-select connected button group with 4 text segments (Again / Hard / Good / Easy): equal widths, side margins 16 from the screen edges, 48 targets, no icons. Selection marked with a checkmark and weight.
- **Undo a rating:** snackbar with Undo, as on the live screen.
- **Card loading** (audio clip, next card) normally under 200ms: show nothing. If longer, the loading indicator centred where the card will appear.

### Speaking practice

- **Major thing:** the phrase and the record button.
- **Scoring wait** (expected 200ms–5s): loading indicator 48/38 centred where the result will appear, or inside the record button in the glyph colour.
- **Playback speed:** a split button "Play ⌄" matches M3's own media-speed example. Size S [token: 40 tall] with invisible padding up to a 48 target on each half; 2 between halves; inner corners 4, outer fully round; the chevron rotates 180° using standard (not expressive) easing; the menu appears 4 below, aligned to the trailing half; trailing half's accessibility label "More playback options", announcing expanded or collapsed. Alternative if a split button feels heavy: a slider with stops (0.5×, 0.75×, 1×): XS track 16 with corner 8, handle 4×44, value label 48×44 shown only while dragging, stop dots at each value, takes effect live.

### Conversation history

- **Search bar** at the top of the list: height 56, fully round (28) [shape token], 24 from the screen edges when idle and 12 when focused (the widening is the animation), container grey fill, a non-interactive search icon at the leading side, at most two trailing icons, hint text such as "Search conversations" as the only label (also the accessibility label). On iOS use the search-field accessibility trait.
- **Focused search** is full-screen (the phone default): the bar stays, results list below and scrolls under it, a back icon releases focus and restores the list, an × clears text only when there is text, results grouped by gaps (not dividers or headers), and VoiceOver announces when suggestions appear.
- **Conversations vs Phrases**, if both live here: primary tabs, 48 tall, text only, two equal halves, active marked by a 3-thick white underline with rounded top corners (3,3,0,0), inset 2, at least 24 long, plus weight change; inactive labels white at 60%; swipe the content area to switch. M3 also draws a 1 hairline divider under the tabs (see Tensions).
- **Saved-line rows** and their swipe actions come from the list spec (other digest). Avoid horizontal swipe actions on rows if tabs use horizontal swipe; M3 warns against two swipe gestures in one area.

### Settings

- **Switches** for standalone on/off settings that take effect immediately (for example, show pinyin, save audio clips). Track 52×32 fully round; off: 2 outline border in the outline grey, handle 16 in the outline grey, track the container grey; on: white track, 24 black handle; pressed: handle 28; 48 hit area; label to the left in white, the switch's accessibility label = that label; the handle slides and grows with the press.
- **Owner ear (Left / Right)** is a pair of opposing options, so M3 says connected button group, not a switch: 2 text segments, single-select, checkmark on the chosen one.
- **Gemini API key:** one text field. 56 tall, side padding 16 (12 with icons), trailing eye icon whose accessibility label flips "Show key" / "Hide key". Errors replace the supporting text in place (no layout jump), show an error icon, and carry the alert role. Label visible ("API key").
- **Choices of 3–5** (if any appear, such as a voice style): radio buttons stacked vertically, one preselected, 20 circle, 40 pressed halo, 48 hit area, label also selects. More than 5: a menu.
- **Daily review reminder,** if built: a scroll time picker inline (not modal): hour and minute fields at least 100 wide, corner at least 16, each visible value a 48-tall target, centre snap, larger and whiter active value, plus a keyboard toggle that swaps to typed entry. 24-hour or 12-hour from the system setting.
- **Any level control** (translation volume, if exposed): XS slider (track 16, corner 8, handle 4×44), value label only while dragging, stop dot at the inactive end for contrast, takes effect live.

### VoiceOver mapping (M3 role → iOS trait), for hand-built controls

| Control | Role/trait | Label source |
|---|---|---|
| Toolbar icon button, menu item, split-button halves | button | icon meaning / item text |
| Switch | switch button (toggle) | adjacent label |
| Slider | adjustable | adjacent label; value spoken |
| Segmented / connected group | radio group semantics: each segment a button with selected trait | segment text |
| Tabs | tab bar / tab | tab text |
| Progress, loading | progress (updates frequently) | "Loading translation", "Review progress, 7 of 20" |
| Snackbar | announcement only | message text |
| Search field | search field | hint text |
| Text field error | announcement with the error text | error text |

Whether NitroUI exposes each of these traits and announcements is not checked here (see the NitroUI docs).

---

## d. Tensions with the owner's minimal-ui rules (noted, not resolved)

1. **Navigation bar vs one-major-thing and the reference screens.** M3: 3–5 top-level destinations on a phone get a navigation bar with a filled container, a pill-shaped active indicator, and a 1–2-word label under every icon that must never be removed. minimal-ui: a filled box must not mark the active item (rule 6), a familiar icon beats a word (rule 4), and the owner's reference screens show no navigation bar. M3 also forbids a nav bar and a toolbar at the same time, and the live screen needs the toolbar. Open question for the coordinator: how History, Review, Practice and Settings are reached from the live screen (toolbar overflow menu, a corner icon, or a nav bar only on the learning screens).
2. **Active indicators are filled boxes.** Nav bar pill, vertical-menu selected item fill (tertiary-container), connected/segmented selected fill (secondary-container). minimal-ui forbids "a filled box marking the active item" and asks for ink, weight or a checkmark. M3 accessibility pages also ask for a checkmark or filled icon, so a checkmark-only version satisfies part of both; whether dropping the fill still meets M3's 3:1 selected-vs-unselected contrast is untested.
3. **Text fields need a container.** M3: filled or outlined container, 3:1 outline, label always visible and floating. minimal-ui: "An input is a line of text with one hairline under it, or nothing"; a placeholder may replace the label only when the field is the one obvious input. The filled field's active-indicator line is close to the hairline, but its container fill is not.
4. **Tabs come with a divider.** M3 defines the tab container by a 1dp divider on its bottom edge. minimal-ui: no dividers that only separate.
5. **Snackbars that persist.** M3: a snackbar with an action (Undo) must stay until acted on or dismissed. minimal-ui rule 3 (remove what isn't needed) and rule 7 (rarely used things stay quiet) pull toward it disappearing. Also, the M3 snackbar is an inverse (white) surface, which on Ting is the brightest object on screen and competes with the primary action for "most important" (rule 5, rule 7).
6. **Toolbar emphasis and colour.** M3's vibrant toolbar scheme and its "emphasise one action with colour" options add colour; minimal-ui allows colour only to find what matters and one primary action with the strongest contrast. A standard-scheme toolbar with one white filled button fits both; the vibrant scheme does not.
7. **Elevation and shadows.** M3 floating toolbars and snackbars have shadows by default. On true black a shadow is invisible, and the brief bans glows. M3 permits removing toolbar elevation over distinct content; it doesn't say so for snackbars.
8. **Loading indicator motion.** M3's indicator is a seven-shape morph meant to "capture attention through motion". The brief bans "glass blobs" and decorative motion, and minimal-ui wants the major thing to hold the eye. A morphing shape in the empty transcript is fine while nothing else is there; inside or next to live text it competes.
9. **Rich tooltips and explanatory text.** M3 rich tooltips (and persistent ones on page load) exist to explain features. minimal-ui bans text that explains how the UI works. Plain tooltips on icon-only buttons match minimal-ui's "hover or focus label for every icon-only control", except that phones have no hover, so it is a long-press label.
10. **Search bar container.** M3 wants a filled surface-container-high pill, a separate surface from the page. minimal-ui counts surfaces and prefers few; the search bar is one more.
11. **Required labels everywhere.** M3 requires visible labels on nav items, switches, radio buttons, sliders (adjacent label) and scroll fields that track different values. minimal-ui keeps form labels (rule 3 exception) but otherwise prefers icons and values shown in the control. Settings is where the two most directly meet.
12. **Progress stop indicator and track.** M3 requires a visible track and an end dot when contrast is under 3:1. minimal-ui's removal test would delete both; M3 says the screen isn't accessible without them.
13. **Menus vs sheets on phones.** M3 suggests a bottom sheet instead of a menu on compact screens. A bottom sheet is a larger surface than a menu. minimal-ui accepts "a drawer that replaces focus", so this may not conflict, but the choice affects how many surfaces appear.
14. **Colour-role model.** All M3 states lean on tonal containers (secondary-container, tertiary-container, primary-container). Ting has white plus greys and at most one accent. Every place M3 uses a second tonal colour becomes a grey on Ting, and whether those greys reach 3:1 is unverified.

---

Source notes: values marked [token, not in capture] come from M3 token values as I know them, not from the saved files; verify them on the live spec pages before treating them as final. The connected button group, bottom sheet, buttons, icon buttons and lists that these rules rely on are in the companion digest of components 1–71.
