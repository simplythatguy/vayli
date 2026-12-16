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
