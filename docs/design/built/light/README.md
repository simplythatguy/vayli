# Light and dark appearance, as built

**Superseded for the captures:** the `*-light-built.png` / `*-light-pair.png` files in this folder were re-shot on 2026-12-07 (round 1); see `../README.md` for how and for the states that still differ. What follows is the appearance change's own evidence (the A/B in `ab/`, the strips).

Owner, 2026-12-07: "make it responsive to device theme so if device is light mode then background is white text is black, vice versa (colors now)". The design is `docs/design/light-appearance.md`; how the kit implements it is under "Appearance" in `docs/ui-kit.md`.

Simulator "Ting Motion" (iPhone, iOS 27.2), Debug build plus dev server unless noted. The appearance was set with `xcrun simctl ui <udid> appearance light|dark`. States were forced with the dev fixtures (`src/app/devLaunch.ts`). The yellow "Warnings" pill near the bottom of every capture is the Debug dev overlay, not the app.

## Files

| File | What it is |
|---|---|
| `<state>-light-built.png` | The app in light |
| `<state>-light-pair.png` | Light mockup (`docs/design/mockups/light/`) on the left, built on the right |
| `<state>-dark-built.png` | The app in dark, after this change |
| `<state>-dark-pair.png` | Committed dark built screenshot (`docs/design/built/<area>/`) on the left, built now on the right |
| `ab/<state>-head-vs-theme.png` | Dark, same binary and same fixture: HEAD's JavaScript on the left, this change on the right |
| `sheet-depth-60-vs-40.png` | The page behind a sheet in light: 60% page colour on the left, 40% on the right (the open number) |
| `flip-live-mid-stream-strip.png` | An appearance change on Live while the paragraph streams: before, during the cross-fade, after |

## Dark is unchanged: the proof

The committed dark screenshots predate the last Live commit (a943050: role-based chunks, continuous reveal), so they differ from today's Live for reasons that have nothing to do with colour. For example, live-14 has no ear row any more and its English wraps differently. The real test is therefore an A/B on one binary. The six states below were shot in dark with this change, then again after swapping HEAD's versions of the 73 changed JavaScript files back in (same native build, same fixtures, the dev server restarted), and the two PNGs were diffed pixel by pixel. Masked: the status bar (clock), the Debug overlay pill, and the sheet's "Lin, h:mm AM" line (the fixture prints the current time).

| State | Differing pixels | Largest channel difference |
|---|---|---|
| live-14-pause | 0 | 0 |
| live-11-menu-open (material menu) | 0 | 0 |
| sheet-01-word (sheet, depth backdrop) | 205 | 1 of 255 |
| live-15-hold-word (peek, accent) | 0 | 0 |
| first-key-rejected (text field, error) | 0 | 0 |
| settings-08-delete-confirm (confirm sheet, destructive pill) | 0 | 0 |

The 205 pixels are all in the receded page behind the sheet (y 354–1091 px, the blurred transcript), each one level darker (for example 6 instead of 7). That layer is the one place where the code path changed. HEAD dims with `UIColor.black` (grey colour space); MotionKit now dims toward the page colour it is given (sRGB black from `c.page`). The colour-space conversion rounds one level differently on near-black pixels under a 40% layer. A difference of 1/255 is not visible.

**`<state>-dark-pair.png` against the committed screenshots:** the colours are the same. The visible differences all come from the Live commit after the committed screenshots: no ear row on Live, the chunk roles and English wrapping, and the fixture spotlight and gloss no longer drawn in live-14. The first-run, settings and sheet pairs match apart from the clock and the timestamp.

## Light against the light mockups

