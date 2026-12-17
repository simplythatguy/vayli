# Android, first run (M1-ANDROID, 2026-12-15)

The first time the Android app ran. Emulator `ting36` (Pixel-size 1080 × 2424, 420 dpi, Android 16 / API 36, Google APIs image, arm64, host GPU), Release build (`bun run android --build-only --release --abi arm64-v8a`, then `adb install`), no Gemini key. Screenshots with `adb exec-out screencap`; the appearance set with `adb shell cmd uimode night yes|no`; the font scale with `adb shell settings put system font_scale 2.0`. Learn's card and History's conversation use the recording fixtures (`RECORD_LAUNCH` set for that build only and set back to `undefined`).

## Files

| File | What |
|---|---|
| `first-01-key-{dark,light}.png` | First run, key step |
| `first-01-key-typed-dark-before.png`, `first-01-key-typed-dark.png` | Typing in the key field, dark: before, the text was black on black, the caret Material purple, the pill under the keyboard; after |
| `live-demo-no-key-{dark,light}.png` | Live in its no-key state (the demo conversation) |
| `live-menu-open-{dark,light}.png` | The ⋯ menu with the quick view |
| `search-results-{dark,light}.png`, `search-word-sheet-{dark,light}.png`, `search-word-sheet-slow-playing-dark.png` | Search for "water", the word sheet, the slow sound playing |
| `settings-*-dark.png`, `settings-main-light.png` | Settings and each settings page |
| `history-empty-dark.png`, `phrases-empty-dark.png`, `learn-empty-dark.png` | The empty states a fresh install shows |
| `learn-listen-card-dark.png`, `learn-listen-revealed-dark.png` | A listening card, before and after Show (fixture `listen`) |
| `history-days-dark.png`, `history-conversation-dark.png`, `history-conversation-dark-before.png` | History with a week of conversations (devState `populated`); before, 吃 in "我想吃一点" showed as "想…" |
| `*-font200.png` | Font scale 2.0, after the text-size fix (see below) |
| `motion-push-resolve-dark-strip.png` | Live → Settings, 30 frames a second, after the transition fix |

The `settings-*-dark.png` pages other than `settings-main-dark.png`, the light set and `search-results-dark.png` were taken before the last two renderer changes (text in dp, one pixel of room) and the icon size change; they are otherwise the same build.

## Found and fixed

| What | Cause | Fix |
|---|---|---|
| "Try the demo" left a blank white screen | `MotionGroup.setWave` used `View.generateViewId()` as a `setTag` key; Android requires a resource id and threw | The wave keeps its animators in the group (`Modules/MotionKit/android/.../MotionGroup.kt`) |
| Every icon an empty box | `Icon.tsx` loaded only SF Symbols | Material Symbols bundled (`src/assets/icons/material/`, `src/ui/androidIcons.ts`), drawn so the ink fills the box like SF |
| Typed text invisible in dark; purple caret, handles and selection | The renderer set text black and hint grey; the theme's Material accent | The field reads `textColorPrimary` / `textColorHint` from the theme (renderer patch); the theme sets them, the caret, handles and selection to ink per appearance (`android/app/src/main/res/values*/`) |
| Overscroll stretch | Android 12+ default | `overScrollMode=never` for scroll views and lists in the theme |
| Screen changes cross-faded (both screens visible) | The fragment stack's system fade | `NitroFragment` runs the iOS resolve: blur out, then blur in (renderer patch; `docs/app-shell.md`) |
| Back with the ⋯ menu open left the app | Nothing handled Back for overlays | `src/ui/overlayBack.ts`; Sheet and Menu take Back while open |
| Status-bar icon was a stock Android microphone | `ic_btn_speak_now` | Ting's mark, `res/drawable/ic_listening.xml` (not seen in the status bar: Live never listens without a key) |
| Font scale 2.0: transcript lines ending "…", labels cut | Android scaled every size in sp, and the transcript scaled again | Labels in dp; the app's own transcript scale (≤ 1.35) is the only one, as on iOS (`docs/platform.md` 8) |
| A word cut to "想…" | The layout engine snaps box edges to pixels; a box starting on a half pixel lost one pixel | The text measure reports one pixel of room (renderer patch, `TextMeasurement.kt`) |
| "Stored only on this iPhone." and other "iPhone" copy | Copy written for iOS | `src/app/device.ts`: "phone" on Android |
| First-run pill under the keyboard (both platforms) | The keyboard inset was compared with, not added to, the bottom inset | `FirstRunScreen.tsx` adds it, as Settings and Search do |

