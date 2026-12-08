# App icon

The mark is the listen control's meter (`size.meter` in `src/theme/tokens.ts`: five bars 4 wide and 4 apart, a still dot 4 tall, a full band 28 tall), scaled by 14 on a 1024 canvas: white on black, no gradient, no gloss, no letter or character, so it survives a rename.

| Candidate | What it shows |
|---|---|
| `a-rest.svg` | The five still dots of a quiet room. |
| `b-rise.svg` | **Chosen.** The dots at rest, the middle band risen by a voice (levels 0, 0.35, 1, 0.35, 0). |
| `c-voice.svg` | One band frame of speech, low bands loudest (levels 0.45, 1, 0.7, 0.3, 0). |

`home-mock-candidates.jpg`: each at home-screen size (180 px, iPhone at 3×) on a dark and a light wallpaper. `simulator-home-dark.jpg` and `simulator-home-light.jpg`: the installed icon on the simulator's home screen (iOS 27.2, Release build).

Why Rise won: it holds both states of the control in one still, calm, symmetric figure, which reads as prestigious and modern; Rest reads as a "more" (…) menu, and Voice reads as a stock audio waveform.

Installed:
- iOS: `ios/NitroUI/Theme.xcassets/AppIcon.appiconset`, one 1024 image for the default, dark and tinted appearances (the ground is already black; a transparent dark variant would take the system's gradient ground). Build setting `ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon`.
- Android: adaptive icon `res/mipmap-anydpi-v26/ic_launcher.xml`: black ground (`ic_launcher_background`), the same mark as a vector at 1 unit = 1 dp (`res/drawable/ic_launcher_mark.xml`, 36 dp wide inside the 66 dp safe zone), and the same vector as the monochrome layer for themed icons.
