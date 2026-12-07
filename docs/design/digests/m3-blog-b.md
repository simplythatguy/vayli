# Material 3 blog digest, part B

Scope: the second half of the saved m3.material.io blog posts, files 57 to 111 in sorted order (55 posts, from `jetpack-compose-beta` to `year-in-the-life-material-design-advocate`). I read every file in full. Part A covers files 1 to 56.

Coverage notes:

- No file is empty. Four posts are announcements with no design content: `material-design-blog-welcome`, `material-design-youtube-channel`, `relay-in-alpha` and both WordPress plugin posts. Six more are only event or tool roundups: `material-google-io21/22/23`, `material-ads-2022`, `material-3-figma-design-kit` and `year-in-the-life-material-design-advocate`.
- **Gap:** none of these 55 posts covers M3 Expressive (2025) or spring motion. The newest post is from Dec 2024. The word "spring" appears only as the season or in "springboarding". The research on what people find easier to use comes from the older studies below. The coordinator should get the Expressive research and the spring tokens from the spec pages or from part A.

---

## a. Posts read

| # | Post | Date | One-line takeaway |
|---|---|---|---|
| 1 | https://m3.material.io/blog/jetpack-compose-beta | 2021-02-24 | Material surfaces in dark theme come with desaturated colours, elevation overlays and limited colour accents built in. |
| 2 | https://m3.material.io/blog/jetpack-compose-catalog | 2021-05-19 | A catalog app with three screens (home, component, example). Its dark theme shows elevation overlays and limited accents. |
| 3 | https://m3.material.io/blog/localization-principles-techniques | 2021-08-30 | Translated text can grow 30% or double. CJK system fonts are heavier than Latin ones, so match weights (Noto). Never break a CJK word across lines. Pair an ambiguous icon with a word. |
| 4 | https://m3.material.io/blog/m3-a11y | 2022-05-11 | I/O 2022 accessibility launch: a redesigned switch, and colour schemes with the needed contrast ratios "by default". |
| 5 | https://m3.material.io/blog/material-3-carousel-research-design | 2023-05-10 | A quantitative test (202 people, 5 variants) and a qualitative test (2 variants): how heavy the choice is and whether it is a deep browse or a quick grab decide which carousel fits. |
| 6 | https://m3.material.io/blog/material-3-compose-1-1 | 2023-05-10 | Standard vs modal bottom sheet (the modal one separates clearly for focus). Plain tooltips for icon-only controls. The top app bar changes colour or hides when content scrolls. |
| 7 | https://m3.material.io/blog/material-3-compose-1-2 | 2024-02-07 | Surface roles become fixed colours (surface dim and bright, five container levels) instead of being mixed with primary at runtime. |
| 8 | https://m3.material.io/blog/material-3-compose-1-3 | 2024-09-10 | Tone-based surfaces replace the +1 to +5 elevation levels. Progress bars get rounded ends, a gap and a stop indicator. The pull-to-refresh sample adds a refresh button as an accessible alternative to the gesture. |
| 9 | https://m3.material.io/blog/material-3-compose-stable | 2022-10-24 | The switch gets a larger touch target and a thumb that grows when pressed. There are 15 type styles. Default shape scale: 4/8/12/16/28 dp. |
| 10 | https://m3.material.io/blog/material-3-figma-design-kit | 2022-10-18 | Design kit: 28 components, 1,984 variants, 429 styles, with token and accessibility metadata. |
| 11 | https://m3.material.io/blog/material-3-slot-components-figma | 2024-11-04 | Slots let container components (cards, sheets, lists) hold any content without breaking the library link. |
| 12 | https://m3.material.io/blog/material-ads-2022 | 2022-10-24 | Roundup of Android Dev Summit 2022: the site redesign, Compose M3 stable, the design kit and Relay. |
| 13 | https://m3.material.io/blog/material-density-web | 2020-01-16 | Each density step takes 4 px off. Dense layouts are worse for focused tasks. Touch targets stay 48 px or more. Denser components need wider margins. |
| 14 | https://m3.material.io/blog/material-design-2022-roundup | 2022-12-15 | 2022 highlights: grade research, more than 50 time-picker variants tested, a switch redesigned from accessibility findings, Roboto Flex (12 axes) and Material Symbols. |
| 15 | https://m3.material.io/blog/material-design-awards-2021 | 2021-09-16 | Award criteria. A dark theme should be "beautiful and legible, day and night". Motion should reveal "information at just the right moment". |
| 16 | https://m3.material.io/blog/material-design-blog-welcome | 2020-09-01 | Editor's letter. No design content. |
| 17 | https://m3.material.io/blog/material-design-for-large-screens | 2021-05-14 | Layout anatomy (body, navigation, app bars) and leading/trailing edge terms. The "push" behaviour was removed to keep the body's context. |
| 18 | https://m3.material.io/blog/material-design-wordpress-plugin-030 | 2022-01-05 | WordPress block patterns. No design lesson. |
| 19 | https://m3.material.io/blog/material-design-wordpress-plugin | 2021-02-16 | An experimental WordPress theme and plugin. No design lesson. |
| 20 | https://m3.material.io/blog/material-design-xr-dev-preview | 2024-12-12 | In XR, navigation moves to orbiters and panes become panels. Spatial elevation is used to get attention and improve legibility. |
| 21 | https://m3.material.io/blog/material-design-youtube-channel | 2020-10-20 | Announces the YouTube channel. Announcement only. |
| 22 | https://m3.material.io/blog/material-google-io21 | 2021-05-06 | I/O 2021 session list, including a UX-writing workshop. Schedule only. |
| 23 | https://m3.material.io/blog/material-google-io22 | 2022-05-11 | I/O 2022 session list. Fixed font styles are "a legacy of the printing process" that variable fonts remove. |
| 24 | https://m3.material.io/blog/material-google-io23 | 2023-05-01 | I/O 2023 session list. Predictive back shows where a gesture will go "ahead of time to reduce unexpected outcomes". |
| 25 | https://m3.material.io/blog/material-icons-sehee-lee-interview | 2022-05-11 | Icon process: find a metaphor that works across cultures, squint, and take away detail. The 4k icon misread in Cyrillic. Symbols has 4 axes (fill, weight, grade, optical size). |
| 26 | https://m3.material.io/blog/material-io-redesign | 2022-10-18 | Do/Don't labels use blue instead of red and green, with 3 signals (text, icon, colour). Icons change weight and fill for state. Text changes grade so it does not reflow. Whole pages move as one unit. |
| 27 | https://m3.material.io/blog/material-partner-studies | 2018-05-08 | Lyft (labelled extended FAB), NPR (touches of blue only on key actions), Pocket Casts (artwork colour reserved for interactive parts and progress), Zappos (backdrop). |
| 28 | https://m3.material.io/blog/material-theme-builder-2-color-match | 2023-12-19 | Theme Builder 2.0 adds contrast themes for accessibility and "color match" for keeping brand colours. |
| 29 | https://m3.material.io/blog/material-theme-builder | 2021-10-27 | Tokens are the single source of truth. Reference colour roles, never hard-coded values, so dark mode and dynamic colour can swap them. |
| 30 | https://m3.material.io/blog/material-you-large-screens | 2023-04-29 | Window size classes and panes. Move the body away from display cutouts. |
| 31 | https://m3.material.io/blog/mda-2020-winners | 2020-12-14 | KAYAK dark theme: an orange accent "used sparingly", blue-grey surfaces instead of pure black to keep elevation. Epsy: longer timings feel calm. |
| 32 | https://m3.material.io/blog/mda-2021-winners | 2021-12-16 | Post-it: restrained motion plus sound and haptics. Meetly: designed dark-first, desaturated illustrations, and removed anything "too eye-catching". |
| 33 | https://m3.material.io/blog/migrate-android-material-components | 2020-04-16 | Migration guide. Use theme attributes and "on" colours. The default text field is "backed by user research". Shape drawables do not support gradients. |
| 34 | https://m3.material.io/blog/migrating-material-3 | 2021-10-27 | Tonal palettes run from 0 to 100. Top bars show elevation with colour, not shadow. Navigation: outlined icon when inactive, filled icon in a pill when active. |
| 35 | https://m3.material.io/blog/motion-research-container-transform | 2022-01-20 | Seven transitions and a jump cut were tested. "A clear majority" preferred the container transform because it kept their mental model and felt warm. |
| 36 | https://m3.material.io/blog/noto-announcement | 2021-09-16 | Noto Sans CJK is the first variable-weight font that covers all CJK characters in the BMP. Noto keeps the same quality across scripts. |
| 37 | https://m3.material.io/blog/readability-consortium | 2022-02-15 | Letting each reader set font, size and spacing may help reading. An optical-size axis makes small text more legible. |
| 38 | https://m3.material.io/blog/readability-research | 2022-05-11 | 184 participants. Dark mode was read consistently faster. Grade made no difference in dark mode. At the default grade, light and dark mode read the same. |
| 39 | https://m3.material.io/blog/readex-pro-legibility-arabic-type-design | 2023-03-09 | Match how heavy text looks across two scripts (the Latin bold was made lighter to match the Arabic). Wider spacing that the reader chooses helped a language learner. |
| 40 | https://m3.material.io/blog/reduce-reflow-with-web-fonts | 2021-09-09 | Unexpected layout shift as fonts load hurts the experience. There is a trade-off between showing the right font and avoiding the shift. |
| 41 | https://m3.material.io/blog/relay-in-alpha | 2022-10-24 | Relay alpha: early users report reaching a first UI build 10x faster. Announcement only. |
| 42 | https://m3.material.io/blog/relay-ravn-case-study | 2023-02-02 | Ravn has about 12 designers for 100+ developers. Tokens and a standard component structure give everyone a shared language. |
| 43 | https://m3.material.io/blog/research-state-of-design-systems-2020 | 2020-12-16 | Survey: icon library 84%, UI kit 83%, style guide 75%. 80% of companies build their design system in-house. |
| 44 | https://m3.material.io/blog/roboto-flex | 2022-05-05 | 12 axes. Automatic optical size means "leave the weight at 400 for all the styles". The default numerals are now proportional. A thin-stroke axis helps small text. |
| 45 | https://m3.material.io/blog/roboto-serif | 2022-02-16 | Optical sizes: small sizes need lower stroke contrast, more open spacing and taller x-heights. |
| 46 | https://m3.material.io/blog/science-of-color-design | 2022-02-17 | HCT colour space. Contrast becomes a tone difference: 50 for elements smaller than 40 dp, 40 for larger ones. At HSL lightness 50, true lightness runs from 33 to 96. |
| 47 | https://m3.material.io/blog/shantell-martin-variable-font | 2023-03-07 | Letters that are easy to tell apart and generous spacing feel approachable. A "tiny, fancy font" feels intimidating. |
| 48 | https://m3.material.io/blog/sil-typefaces | 2023-03-22 | Andika is built for new readers: distinct letterforms and room for diacritics. OpenType moves a tone mark so it does not collide with a letter. |
| 49 | https://m3.material.io/blog/start-building-with-material-you | 2021-10-27 | Launch of Material You: dynamic colour, components refreshed with "improved use of white space and new state indicators", design tokens. |
| 50 | https://m3.material.io/blog/ten-steps-ios-android-design | 2021-04-16 | Content first. Lists use dividers sparingly and no row indicators. Each platform's motion should be respected. 16 dp margins, 8 dp grid with 4 dp for type. |
| 51 | https://m3.material.io/blog/testing-material-3 | 2024-05-13 | M2 vs M3 email app (229 people): M3 was more informative (92%), guided attention better (81%) and was more obvious to use (77%). M2's colourful bar won only on "playful" (65%). |
| 52 | https://m3.material.io/blog/tone-based-surface-color-m3 | 2023-03-23 | Five surface container roles that are not tied to elevation. Dark-theme surfaces were made slightly darker. Neutral chroma went from 4 to 6. |
| 53 | https://m3.material.io/blog/whats-new-design-kit | 2023-05-19 | Prototyping states in the kit, prominent label styles, and fixed accents that stay the same across light and dark. |
| 54 | https://m3.material.io/blog/why-we-recommend-material-design-components-android | 2020-08-25 | Consistency means patterns learned in one app carry over to others. Elevation overlays are used "when shadows don't read". |
| 55 | https://m3.material.io/blog/year-in-the-life-material-design-advocate | 2021-04-22 | The story of the advocacy team's work. No design lesson. |