## Measured

Cold launch, Release, after `am force-stop`, three runs: `am start -W` TotalTime 170, 143, 144 ms (first window frame). From screen recordings (30 fps), first Ting pixels 216, 250, 216 ms after the launcher's first launch frame, and the Live screen fully resolved (its arrival motion done) 382, 382, 383 ms. Emulator on a Mac: a phone will differ.

## Not checked here

- Sound: the emulator ran with `-no-audio`. With Google's Chinese voice pack installed, both speeds reached the TTS engine (`Synthesis request for locale zho-CHN`, voice `cmn-cn-x-cce-local`); nobody heard it. Without the pack (the emulator's first state) the play buttons did nothing and said nothing.
- TalkBack navigation: TalkBack ran and put focus on each screen's first control, but this emulator would not take TalkBack gestures from `adb` (injected taps activate controls directly; raw `sendevent` swipes and Alt+arrow were ignored). Names and states were read from the accessibility tree TalkBack uses (`uiautomator dump --windows`).
- Everything that needs a key, a microphone, AirPods or a real phone: Live listening, the foreground notification, speaker voices, tone practice (Android has none yet), the Keystore round trip.

# M4-ANDROID (2026-12-16)

Same emulator and Release build path as above. The hanging-mark and "No voice" frames come from a temporary screen mounted through `src/index.tsx` (removed): History-style and Live-style Lists of transcript turns whose Chinese fills a row and ends "？", and a sound pair for 你好 that plays once at launch.

