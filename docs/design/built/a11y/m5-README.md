# M5-POLISH checks (2026-12-16)

iOS: Release build (`bun run nitro-ui ios --build-only --release`), simulator "Ting Motion" (iOS 27.2), dark; each state a Release JS bundle with `RECORD_LAUNCH` set for that bundle only, copied into a copy of the app. Android: Release build (`bun run android --build-only --release --abi arm64-v8a`), emulator `ting36` (API 36), dark, TalkBack on with its speech overlay, driven by root touch events as in `docs/design/built/android/README.md` (M4). Each Android sheet: per TalkBack "next", the frame with TalkBack's focus box and the speech overlay at five moments over about 2 s. TalkBack's default order speaks a state before the name ("On, Save audio clips, Switch").

## "No voice" is announced

`novoice-announce.txt`: a temporary screen (removed) with a sound pair whose notice shows at 3 s, goes at 8 s, shows at 10 s, goes at 15 s; launched with `TING_A11Y_ANNOUNCE=1`. Two `[A11yAnnounce] "No Chinese voice on this iPhone"` lines, 7.0 s apart (the two shows), none when it goes; the dumps show the notice as one element while shown and the pair otherwise. VoiceOver is not on the simulator, so this shows the announcement is posted, not that VoiceOver speaks it. Before the change MotionKit skipped a live region's first label (`base.spokenLabel != nil`), so a notice that is a new view each time was never posted; not re-run on the old build.

`m5-android-novoice.png` (Android, same screen, TalkBack on, a frame every ~0.3 s from launch): when the notice shows, TalkBack speaks the notice, both times. The words in the overlay read "…on this iPhone" only because the temporary screen was mounted before `installPlatform()` ran, so `device.name` still held its default; the app calls `installPlatform()` at startup (`src/App.tsx`), which sets "phone" on Android (`setDeviceIsIPhone(Platform.OS === 'ios')`, `src/platform/install.ts`), so in the app the notice's words start "No Chinese voice on this phone" (`unplayableNotice`, `src/screens/live/SoundPair.tsx`; since round 9 followed by "Get voice" where the phone has a screen to add one). Not re-run on Android (round 9: the emulator was not available to this unit's device tools). Here TalkBack's focus was on "Play 你好", which the notice replaces, and TalkBack moved its focus to the notice; that it would also be spoken with focus elsewhere was not isolated.

## Latency and Settings rows read their values

- iOS dumps: `settings-latency.txt` (each row "title" value "…"; M4's read titles only), `settings.txt`, `settings-output.txt`, `settings-data.txt`, `settings-ear.txt` (devState `routeMono`: "Your ear" is read as text, then its Left and Right buttons; before, the row was one text element and the choice could not be reached). `m5-ios-latency-after-dark.png`: the screen is unchanged to the eye.
- Android: `m5-android-latency-before.png` (the row's value as TalkBack's state description: "1.04 s, Slowest 5%"), `m5-android-latency-after.png` ("Slowest 5%, 1.04 s", every row), `m5-android-settings-after.png` ("Gemini key, •••• 7Qx" … "Latency, 0.62 s behind").

## Settings › Data: one stop for "Save audio clips"

`m5-android-data-before.png` (HEAD's `ListRow`): the row ("On, Save audio clips, Switch"), then the switch inside it as a second stop (same words, focus box on the switch). `m5-android-data-after.png`: the row, then "Saved clips, 4.2 MB". iOS was one element before and after (`settings-data.txt`).

## Learn: revealing a listening card waits once

`../motion/m5-listen-reveal-{before,after}-release.mp4`, `../motion/m5-listen-reveal-strip.png` (before above, after below; frames at 2.20, 2.40, 2.55, 2.65, 2.75, 2.85, 3.05 s, each the last recorded frame at or before that time). Fixture `listen`, Show pressed by agent-device; the card area's mean brightness per recorded frame (the recorder writes a frame only when the screen changes):

| | Before 1 | Before 2 | After 1 | After 2 |
| --- | --- | --- | --- | --- |
| Front starts to leave | 2.210 s | 2.238 s | 2.240 s | 2.243 s |
| Front gone | 2.495 s | 2.520 s | 2.515 s | 2.520 s |
| Answer's first frame | 2.782 s | 2.783 s | 2.563 s | 2.568 s |
| Empty card | 287 ms | 263 ms | 48 ms | 48 ms |
| Show to answer | 572 ms | 545 ms | 323 ms | 325 ms |

The front is fully gone before the answer begins in every run. The speaking card is unchanged: it does not use this path, and `choreo.answer` (with its 0.22 s delay, which `SpeakCard` adds its trace delays to) is not changed.
