# Built screens, as captured (round 1 re-shoot, 2026-12-07)

Every mockup state that a fixture can force, on the current build, in both appearances. Simulator "Ting Motion" (iPhone, iOS 27.2), Debug build with the dev server; the appearance set with `xcrun simctl ui <udid> appearance dark|light`; each state forced with `DEV_LAUNCH` (`src/app/devLaunch.ts`) and a fresh launch, then `xcrun simctl io screenshot`. 77 states × 2 appearances.

## Layout

| Files | What |
|---|---|
| `<area>/<state>-built.png` | Dark, as built |
| `<area>/<state>-pair.png` | Dark mockup (`docs/design/mockups/<state>.png`) on the left, built on the right |
| `light/<state>-light-built.png`, `light/<state>-light-pair.png` | The same in light (`docs/design/mockups/light/`) |
| `motion/nav-*` | Moving between screens (round 1, APP 2): before/after recordings and strips, `nav-check.py` |
| `motion/soft-edge-seam-before-after-light.png` | The soft edge's seam (APP 7) before (top) and after (bottom) |

## Read this first

- **The yellow "N Warnings" pill** at the bottom of every capture is the Debug overlay, not the app. It sits over the primary pill's label (Review 20, Paste key, Save). What warns: `[platform] secure store … unavailable in this build` (an unsigned simulator build has no Keychain; `src/platform/secureStore.ts`, once per launch) and NitroUI's Debug-only `[List] Binding row type "turn" … took 9–50 ms on the UI thread` (Live and History rows; worth profiling in Release).
- **Fixed during this re-shoot:** every English line that is simply there (a static fixture, History's conversations, any turn the stager passes through) was drawn empty since af42c6d. `HybridMotionText.schedule()` skipped words with no start time, and a line that never flowed has none. Fixed in `Modules/MotionKit/ios/HybridMotionText.swift`; the captures here are after the fix.

## States that still differ from their mockup, and why

| State | Difference | Why |
|---|---|---|
| live-03, 04, 05, 06, 07, 11, 13, 14, 15, 17, 28, 32–35 | The conversation sits differently in the column, and the spotlight or gloss is on another word than the mockup's (live-14: the mockup glosses 牛奶) | The fixture feeds the mockup's lines through the real feed and learning core; the core picks the spotlight by its own spacing rule, and the column keeps the newest chunk at the rest line |
| live-11, live-32 | The quick-view toggles carry one word under each icon (Spelling, Marks, Said) | Round 1, APP 7: the icons alone could be misread (minimal-ui rule 4); round 2: "Sound" read as audio on or off, so the first is "Spelling", as in Settings (the captures from round 1 still show "Sound") |
| learn-01 | Wall words are one character apart (40 pt), not 24 | Round 1, APP 5: at 0.6 em a one-character word read as part of its neighbour |
| history-02 | The first turn is Speaker 2's, not Lin's | Fixture order |
| settings-05, settings-08 | Longer boundary sentence | Round 1, APP 3: it now says what reaches Google |
| live-21 to 27, 30, 31 (mixed-language cases) | Not captured as stills | No static fixture for them; the speaker-recognition cases are covered by `voices-*` below |
| live-para-01 to 17 | Not captured as stills | Timed frames of the streamed paragraph; see the recordings in `motion/` |
| touch-01 to 10 | Not captured | Press and hold states need a finger; the simulator's tap session belonged to another thread during this pass |
| history-05-view-toggles | Not captured | The conversation's ⋯ menu has no development switch to open it |

## Without a mockup

- `route-turn-by-turn`, `route-airpod-and-speaker`, `route-buds-guess`: the ear row's route states (they replace the old `live-14-turn-by-turn`, `live-15/22-airpod-and-speaker`, `live-16/23-buds-guess`, `live-21-turn-by-turn` captures, which showed rejected designs and were removed with `live-16-table`).
- `voices-unknown`, `voices-provisional`, `voices-confirmed`, `voices-owner`: speaker recognition (docs/speaker-id.md). Lin's Chinese, the owner's English, Lin's English, the owner's Chinese, Speaker 2. Unknown and provisional: by language, as `live-22` / `live-24` show. Confirmed (voices known, the owner not yet): still by language, each named voice with a quiet "This is me". Owner known: by voice, as `live-23` / `live-25` show: Lin's English leads in English with her name; the owner's Chinese leads in Chinese with no name and no spotlight.
- Round 2 (R2-APP, 2026-12-07, Debug build, both appearances): `history-02-conversation` (the bottom soft edge now on: the last turn goes out of focus where it runs past the bottom), `live-03-speaking` (the milk turn is three sentence chunks and the one being said, now that the core closes a chunk at every sentence end), `live-32-view-toggles` (the first toggle reads Spelling), `voices-confirmed` ("This is me" on the most recent named turn only), `learn/learn-07-speak-result-failed` (a recording that failed: the reason once, the targets drawn, the grade bar). Recordings `motion/after5-voices-para-*` and `motion/after5-voices-back-*` (Release): names arriving and changing mid-stream, measured in `docs/MOTION.md`.
- `settings-speakers-voices-*`, `settings-data-voices`: the Speakers page on the voiceprints (owner first as "You"; nothing listed until a voice is confirmed) and Data and privacy with "Voices", "Forget voices" and the voices sentence.
- `settings-output-auto-guess`, `settings-main-two-buds`, `first-key-rejected`.

`light/ab/` and the two `light/*-strip.png` files are from the appearance work and are kept as that change's evidence.
