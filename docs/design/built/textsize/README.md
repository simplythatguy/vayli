# Labels at the system text size (round 9, I1)

iOS simulator "Ting R9 iPhone 14" (iPhone 14, iOS 27.2), Release builds (`bun run nitro-ui ios --device <udid> --release`),
system text size Accessibility Extra Extra Extra Large (scale about 3.1), so every label is at the cap, `UI_TEXT_SCALE.max`
1.7 (`src/ui/textSize.ts`). Fixture screens opened with `RECORD_LAUNCH` for that build only; Live from a plain Release
build through "Try the demo". Screenshots are in points (390 × 844).

- `ios-cap170-settings-*`: Settings, Data and privacy, Spelling, Gemini key, Latency, Speakers, dark and light. Rows grow,
  titles wrap ("Data and privacy" on two lines, the back button on its first line), values keep at most half the row.
  Spelling's "Both" stacks its respelling over its pinyin. The key field's text is the system's own size (NitroUI's
  `TextInput` has no font prop).
- `ios-cap170-history-*`: the list (time column widened with the scale), a conversation (the transcript keeps its own
  1.35 cap), the word sheet over it (its English line, drawn natively on iOS, now scales with the labels).
- `ios-cap170-learn-*`: the listening card's answer with the grade bar; the speaking card's result (respellings whole,
  punctuation on the Chinese line).
- `ios-cap170-live-*`: Live in the demo and its ⋯ menu (wider with the scale, rows wrap).
- Before / above the cap: `ios-cap220-*` (cap raised to 2.2: "Add your k…", "Ag…", "So/un/d it/ou/t");
  `ios-cap165-speak-card-before.png` (Debug; first and third: the system's first accessibility size, about 1.45; second
  and fourth: the cap at 1.65 before Spelling stacked "Both" and before the speaking card's columns could widen: "Bo/th",
  "ch… luh"); `ios-ax-history-time-column-before.png` (History's time
  column cut "9:4 / 0…" before it scaled).

Android: not shot. The scaling is the same JavaScript on both platforms (`src/ui/Text.tsx`; Android draws `Text` in
points since the renderer patch, `docs/platform.md` section 8), and the Gradle release build passes, but this unit's
device tools could not reach the Android SDK, so no Android screen was seen at the cap.
