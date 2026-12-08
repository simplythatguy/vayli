# Built screens, as captured (round 1 re-shoot, 2026-12-07)

Every mockup state that a fixture can force, on the current build, in both appearances. Simulator "Ting Motion" (iPhone, iOS 27.2), Debug build with the dev server; the appearance set with `xcrun simctl ui <udid> appearance dark|light`; each state forced with `DEV_LAUNCH` (`src/app/devLaunch.ts`) and a fresh launch, then `xcrun simctl io screenshot`. 77 states × 2 appearances.

## Round 3 re-shoot (R3-VISUAL, 2026-12-08): Release, no warnings pill

Every Live, History and Learn state below was shot again on a **Release** build, both appearances, so the Debug "N Warnings" pill no longer covers the controls: 35 Live states (`live-*`, `route-*`, `sheet-*`, `voices-*`), `history-01` to `04`, `learn-01` to `06` and `learn-08` (`learn-06` recording and `learn-07` failed were then re-shot by R3-APP in Release after its card changes: Try again as the primary control after a failed recording, "Listening paused" while the microphone is lent; `voices-confirmed` was re-shot by R3B-VOICE in Release, both appearances, after R3-APP's rule that "This is me" is never offered beside a given name: it sits beside the unnamed "Speaker 2" only, and below the status bar the new captures differ from the earlier ones only by a few anti-aliased pixels at the listen control's edge). Their `-pair.png` files were rebuilt from the new captures. How: `RECORD_LAUNCH` in `src/app/devLaunch.ts` names the route and its fixture (a Release build ignores `DEV_LAUNCH`; Live, Learn, the review session and History's dev states read their fixture parameter in Release only while `RECORD_LAUNCH` is set), a Release JS bundle (`bun run nitro-ui bundle --release --platform ios`) replaces `main.hbc` in a copy of the Release app (`bun run nitro-ui ios --build-only --release`), and each state is a fresh `simctl launch` and `simctl io screenshot` about 6 s later. `history-02-conversation` opens `Conversation` with `conversationId: '<today>/fx12'` and `devState: 'populated'`.

What the Debug pill counted (not re-run in Debug this round; both found in the code that prints them):
- `[platform] secure store … Secure storage is unavailable in this build; keeping secrets in the interim store` (`src/platform/secureStore.ts`, once per launch): the unsigned simulator build has no Keychain entitlement. Ours; it is a property of the unsigned simulator build, and the key falls back to the interim store, as designed. Not fixed here (R3-APP's path; it needs a signed build or a simulator entitlement).
- `[List] Binding row type "<type>" at index <n> took <ms> ms on the UI thread` (NitroUI's `List`, Debug only, once per row type over 8.3 ms): Live's and History's rows. The row render is ours. Not profiled in Release this round; the Release paragraph runs 0–2 hitches over 48 s (`docs/MOTION.md`).

## Round 4 (R4-APP, 2026-12-08): tone result on weak evidence

`learn/learn-07-speak-result-weak-built.png` and `light/learn-07-speak-result-weak-light-built.png` (new fixture `speakResultWeak`: every tone matched only on weak evidence) and `learn-07-speak-result-unclear` in both appearances (re-shot): no sentence and no "unclear" under a syllable on weak evidence, only each pitch drawn over its dotted target and the grade bar; beside a clearly different tone, only the fix ("吃 stays high and level.") and "you" under it. Release JS bundle with `RECORD_LAUNCH` on `ReviewSession` swapped into a copy of the Release app (as in round 3), simulator "Ting Motion", fresh `simctl launch` and a screenshot 7 s later.

`touch/touch-01-hold-top-built.png` and `light/touch-01-hold-top-light-built.png` re-shot (R4-ALIGN; pairs rebuilt): the lone stroke about 40 pt over the top line's peek was the tail of the comma in "Sure, I’d love some.", the line above, pushed up past the top of the transcript by the band, with the top soft edge stood down while the peek reached into it. The edge now shrinks to the room above the band instead (`edgesUnderPeek`, `src/ui/SoftEdges.tsx`), so that line fades out before the cut. Release JS bundle with `RECORD_LAUNCH` on `live-03-speaking`, the touch self-test holding 谢谢 at (45, 200), a screenshot 3.6 s after the hold; above the band no pixel brighter than level 1 of 255 (before: 38 pixels up to 198). Recordings `motion/after7-voices-para-*`: `docs/MOTION.md`, round 4.

`motion/after8-voices-para-{dark,light}.mp4` and strips (R4B-TIDY): the same paragraph with the chunk that has no translation of its own (让他进去看看？) sitting as the next line of the said line above; `motion/continuation-r4b-before-after.png` is round 4 against round 4B at 34.5 s, dark then light. `docs/MOTION.md`, round 4B; calm transcript 12.11.

The soft edges in these captures are the round 3 continuous blur (`docs/MOTION.md`, "Soft edges, measured"): before and after crops at 3x are `motion/soft-edge-r3-*.png`.

**Press and hold** (`touch-01` to `touch-10`, `touch/` and `light/touch-*`, with pairs against the mockups; `touch-listen-pressed` has no mockup): shot with the MotionKit touch self-test (`TING_TOUCH_SELFTEST`, `docs/MOTION.md` "Press"), because `simctl` cannot hold a finger down. The self-test starts the real gesture recognizers under the point; it does not prove a finger reaches them. Holds (01–05) on `live-03-speaking` and `live-18-back-and-forth`; presses: 06 a word (touch-down underline), 07 the English line (a tap row: its 90 ms layer as the tap lands, the frame taken from `motion/touch-07-tap-english-dark.mp4`; in light the same frame shows the sentence sheet starting to arrive), 08 the slow sound in the word sheet, 09 the menu's Phrases row, 10 Hard on the grade bar. The listen control and filled pills used to show a white ring around the pressed fill (their border kept the resting white); fixed in `src/ui/Pill.tsx` and `src/ui/ListenControl.tsx`, and `touch-listen-pressed` is after the fix.

## Layout

| Files | What |
|---|---|
| `<area>/<state>-built.png` | Dark, as built |
| `<area>/<state>-pair.png` | Dark mockup (`docs/design/mockups/<state>.png`) on the left, built on the right |
| `light/<state>-light-built.png`, `light/<state>-light-pair.png` | The same in light (`docs/design/mockups/light/`) |
| `motion/nav-*` | Moving between screens (round 1, APP 2): before/after recordings and strips, `nav-check.py` |
| `motion/soft-edge-seam-before-after-light.png` | The soft edge's seam (APP 7) before (top) and after (bottom) |

## Read this first

- **The yellow "N Warnings" pill** at the bottom of the Debug captures (every state not listed in the round 3 re-shoot above) is the Debug overlay, not the app. It sits over the primary pill's label (Review 20, Paste key, Save). What warns: `[platform] secure store … unavailable in this build` (an unsigned simulator build has no Keychain; `src/platform/secureStore.ts`, once per launch) and NitroUI's Debug-only `[List] Binding row type "turn" … took 9–50 ms on the UI thread` (Live and History rows; worth profiling in Release).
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
| history-05-view-toggles | Not captured | The conversation's ⋯ menu has no development switch to open it |

## Without a mockup

- `route-turn-by-turn`, `route-airpod-and-speaker`, `route-buds-guess`: the ear row's route states (they replace the old `live-14-turn-by-turn`, `live-15/22-airpod-and-speaker`, `live-16/23-buds-guess`, `live-21-turn-by-turn` captures, which showed rejected designs and were removed with `live-16-table`).
- `voices-unknown`, `voices-provisional`, `voices-confirmed`, `voices-owner`: speaker recognition (docs/speaker-id.md). Lin's Chinese, the owner's English, Lin's English, the owner's Chinese, Speaker 2. Unknown and provisional: by language, as `live-22` / `live-24` show. Confirmed (voices known, the owner not yet): still by language, each named voice with a quiet "This is me". Owner known: by voice, as `live-23` / `live-25` show: Lin's English leads in English with her name; the owner's Chinese leads in Chinese with no name and no spotlight.
- Round 2 (R2-APP, 2026-12-07, Debug build, both appearances): `history-02-conversation` (the bottom soft edge now on: the last turn goes out of focus where it runs past the bottom), `live-03-speaking` (the milk turn is three sentence chunks and the one being said, now that the core closes a chunk at every sentence end), `live-32-view-toggles` (the first toggle reads Spelling), `voices-confirmed` ("This is me" on the most recent named turn only), `learn/learn-07-speak-result-failed` (a recording that failed: the reason once, the targets drawn, the grade bar). Recordings `motion/after5-voices-para-*` and `motion/after5-voices-back-*` (Release): names arriving and changing mid-stream, measured in `docs/MOTION.md`.
- `settings-speakers-voices-*`, `settings-data-voices`: the Speakers page on the voiceprints (owner first as "You"; nothing listed until a voice is confirmed) and Data and privacy with "Voices", "Forget voices" and the voices sentence.
- `settings-output-auto-guess`, `settings-main-two-buds`, `first-key-rejected`.

`light/ab/` and the two `light/*-strip.png` files are from the appearance work and are kept as that change's evidence.