| File | What |
|---|---|
| `m4/hang-list-1.0-before-dark.png` | Live-style List (margin as the List's content padding), HEAD: the 15-character line's "？" cut at the column edge (top right of 点) |
| `m4/hang-list-{1.0,2.0}-after-{dark,light}.png` | After the renderer change: the mark hangs into the margin. Against the before frame at 1.0 only x 1027–1041 px, y 1716–1765 px differ (the cut part of the mark); at 2.0 the frames are identical (no row reaches the edge at the 1.35 cap on this screen width) |
| `m4/hang-rowpadding-1.0-head-dark.png` | History-style List (margin inside the row), HEAD: never clipped, so History was not affected |
| `m4/novoice-late-before-after-dark.png` | Mandarin voice packs removed, network off, play at launch: HEAD (top) shows the pair as if nothing happened; after (bottom) "No voice" |
| `m4/novoice-stopped-play-dark.png` | Voice installed, a launch play stopped by a tap, 0.4 s and 1.9 s after, twice: the pair comes back, no notice |
| `m4/appearance-switch-menu-open-blank.png` | Open defect: switching dark to light with the ⋯ menu open left a black screen (see below) |
| `settings-*-{dark,light}.png` | Every Settings page re-shot on this build (cold launch in each appearance). The Data page includes M4-IOS's uncommitted working-tree changes to `DataScreen.tsx` as they stood at 18:30 |

## TalkBack, driven from the Mac

What works: root adb, then touch events written to the emulator's touchscreen (`sendevent` on `/dev/input/event1`) with `ABS_MT_PRESSURE` and `ABS_MT_TOUCH_MAJOR` set. Without pressure Android treats the contact as hovering, which is why the earlier raw swipes did nothing. A finger resting on a control is explore-by-touch; a fast one-finger fling is TalkBack's next or previous. TalkBack's "Display speech output" (`pref_tts_overlay`, set in its preferences file and restored after) shows each spoken piece on screen. What does not work: `input tap`/`swipe` (injected input skips touch exploration; a tap activates the control directly), `input keycombination ALT DPAD_RIGHT` (TalkBack reacts once, focus does not move) and `adb emu event send` with Alt+Right.

Spoken, in order (pieces joined; the hint "Double-tap to activate. Double-tap and hold to long press" follows a pause on every button):
- **Live** (demo running): "Demo conversation, Button"; each chunk as one phrase, Chinese then English ("嘿，你买完菜了吗？ Hey, did you finish the groceries?"); each Chinese word as a button with its pinyin and state ("嘿, hēi", "大概, dà gài, new word", "星期六, xīng qī liù, new word"); each English word as a separate stop ("Let", "me", "tell", "On", "Saturday"). Fourteen steps ended on the ⋯ button ("Button" and the hint); the transcript kept streaming, so the walk did not reach the other two bottom controls in order.
- **⋯ menu**: on opening, focus takes the whole menu panel. Then "Spelling, Switch, Off", "Word marks, Switch, On", "What was said, Switch, On", "Demo conversation, Button", "Search, Button", "Phrases, Button", "History, Button", "Settings, Button"; next wraps to Spelling.
- **Search** ("water"): the field as an edit box with the hint "English or 中文"; "Clear, Button"; "Cancel, Button"; each result as one button ("水, shuǐ, water", "浇灌, jiāoguàn, to water", "溍, jìn, water", "浇, jiāo, to pour liquid").
- **Word sheet** (水): "Close, Button"; "水"; "Play 水, Button"; "Play 水 slowly, Button"; "shuǐ"; "water"; "Mark known, Button"; "Save, Button"; next wraps to Close and never reaches the results behind the sheet, though they stay in the accessibility tree.
- **Settings**: "Back, Button"; "Settings, Heading"; "Gemini key, Not set, Button"; "Speakers, Button"; "Words you know, None, Button"; "Spelling, Sound it out, Button"; "Data and privacy, 0 B, Button"; "Latency, Button"; "About, Button".

Found, not fixed (outside this unit; all three fixed in M5 below):
- Every pressable control offers "double-tap and hold to long press", including ones with no long-press action. `src/ui/press.ts` builds each control from a `LongPressGestureRecognizer` (the 'hold' mode uses one with duration 0; the 'tap' mode always adds a 0.5 s one), and NitroUI's Android `GestureDispatcher` marks any view with a long-press recognizer long-clickable.
- On Live, each English word is its own TalkBack stop.
- Switching appearance while a screen is pushed or the ⋯ menu is open: the recreated activity drew a black screen and, on a Settings page, the system reported "Input dispatching timed out (Application does not have a focused window)" and showed its "isn't responding" dialog. On Live with nothing open, the switch works.

# M5-SWITCH (2026-12-16)

Same emulator, Release builds (`bun run android --build-only --release --abi arm64-v8a`); "before" is the M4 Release APK (HEAD `a209c11`). iOS on the simulator "Ting Motion" (iOS 27.2), Release; the appearance set through the device tool's `settings appearance`, element dumps from its accessibility snapshot (`snapshot --actions`: elements, labels, traits and custom actions as XCTest reads them, not what VoiceOver speaks).

## Appearance switch with a screen open

Cause: NitroUI 0.4.0 lets Android recreate the activity on a light/dark change and re-hosts the retained React tree in the new one. With a pushed screen, the ⋯ menu, a sheet or Search open, the recreated window never drew its first frame: `dumpsys window` showed it `DRAW_PENDING`, not shown, and `dumpsys gfxinfo` counted the same 445 frames before and after, so the system had no focused window to give input to (the "isn't responding" dialog). Which pre-draw gate held it (the splash screen's keep condition, which waits for no pending layout, or the window's own hold-one-frame listener) was not pinned down. Live with nothing open redrew.

Fix: the activity takes the change in place (`android:configChanges="uiMode|fontScale"`; `MainActivity.onConfigurationChanged` sets the window background and system bars for the new appearance and calls `AndroidHost.configurationChanged`, renderer patch), the renderer's appearance listener tells JS, and the same views re-render in the new colours. A text field re-reads its text and hint colours and re-tints its caret, handles and selection (a reloaded caret drawable came back white from the drawable cache, invisible on white, so it is tinted from `colorControlActivated`).

| File | What |
|---|---|
| `m5/switch-menu-before.png` | ⋯ menu open, dark → light: black |
| `m5/switch-settings-key-before.png` | Settings, then Gemini key pushed, then light: black |
| `m5/switch-search-before.png` | Search "water" (keyboard up), then light: black; right, the same list with the keyboard down |
| `m5/switch-sheet-before.png` | Word sheet over the results, then light: black |
| `m5/switch-menu-after.png` | Menu open: dark → light → dark, the menu stays open and redraws (the demo keeps running behind it) |
| `m5/switch-settings-key-typed-after.png` | Gemini key with "typedtext" typed: switch to light keeps the page, the text and the focus; typing continues ("typedtextmore") |
| `m5/switch-caret-after.png` | The caret, six frames each: dark, after the switch to light (black caret), after the switch back (white) |
| `m5/switch-search-scrolled-and-sheet-after.png` | Search scrolled down: light keeps the scroll; the sheet opened in light, then dark |
| `m5/fontscale-settings-pushed-before.png` | Before `fontScale` joined the list: font scale 1.0 → 1.3 with Settings pushed was black (the same recreation) |
| `m5/fontscale-settings-pushed-after.png` | After: Settings pushed, font scale 1.3 (the page stays; its labels keep their size by design), Back to Live (the transcript at the larger scale), font scale 1.0 again (it shrinks) |
| `m5/ios/switch-*.png` | iOS, before any change: menu, Gemini key with typed text, Search scrolled and its sheet, each dark → light → dark, all redrawn in place; `switch-sheet-after.png` the same on the M5 build. iOS needed no change |

## TalkBack

Driven as in M4 (root, touches with pressure, "Display speech output" on and removed after).

- **Long press offered only where there is one.** Before, "More" said "Button … Double-tap to activate. Double-tap and hold to long press"; after, "More, Button … Double-tap to activate" (`m5/talkback-more-hint-*.png`). A Settings row: "Speakers, Button, Double-tap to activate" (`talkback-settings-row-after.png`). A Search recent, whose long press opens its menu, still offers the hold (`talkback-search-recent-hold-after.png`). The node dump after (`m5/live-nodes-after.txt`): "Demo conversation", the bottom controls and every English line clickable only; the transcript's Chinese words keep long-clickable (their 0.35 s hold).
- **The English line.** Before, a finger on an English line focused the whole line but TalkBack spoke it a word at a time ("Hello," … "tonight", one text view per word); after, it is one button named by its sentence and spoken at once ("Hello, tonight let's cook together,", `talkback-english-line-*.png`). A swipe walk through the running demo (12 steps on HEAD) also visited single English words; it moves too much to count stops, so the claims above rest on the touch probes. A chunk element is now one stop (screen-reader focusable), so text inside it is never a stop of its own.

## iOS: nothing lost or gained

Element dumps before (the same build without the two JS changes) and after, `m5/ios/elements-*.txt`: Live (each finished chunk one element, lead line first, the same "Look up" actions; no new English element), the ⋯ menu, Settings, Search results and the word sheet. Menu, Settings and Search are identical; Live differs only in what the running demo had scrolled into view; the sheet was dumped for 水利 before and 水 after (same controls and order).