| State | Result |
|---|---|
| live-03-speaking | Colours match: ink ladder, amber spotlight with its 1.5 pt underline, black primary with white meter bars, control material on Learn and ⋯, soft top edge fading into white. Content differs (the fixture's conversation; the Live code is newer than the mockup) |
| live-11-menu-open | Matches: `#EFEFEF` surface at 86% over the blurred transcript, the hairline edge, the "off" toggle in `inkTertiary`, the ⋯ circle pressed |
| sheet-01-word | Matches the chosen sheet material and ink roles; the page behind is 40% (see below), not the mockup's 60% |
| live-14-pause | Colours match. The mockup's spotlight and gloss are not in today's fixture, the same in dark (a Live fixture difference, not colour) |
| live-15-hold-word | Matches: amber respelling and pitch lines `#9D5D03`, meaning in `inkSecondary`, black held underline |
| first-key-rejected (vs first-01-key) | Matches: system text colour, `#C5372F` error line and icon, black "Paste key" pill |
| learn-01-queue | Matches: the wall fades down the light ladder (black, `#474747`, `#5A5A5A`, `#666666`) |
| learn-05-speak-card | Matches: black progress fill with its stop dot on a `#D6D6D6` track, black 96 pt mic circle with a white glyph, sound pair in `ink` |
| search-01-recent | Matches: light keyboard, system placeholder, 2 pt black focused hairline. The caret is UIKit's default blue in both appearances (unchanged from dark) |
| history-01-days | Matches |
| settings-08-delete-confirm | Matches: `error` pill with white label on the `#EFEFEF` sheet; the page recedes toward white |

## The open number: what is behind a sheet, 40% or 60%

`sheet-depth-60-vs-40.png`. The design chose "the page colour at 60%" from mockups that cannot draw the depth blur (`light-appearance.md` section 6: headless WebKit does not paint backdrop filters). With the real blur (5 pt) the result is different. The same crop of the receded transcript was measured in each capture, as the darkest ink left behind the sheet:

| | Darkest receded ink | Contrast with the page |
|---|---|---|
| Dark, 40% (unchanged) | `#4D4D4D` on black | 2.48:1 |
| Light, 40% | `#B7B7B7` on white | 2.01:1 |
| Light, 60% | `#CFCFCF` on white | 1.56:1 |

At 60% the transcript behind the sheet nearly disappears, which is not "recedes, still there". **Chosen: 40% in both appearances**, the closest to dark's recession. The value stays in one place (`choreo.depth`). The `scrim` colour role (page at 60%) is used only by the Gallery's static sample.

## Switching while the app is open

- **Live, mid-stream** (`flip-live-mid-stream-strip.png`): one cross-fade of about 360 ms. The window is snapshotted in the old colours and faded out over the re-render. The paragraph keeps streaming underneath; nothing re-lays out.
- **Menu open:** stays open and recolours in place (`live-11-menu-open` light, then flipped to dark).
- **Sheet open:** stays open; the sheet, its content and the receded page (the dim now toward the new page colour) recolour in place.
- **A cached view** (Learn's wall, built once per mount): recolours, because its ink is stored as roles.
- **Both directions** were flipped on Live, Learn, the menu and the sheet.

Two defects found on the simulator during flips, both fixed:

1. **The top soft edge switched off after a flip.** `SoftEdges` passed an inline ref callback. A re-render, which nothing caused before this change, re-attached the ref, and the callback reset the edge to hidden while the control still recorded it as showing. The ref is now stable.
2. **Hairlines across the soft-edge band after a flip.** The four backdrop-blur strips that live through a trait change came back with their edges drawn as thin lines: grey on white, light on black. A fresh load had none, and the snapshot was ruled out (flipping with the cross-fade disabled showed them too). The strips are now keyed by appearance, so a flip gives fresh ones (8 views, once per flip). Checked clean in both directions.

## Launch, status bar, keyboard

- **Launch:** `UILaunchScreen` → `UIColorName` `Page`, a colour asset (white; black in dark) in `ios/NitroUI/Theme.xcassets`, confirmed in the built `Info.plist` and `Assets.car`. A fresh launch in light showed a white page before the first frame and no dark flash.
- **Status bar:** dark glyphs on white and light glyphs on black, following the appearance (nothing sets a style).
- **Keyboard and text fields:** follow the system (light keyboard in light).
- **Startup reset:** NitroUI keeps a forced scheme for the life of the process. A development reload of a build that still called `forceDark()` left the window dark until the app reset it. `App.tsx` now calls `Appearance.setColorScheme('auto')` at startup, the only `setColorScheme` call the guard allows.

## Frame meter, Release

A Release build on the simulator (60 Hz), Live with the demo conversation streaming (no key, so the demo engine runs), MotionKit's display-link meter in 20 s windows from 6 s after launch. A temporary snippet in `App.tsx` logged the windows; it was removed afterwards. "Hitches" are frames longer than 1.5 × 16.7 ms.

**Appearance flips during one run** (this change; light, then dark at 04:04:08, then light at 04:05:08):

| Window | Appearance | Hitches | Dropped | Longest | p99 |
|---|---|---|---|---|---|
| 1 | light (launch) | 3 | 5 | 43.7 ms | 16.6 ms |
| 2 | light | 0 | 0 | 16.6 ms | 16.6 ms |
| 3 | **flip to dark** | 3 | 3 | 39.4 ms | 16.6 ms |
| 4, 5 | dark | 3 each | 3 each | 35.4 ms | 16.6 ms |
| 6 | **flip to light** | 2 | 4 | 64.7 ms | 16.6 ms |
| 7, 8 | light | 0 | 0 | 16.6 ms | 16.6 ms |

A flip costs at most one long main-thread frame (up to about 65 ms: every component that reads a colour re-renders once). The window snapshot covers it, so the fade itself runs in the render server.

**HEAD against this change, dark, from launch, no flips** (two runs each, opposite order, so the demo's timeline lines up window by window):

| Run | W1 | W2 | W3 | W4 | W5 | W6 | W7 | Steady (W3–7) | Longest after launch | p99, every window |
|---|---|---|---|---|---|---|---|---|---|---|
| HEAD 1 | 6 | 4 | 1 | 0 | 0 | 0 | 1 | 2 | 87.4 ms (W2) | 16.6 ms |
| HEAD 2 | 6 | 2 | 3 | 1 | 0 | 0 | 1 | 5 | 34.7 ms | 16.6 ms |
| This change 1 | 9 | 6 | 0 | 0 | 1 | 3 | 2 | 6 | 48.0 ms (W1) | 16.6 ms |
| This change 2 | 1 | 3 | 3 | 3 | 2 | 0 | 0 | 8 | 80.4 ms (W2) | 16.6 ms |

Every steady-state hitch, in both versions, is one dropped frame (33 ms). p99 is 16.6 ms in every window of every run. In steady streaming, this change had 6 and 8 single-frame drops per 100 s against HEAD's 2 and 5. Within one version, runs differ by 2 to 3, so the difference is near the noise and was not confirmed either way with four runs. Nothing in the steady path does work that HEAD did not, by construction: the colour hooks read a JavaScript variable, change only on a flip, and the hot-path test shows no extra updates. An Instruments Time Profiler pass over the same stream is the way to settle it; it was not run.

## Not checked on the simulator

- Taps and gestures. The simulator was held by another thread's agent-device session the whole time. agent-device refused it (`DEVICE_IN_USE`, held by a live session, so it was not closed), so nothing was tapped: no pressed states in light, no sheet drag, no scrolling. Every state came from a fixture, and the appearance came from `simctl ui`.
- A video of the flip: recording needs agent-device for the same reason. The flip is shown as three frames instead.
- Reduce Transparency: the solid fallback is the same tint at alpha 1, so it follows the scheme by construction, but it was not toggled on the simulator.
- Android: no Android SDK on this machine. The theme resources were written and not built.