---

## b. What the posts teach that the spec pages do not

### Research on what people found easier to use, and why

No post in this half covers M3 Expressive. These are the studies it does contain:

- **M3 vs M2, judged on hierarchy, utility and style** (https://m3.material.io/blog/testing-material-3). The researchers built the questions after interviews showed that an interface must communicate "Hierarchy… Utility… Style". In an email app compared by 229 US participants:
  - 81% said M3 "more effectively guided their attention".
  - 92% found M3 "more informative".
  - 77% found it more "obvious how to use".
  - 76% found its main function clearer.
  - 63% found M3 more creative, and 63% preferred its personality.
  - The only reversal: "65% of respondents thought the Material 2 design was more playful". The authors credit that to M2's colourful top app bar.

  The authors' explanations for M3's lead:
  - "The Compose button is bigger… and includes a text label… more visible with a more obvious function."
  - "Makes names of the people you're chatting with more prominent. Perhaps the most important characteristic of a conversation is who it's with."
  - A large search bar replaced a small icon button, which "maybe… makes it feel easier to find what you're looking for".

  Their reason for following conventions: "Leveraging the user's learned experience… allows interfaces to make more space for content and action, rather than instruction."
- **Container transform** (https://m3.material.io/blog/motion-research-container-transform). Participants saw "one of seven transitions, or no transition at all (also called a jump cut)" in a food-ordering app.
  - "A clear majority of participants told us they prefer the container transform." It "helps users build a mental model… so they don't get lost… it felt like they never left the page."
  - The few who preferred a jump cut or fade-through called them "efficient" and "quick". Those transitions "were considered overwhelming and uncomfortable for most".
- **Carousel** (https://m3.material.io/blog/material-3-carousel-research-design). A quantitative study of 5 variants with 202 participants, then a qualitative study of the 2 best.
  - People were less sure how many items there were in the vertical and single large "hero" variants.
  - Which variant fit a context depended on two things: a deep browse vs a quick grab, and "the weight of the commitment". For a big decision people "wouldn't want to swipe through too much content at once, or to do so too quickly."
  - The size of the last, partly visible item was varied to signal "There's more content here!"
- **Font grade by mode** (https://m3.material.io/blog/readability-research). 184 participants (the number came from a power analysis). Each read a two-word phrase, then typed it back. Measured: reading time, typing time and Levenshtein accuracy.
  - "Readability in dark mode… appears to be consistently higher than readability in light mode."
  - Grade had no effect in dark mode.
  - In light mode, grade 150 vs −112.5 was "about a tenth of a second (1.92 to 2.02 seconds)" for two short words.
  - At the default grade (0), there is "not a significant difference in readability between light and dark mode."
  - The authors extend this to text "used both when you're right next to it or when you're across the room."
- **Time picker**: Research and Design "test[ed] over 50 unique variants of the time picker… finding a more usable solution for 24-hour clock users" (https://m3.material.io/blog/material-design-2022-roundup).
- **Text fields**: the default MDC text field is "a new, improved version backed by user research" (https://m3.material.io/blog/migrate-android-material-components).

### Dark theme lessons

- **Elevation with tone, not shadow.**
  - KAYAK used "dark blue-grey surfaces – rather than pure black" so it could "retain the same elevation model across light and dark themes. The higher their surfaces are elevated, the closer they are to an implied light source… a subtly lighter surface color… cast shadows… are still dark" (https://m3.material.io/blog/mda-2020-winners).
  - M3 top bars now show elevation with colour: "Before Material You, top app bars used shadow… Color is now the primary indicator of elevation" (https://m3.material.io/blog/migrating-material-3).
  - The overlays exist "when shadows don't read" (https://m3.material.io/blog/why-we-recommend-material-design-components-android).
- **Accent kept small.**
  - KAYAK's orange is "used sparingly to give prominent elements, such as their most important navigation icons, top hierarchy, leaving the majority of space dedicated to dark surfaces" (https://m3.material.io/blog/mda-2020-winners).
  - The Compose dark theme ships "desaturated colors for accessibility, elevation overlays, and limited color accents" (https://m3.material.io/blog/jetpack-compose-beta).
- **Remove what glares in dark.** Meetly replaced "bright background colors with darker, less saturated alternatives". It also removed elements that became "too eye-catching" or "looked out of place" when switching themes, which the post calls "an important optical test" (https://m3.material.io/blog/mda-2021-winners).
- **Dark-first design.** Meetly treats "the dark theme [as] a starting point, not an add-on" (https://m3.material.io/blog/mda-2021-winners).
- **Why dark at all.** Uses named: "low-light environments, extending battery life" and reacting to preference. The award criterion was "beautiful and legible, day and night" (https://m3.material.io/blog/material-design-awards-2021).
- **Reading speed.** Dark mode was read faster than light mode, and the default grade needs no change for dark (https://m3.material.io/blog/readability-research).
- **Surface tones.** In 2023 the dark-theme surface roles were "slightly darkened" and neutral chroma went from 4 to 6. There are five container roles, from "lowest" to "highest" emphasis (https://m3.material.io/blog/tone-based-surface-color-m3).

### Colour and contrast

- **Contrast as a tone difference (HCT)** (https://m3.material.io/blog/science-of-color-design).
  - "To meet WCAG contrast requirements, smaller elements (less than ¼" or 40 dp) require a tone difference of 50 with their background, larger elements require a tone difference of 40."
  - HSL is not a reliable guide: "At HSL 'lightness' 50, accurately measured lightness ranges from 33 to 96!"
  - Monet's *Impression, Sunrise* is the example that only luminance carries legibility: "When viewing the image in black and white… the sun disappears completely."
- **Do not rely on red and green.** "Nearly 10% of people struggle with red-green colorblindness… with the assurance of 3 signifiers: text, icon, and color, we felt confident in making the call to depart from typical affirmative and negative semantic colors". Blue became the affirmative colour (https://m3.material.io/blog/material-io-redesign).
- **State without colour alone.** "Rather than relying solely on color to indicate state change, readers are also given the visual signals of icon weight and fill… icons become filled when an item is selected" (https://m3.material.io/blog/material-io-redesign).
- **Colour reserved for interaction.**
  - Pocket Casts: "Color extracted from podcast artwork is reserved for interactive components and progress indicators" (https://m3.material.io/blog/material-partner-studies).
  - NPR: "Touches of blue emphasize key actions" (same post).
- **Colour as personality.** A colourful bar reads as playful, not as clearer (65% M2 "more playful"; https://m3.material.io/blog/testing-material-3). "If you want your app to feel playful, consider including big splashes of color."
- **Restraint used for wayfinding.** Moooi's colour is "restrained—moments of full-bleed color blocking are used to indicate where a visitor is" (https://m3.material.io/blog/mda-2020-winners).
- **Tokens, never hard-coded values.** "All colors in your app should be referenced as theme attributes" (https://m3.material.io/blog/migrating-material-3, https://m3.material.io/blog/material-theme-builder).
- **Contrast themes.** Theme Builder 2.0 generates them "for even more accessible apps" (https://m3.material.io/blog/material-theme-builder-2-color-match).
- **Fixed accents** "remain consistent across light and dark themes" (https://m3.material.io/blog/whats-new-design-kit).
- **Culture.** Colours "convey a wide variety of symbolic meanings across cultures" (https://m3.material.io/blog/localization-principles-techniques).

### Type and variable fonts (with Chinese in mind)

- **Match weight across scripts.**
  - "CJK system fonts… typically use different font weights when compared to Latin characters… Avoid mixing font weights in the same sentence." Use Noto, where "Latin and Japanese text have the same weight" (https://m3.material.io/blog/localization-principles-techniques).
  - Readex harmonised its Latin weights to the Arabic because "Latin typefaces have a much thicker bold weight" (https://m3.material.io/blog/readex-pro-legibility-arabic-type-design).
  - Noto Sans CJK is "the world's first font that's variable in weight and covers all Unicode characters for Chinese, Japanese and Korean in the BMP" (https://m3.material.io/blog/noto-announcement).
- **CJK line breaks.** "Line breaks can appear incorrectly in languages that do not use spaces between words… Don't break words." Budou was Google's tool for this (https://m3.material.io/blog/localization-principles-techniques).
- **Text length.** Translated text can "expand by 30% or might even double", and "the localized text may be shorter but take up more vertical space" (same post). This applies to Chinese next to English.
- **State changes without reflow.**
  - "By using grade rather than weight, text strings don't become longer and remain the same width" (https://m3.material.io/blog/material-io-redesign).
  - Grade "maintains text width… minimizing… line reflows" (https://m3.material.io/blog/readability-research).
  - Unexpected layout shifts hurt the experience (https://m3.material.io/blog/reduce-reflow-with-web-fonts).
- **Optical size.**
  - Small sizes need "lower stroke contrast, more open spacing, taller x-heights" (https://m3.material.io/blog/roboto-serif).
  - With automatic optical size, "they can just leave the weight at 400 for all the styles" (https://m3.material.io/blog/roboto-flex).
- **Numerals.** Roboto Flex switched "the default numeral style from tabular lining to proportional" (https://m3.material.io/blog/roboto-flex). Counters and timers that change in place need tabular figures set explicitly.
- **Learner legibility.**
  - Andika for new readers: letterforms that are clearly distinct, and "ascenders allow enough room for diacritics" (https://m3.material.io/blog/sil-typefaces).
  - OpenType code moves a tone mark higher "to give adequate space between the strokes" (same post). Pinyin tone marks have the same problem.
  - A type designer learning Arabic found that "text I struggled to read in the narrower default setting was much easier… when I changed the setting to be wider" (https://m3.material.io/blog/readex-pro-legibility-arabic-type-design). The post's disclaimer says Google has not validated readability claims for Readex.
  - "If you have a really tiny, fancy font, I don't want to touch it" (https://m3.material.io/blog/shantell-martin-variable-font).
- **Let the reader choose.** The Readability Consortium's premise is that readers should "change fonts, size, spacing, and other settings to improve their reading experience" (https://m3.material.io/blog/readability-consortium).

### Motion

- **Container transform for item to detail.** It was preferred by "a clear majority" (study above). Use it when two views show the same thing (https://m3.material.io/blog/motion-research-container-transform).
- **Move whole screens together.** "Whole page transitions provide a sense of speed and cohesion by animating an entire page and its elements together, rather than having them load piece by piece." The direction follows the layout: vertical for the rail and drawer, lateral for tabs (https://m3.material.io/blog/material-io-redesign).
- **Timing and restraint.**
  - Epsy: "Most animations… use longer timing to impart a feeling of calmness and ease" (https://m3.material.io/blog/mda-2020-winners).
  - Post-it: "restraint is essential… motion as one modality to be combined with others. Sound and haptic feedback… complete the experience" (https://m3.material.io/blog/mda-2021-winners).
- **Motion that reveals.** "Tell a story that guides a user forward by revealing information at just the right moment" (https://m3.material.io/blog/material-design-awards-2021).
- **Preview before committing.** Predictive back shows "where their actions will take them ahead of time to reduce unexpected outcomes" (https://m3.material.io/blog/material-google-io23, https://m3.material.io/blog/material-3-compose-1-3).
- **Respect the platform.** "Android and iOS have distinct motion design, which should be respected for each platform" (https://m3.material.io/blog/ten-steps-ios-android-design). Ting targets iOS.
- **Feedback on touch.** The switch thumb "increases on user interaction, providing feedback" (https://m3.material.io/blog/material-3-compose-stable). Icons "increas[e] in weight while hovering and decreas[e] in weight upon press" (https://m3.material.io/blog/material-io-redesign).
- **Springs:** not covered in this half.

### Shape

- **Default corner scale:** extra small 4, small 8, medium 12, large 16, extra large 28 dp (https://m3.material.io/blog/material-3-compose-stable).
- **M3 component changes:** filled and outlined buttons became fully rounded, chips have 8 dp corners, and the FAB became a rounded rectangle (https://m3.material.io/blog/migrating-material-3).
- **Shape for expression.** The site uses the "cookie" shapes as randomly rotated bullets, described as "pushing visual expression for the sake of expression, rather than strict utility" (https://m3.material.io/blog/material-io-redesign).
- **Carousel shapes.** Items use "adaptive shape morphing" with parallax. Cropped small items "still highlight the most salient part" (https://m3.material.io/blog/material-3-carousel-research-design).
- **Shape as a family signal.** A consistent treatment of the navigation pieces "establishes a functional gestalt through shape and color" (https://m3.material.io/blog/material-io-redesign).

### Icons

- **Filled vs outlined.** "Inactive destinations are indicated by an outlined version of the icon… Active destinations are indicated by a filled icon enclosed in a pill shaped container." If no filled icon exists, show "destination labels only on active destinations" (https://m3.material.io/blog/migrating-material-3).
- **How the icon designer works.** Image-search the term "so that I can have a universal perspective", then "subtract the unnecessary details… Squinting my eyes definitely helps" (https://m3.material.io/blog/material-icons-sehee-lee-interview).
- **Icons across cultures.** Icons can carry the wrong meaning in another culture (the 4k glyph read in Cyrillic). The flame icon means "trending" in the US but not in Poland, so pair it with the word (https://m3.material.io/blog/material-icons-sehee-lee-interview, https://m3.material.io/blog/localization-principles-techniques).

### Case studies of apps that applied Material well

- **Lyft:** the extended FAB holds a text label so "the primary action of the app – booking a ride – is visible and easy to find", and the label survives translation (https://m3.material.io/blog/material-partner-studies).
- **NPR:** cards plus "touches of blue" only on key actions and the mini player (same post).
- **Pocket Casts:** "as the player opens, other parts of the app — including the bottom navigation bar — cleanly transition out of sight". Colour is kept for interactive parts and progress (same post).
- **Zappos:** search and filter live in an always-available back layer, and the front layer keeps the focus on results (same post).
- **KAYAK:** dark theme with a sparing accent and elevation shown by tone (https://m3.material.io/blog/mda-2020-winners).
- **Epsy:** calm, longer motion timing for an epilepsy app (same post).
- **Moooi:** restrained colour used only for wayfinding, plus multimodal accessibility (same post).
- **Post-it:** motion plus sound plus haptics, and real-world gestures such as crumpling a note (https://m3.material.io/blog/mda-2021-winners).
- **Meetly:** dark-first design with desaturated illustrations (same post).
- **Todoist:** "real-world testing" of large-screen search layouts (same post).

### Accessibility lessons

- **Touch targets.** "No matter the density, all touch targets should be at least 48px" (https://m3.material.io/blog/material-density-web). The M3 switch adds "accessibility-compliant minimum touch target size" (https://m3.material.io/blog/material-3-compose-stable).
- **Density.** Dense layouts "may be less useful in layouts that involve focused tasks or small user inputs… High density spacing can also make alerts and messages difficult to notice and read" (https://m3.material.io/blog/material-density-web).
- **Every gesture needs a button.** The pull-to-refresh sample adds a refresh button with the comment "Provide an accessible alternative to trigger refresh" (https://m3.material.io/blog/material-3-compose-1-3).
- **Status needs more than colour.** Use 3 signals, and never red vs green alone (https://m3.material.io/blog/material-io-redesign).
- **Contrast by default.** Material You "generates color schemes with the necessary contrast ratios–by default" (https://m3.material.io/blog/m3-a11y).
- **Labels for icon-only controls.** "Plain tooltips are great for labeling UI elements with no text, like icon-only" controls (https://m3.material.io/blog/material-3-compose-1-1).
- **Accessibility and expression.** "Accessible design allows us to be more expressive and more opinionated" (https://m3.material.io/blog/material-google-io23).
- **Scale of need.** 2.2 billion people have a vision impairment. Dyslexia "may impact 20% of the global population" (https://m3.material.io/blog/readex-pro-legibility-arabic-type-design).

---

## c. Rules for Ting

Every rule can be checked on a screenshot or in code. Each one names the post it comes from. "pt" means iOS points.

### Whole app

1. **Black and white base.** The page background is exactly `#000000`. Primary text is `#FFFFFF`. Check: sample the background pixels on every screen. (The owner's decision. KAYAK's blue-grey is a known alternative and is listed under Tensions.)
2. **Tone floor for text.** Any text or icon under 40 pt must be at least tone 50 against black (`#777777`, 4.69:1). Larger elements must be at least tone 40 (`#5E5E5E`). Check: compute L* of every text colour token. Source: https://m3.material.io/blog/science-of-color-design. My recommendation: keep content text that is read live (the translation line) at tone 70 (`#ABABAB`) or brighter.
3. **Elevation by tone, never shadow.** A raised surface (a sheet, a menu) is one lighter neutral tone above black. No drop shadows anywhere. Check: grep the style code for shadow properties and expect zero. Source: https://m3.material.io/blog/mda-2020-winners, https://m3.material.io/blog/migrating-material-3.
4. **No glare in the dark.** No element is brighter or more saturated than the primary text, except the single accent. Run Meetly's test: on a black screenshot, nothing looks "too eye-catching". Source: https://m3.material.io/blog/mda-2021-winners.
5. **One accent at most, used sparingly.** If an accent exists, it appears only on the primary action and on progress (the Pocket Casts and NPR pattern). Check: list every non-neutral colour on each screen and expect at most one hue. Source: https://m3.material.io/blog/material-partner-studies.
6. **Colour tokens only.** All colours come from named tokens, with no hex values in components. Check: grep component files for hex literals and expect zero outside the token file. Source: https://m3.material.io/blog/migrating-material-3.
7. **State is never colour alone.** Word state, selection and correct/wrong each use at least two of: underline style, weight, fill, icon, text. Never red vs green as the only difference. Check: view a screenshot in greyscale and confirm every state is still distinguishable. Source: https://m3.material.io/blog/material-io-redesign.
8. **State changes do not reflow text.** Highlighting, selecting or changing a word's state must not change line breaks. Use underline, fill or colour on the same glyph widths, never a weight change that widens text. Check: record a frame before and after a state change and compare line-break positions. Source: https://m3.material.io/blog/material-io-redesign, https://m3.material.io/blog/readability-research.
9. **Matched CJK and Latin weight.** Chinese and English on the same line use fonts with matching visual weight (PingFang SC or Noto Sans CJK with SF/Roboto at matching weights). Never a thin Latin next to a bold Han. Check: a screenshot of mixed text at each type style. Source: https://m3.material.io/blog/localization-principles-techniques.
10. **No word split across lines.** Chinese lines break only between words, using the same segmentation as the CC-CEDICT word splitter. Check: a test string whose natural break would land inside a two-character word. Source: https://m3.material.io/blog/localization-principles-techniques.
11. **Room for pinyin tone marks.** Pinyin line height leaves space above the x-height for tone marks (ǎ, ǘ). Nothing is clipped, and nothing collides with the line above. Check: render "lǚ nǚ" at every pinyin size. Source: https://m3.material.io/blog/sil-typefaces.
12. **Tabular numerals wherever numbers change in place** (timers, counts, latency readouts). Check: the font feature is set on those styles. Source: https://m3.material.io/blog/roboto-flex.
13. **Touch target at least 44 pt** (Material's figure is 48 dp) for every control, even when the visible shape is smaller. Check: an accessibility inspector frame dump. Source: https://m3.material.io/blog/material-density-web.
14. **Every gesture has a visible alternative.** Long-press to mark a word known, and swipe to dismiss, each also have a tappable control one step away. Check: complete each task with taps only. Source: https://m3.material.io/blog/material-3-compose-1-3.
15. **Filled means active.** In any navigation or toggle icon, filled = on or selected and outlined = off. Check: a screenshot of both states. Source: https://m3.material.io/blog/migrating-material-3.
16. **An icon that could be misread gets one word.** Check: name each icon without context, and any icon two reviewers name differently gets a label. Source: https://m3.material.io/blog/localization-principles-techniques.
17. **Motion follows the platform and stays calm.** iOS back is an edge swipe. Whole screens move as one unit, and nothing assembles piece by piece. No decorative looping animation. Check: screen-record each navigation. Source: https://m3.material.io/blog/ten-steps-ios-android-design, https://m3.material.io/blog/material-io-redesign.
18. **A haptic tick on commits.** Saving a phrase, marking a word known and a correct review answer each give one light haptic. Check: a code path per action. Source: https://m3.material.io/blog/mda-2021-winners.
19. **Text size is the owner's to set.** Transcript and card text follow Dynamic Type, plus an in-app size setting. Check: the largest accessibility size still renders without clipping. Source: https://m3.material.io/blog/readability-consortium.

### Live transcript

20. **Chinese is the largest thing on screen.** The translation sits directly under each Chinese line, at a smaller size and a lower tone (rule 2 floor). Check: the squint test, where the eye lands on the Chinese first. Source: https://m3.material.io/blog/testing-material-3 (hierarchy drives attention).
21. **Read text never moves.** New words append, and lines already on screen never reflow or shift while the speaker continues. Auto-scroll pauses the moment the owner scrolls up, and a single control returns to live. Check: a screen recording during a long utterance, with no jump in earlier lines. Source: https://m3.material.io/blog/reduce-reflow-with-web-fonts, https://m3.material.io/blog/material-io-redesign.
22. **Speaker is shown by name and placement first.** "Speaker 1" or the renamed name sits small at the start of each turn. Per-speaker colour, if any, is only a second signal. Check: the greyscale test still tells speakers apart. Source: https://m3.material.io/blog/testing-material-3 ("who it's with").
23. **Word marks use underline style, not boxes.** New, Heard, Practising and Known each differ by underline (for example dotted, solid or none) and ink. Known words carry no mark. Check: a greyscale screenshot shows all four states. Source: https://m3.material.io/blog/material-io-redesign (3 signals). The mapping itself is a proposal.
24. **Tapping a word opens its sheet with a container transform from that word.** Check: a screen recording. Source: https://m3.material.io/blog/motion-research-container-transform.

### Word detail sheet

25. **A modal bottom sheet, one raised tone, no shadow.** The transcript stays visible but dimmed behind it. Check: a screenshot. Source: https://m3.material.io/blog/material-3-compose-1-1 (modal = "clear separation… focus").
26. **Order inside:** hanzi (largest), pinyin, meaning, then the line where it was heard. One primary action (save or practise). Dismiss by swipe or a close icon. Check: element order in a screenshot, and exactly one high-contrast control. Source: https://m3.material.io/blog/testing-material-3.
27. **The dismiss gesture previews where it goes** (the transcript shows through as the sheet is dragged). Check: a drag recording. Source: https://m3.material.io/blog/material-google-io23.

### Review cards

28. **One card at a time, advanced one at a time.** Never a multi-card browse for review: a recall is a heavy decision and should not be rushed. Check: no carousel peek of the next card. Source: https://m3.material.io/blog/material-3-carousel-research-design.
29. **Show how many cards are left.** The hero variant made people unsure of the count, so show progress as a thin bar with rounded ends or a small "3/12". Check: a screenshot. Source: https://m3.material.io/blog/material-3-carousel-research-design, https://m3.material.io/blog/material-3-compose-1-3.
30. **Card text is learner-legible.** Hanzi for review is set no smaller than the transcript Chinese, with open spacing. Check: compare sizes. Source: https://m3.material.io/blog/readex-pro-legibility-arabic-type-design, https://m3.material.io/blog/shantell-martin-variable-font.
31. **Grading feedback is never red vs green alone.** Pair it with an icon (check or retry) and a word. Check: the greyscale test. Source: https://m3.material.io/blog/material-io-redesign.

### Speaking practice

32. **The record control is the largest and highest-contrast control on screen,** with a short label while idle (the "bigger, labelled" pattern). Check: the squint test. Source: https://m3.material.io/blog/testing-material-3 (77% "obvious to use"), https://m3.material.io/blog/material-partner-studies (Lyft).
33. **Tone feedback uses shape plus text.** Show the tone contour as a line, plus the tone number or mark, never colour only. Check: the greyscale test. Source: https://m3.material.io/blog/material-io-redesign.
34. **The suggested reply ("what you can say") is quieter than the prompt.** It is smaller and lower in tone, and it is content, not instructions. Check: compare sizes and tones. Source: https://m3.material.io/blog/testing-material-3 (hierarchy).

### Conversation history

35. **A plain list:** no dividers or chevrons on rows, and no card per row. Check: count the borders, which should be 0 inside the list. Source: https://m3.material.io/blog/ten-steps-ios-android-design ("Divider lines are used sparingly… Indicators are not used on lists").
36. **Who and when lead each row.** The speaker names are the most prominent text, then time, then a one-line preview. Check: a screenshot. Source: https://m3.material.io/blog/testing-material-3.
37. **Row to conversation uses a container transform.** Check: a screen recording. Source: https://m3.material.io/blog/motion-research-container-transform.

### Settings

38. **Each control shows its current value** (owner ear: Left, API key: set or not set). Switches show a check on the thumb when on, and the thumb grows when pressed. Check: a screenshot of both states. Source: https://m3.material.io/blog/material-3-compose-stable.
39. **Errors win.** A missing or invalid API key shows as an error with how to fix it, and it is visible from the transcript screen until fixed. Check: run with no key set. (The owner's minimal-ui rule. The posts' 3-signal lesson applies: text + icon + colour.)
40. **Settings stay compact, the focused screens do not.** Settings may be denser than the other screens, but every row keeps a 44 pt target. Check: the frame dump. Source: https://m3.material.io/blog/material-density-web.

---

## d. Tensions with the owner's minimal-ui rules (noted, not resolved)

1. **Pure black vs elevation.** KAYAK chose blue-grey "rather than pure black" to keep an elevation model, and M3 shows elevation with lighter surface tones (https://m3.material.io/blog/mda-2020-winners, https://m3.material.io/blog/tone-based-surface-color-m3). The owner wants true black and "few surfaces". Sheets still need some raised tone to read as separate.
2. **Three signals vs "remove duplicates".** Material's Do/Don't fix uses text + icon + colour for the same status (https://m3.material.io/blog/material-io-redesign). Minimal-ui rule 3 says to remove anything whose loss still leaves the screen usable. Minimal-ui does accept a text equivalent for screen readers. The open question is whether a visible duplicate signal also passes.
3. **Labels vs icons.** The M3 email-app win credits a larger compose button "with a text label" and a large search bar over an icon (https://m3.material.io/blog/testing-material-3). Lyft's labelled FAB is another example. Minimal-ui says "a familiar icon beats a word" and that rarely used things go one step away. A persistent large search bar in history may count as "always on screen but rarely used".
4. **Expression for its own sake.** Material.io uses cookie-shape bullets "for the sake of expression, rather than strict utility", and M3 sells itself as "expressive" (https://m3.material.io/blog/material-io-redesign). Minimal-ui rules 3 and 5 forbid decoration that does no job.
5. **Colour as personality.** 65% found the colourful M2 design "more playful", and the authors suggest "big splashes of color" for playfulness (https://m3.material.io/blog/testing-material-3). Dynamic colour is pitched as making apps "personal". Minimal-ui says colour exists only to help find things.
6. **Active navigation in a filled pill.** M3 marks the active destination with "a filled icon enclosed in a pill shaped container" (https://m3.material.io/blog/migrating-material-3). Minimal-ui says to mark the active item "with ink, weight or a check mark, not a filled box".
7. **Gradients.** Pocket Casts used "subtle gradients" on surfaces, Lyft a "striking gradient" FAB, and HCT promotes better gradients (https://m3.material.io/blog/material-partner-studies, https://m3.material.io/blog/science-of-color-design). The brief and minimal-ui ban gradients outright.
8. **Carousel peek vs one thing at a time.** M3's carousel deliberately shows a partial next item to say "There's more content here!" (https://m3.material.io/blog/material-3-carousel-research-design). That puts a second item in view, which conflicts with minimal-ui rule 1 on review screens.
9. **Pair icons with words for cross-cultural clarity** (https://m3.material.io/blog/localization-principles-techniques) vs "icons… speak; text does not explain". The owner is the only reader of the UI, which may reduce this tension.
10. **Tooltips and rich tooltips** for "definitions or explanations" (https://m3.material.io/blog/material-3-compose-1-1) vs "no text that explains how the UI works". Word meanings count as content, so the word sheet is fine. Explanatory tooltips on controls are not.
11. **Extra controls for accessibility.** A visible refresh button beside pull-to-refresh (https://m3.material.io/blog/material-3-compose-1-3), and rule 14 above (a tappable twin for every gesture), add on-screen controls. Minimal-ui wants the least showing, but also requires every capability to be reachable by touch.
12. **Motion with feeling.** The container transform is preferred partly because it felt "warm", "cozy" and "high end" (https://m3.material.io/blog/motion-research-container-transform). That is an emotional benefit, not a findability one, and minimal-ui does not speak to motion directly.
