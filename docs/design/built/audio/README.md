# Audio sheet and Settings › Audio, as built (AUDIO-UI, 2026-12-16)

Design B (`docs/design/mockups/output-visual/b-language-rows/`). Simulator "Ting Motion" (iPhone, iOS 27.2). A Release JS bundle
with `RECORD_LAUNCH` (`src/app/devLaunch.ts`, set back afterwards) swapped into a copy of the Release simulator app; each
state a fresh `simctl launch` and `simctl io screenshot` 7 s later. Live states are fixtures in `src/screens/live/fixtures.ts`
(`audio-01` to `audio-05`, `route-chinese-silent`) with their own memory settings store; the page is `SettingsOutput` with
dev state `routeAutoGuess`. The engine fields `earbudsConnected`, `airpodsMicAvailable`, `englishPlaying` and `chinesePlaying`
are set by the fixtures (the engine unit adds them to the route event).

| File | State |
|---|---|
| `audio-01-one-airpod-auto-{dark,light}` | One AirPod, Automatic (a guess): 中文's bud drawn quiet |
| `audio-02-two-airpods-corrected-{dark,light}` | Two AirPods, one each, chosen by hand: ↺ Automatic |
| `audio-03-no-airpods-{dark,light}` | No AirPods: iPhone or no sound, in turn; no microphone row |
| `audio-04-chinese-silent-{dark,light}` | 中文 set to no sound |
| `audio-05-airpod-mic-{dark,light}` | Listening with the AirPod: the call-mode line |
| `settings-06-page-{dark,light}` | Settings › Audio, the same panel on a page |
| `route-chinese-silent-dark` | Live's ear row with 中文 silent (sheet closed) |
| `audio-02-…-dark-xxxl`, `audio-05-…-dark-xxxl` | Largest Accessibility text size: English's places wrap under its name; nothing cut |

Differences from the mockups: the sheet is the app's translucent sheet material, so the bottom bar's listen control shows
faintly through it behind the microphone row (the word sheet shows the same); the call-mode line is the brief's wording and
wraps to two lines; the Settings page's level mark shows dots because the fixture engine sends no level events (the mockup
draws English playing).
