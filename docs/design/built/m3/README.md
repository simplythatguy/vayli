# M3-UI checks (iOS simulator "Ting iPhone 14", iOS 27.2, Debug, 2026-12-15)

| Files | What they show |
|---|---|
| `settings-main-demo-after-{dark,light}.png` | Settings after the demo conversation ran for about 25 s: the Latency row has no value (it read "0.11 s behind" from the demo's scripted timings before) |
| `settings-latency-demo-after-{dark,light}.png` | Settings › Latency in the demo: "Nothing measured yet" |
| `hang-1.0-{before,after}-dark.png` | Lead Chinese lines at text scale 1 that fill a row, ending ？, …… and ？”. Before: the hanging …… was cut to one "…" pressed against the screen's edge. After: ？ hangs inside the margin; …… and ？” ride with their character and wrap with it |
| `hang-1.35-{before,after}-dark.png`, `hang-1.35-after-light.png` | The same at the 1.35 cap. The lower half of each frame is the sound pair's "No voice" state (end-aligned, start-aligned, large) above the normal pair |
| `settings-key-after-{dark,light}.png` | Settings › Gemini key: "Get a key" on the 20 pt margin with "API key" and the boundary line (it was 8 pt left of it) |
| `first-key-short-{before,after}-dark.png`, `first-key-short-after-light.png` | First run with "abc" typed: 14 pt left of the centre line before, on it after |

The hang and sound-pair frames come from a temporary screen mounted through `src/index.tsx` for this check (removed); "before" frames ran HEAD's `src/ui/transcript/{layout.ts,Word.tsx,TranscriptLine.tsx}` and `src/ui/TextField.tsx` on the same build. The sound pair's "No voice" was shown by passing its notice; the simulator has a Mandarin voice, so the failing play itself is checked by `src/platform/__tests__/speech.test.ts`, not on screen. The "Warnings" pill is NitroUI's Debug console.
