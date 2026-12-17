// Ting design tokens. The single source for every colour, size, radius, motion and icon in the app.
// docs/DESIGN-SYSTEM.md explains each value; docs/design/mockups/build.mjs renders the mockups from this file.
// Colours are NitroUI packed numbers in 0xRRGGBBAA order. Sizes are iOS points.
// Contrast ratios in comments are WCAG 2 ratios against #000000 unless stated.

/** The two appearances. Ting follows the phone's (docs/design/light-appearance.md); it never forces one. */
export type Scheme = 'dark' | 'light'

/**
 * Reference palettes: raw values per appearance. Nothing outside src/theme may hold a literal colour, and nothing
 * outside it may read `ref` (a test in src/theme/__tests__ enforces both).
 */
export const ref = {
  /** Contrast ratios against #000000. */
  dark: {
    black: 0x000000ff,
    white: 0xffffffff,
    // Neutral greys at M3 tones, chroma 0 (M3's own neutrals are faintly tinted).
    grey10: 0x1b1b1bff, // T10, M3 dark surface-container-low
    grey17: 0x2a2a2aff, // T17, M3 dark surface-container-high
    grey22: 0x353535ff, // T22, M3 dark surface-container-highest
    grey38: 0x616161ff, // white at 38%, M3 disabled content. 3.39:1
    grey50: 0x777777ff, // T50. 4.69:1
    grey60: 0x919191ff, // T60, M3 dark outline. 6.66:1
    grey70: 0xabababff, // T70. 9.14:1
    grey80: 0xc6c6c6ff, // T80, M3 dark on-surface-variant. 12.29:1
    marigold: 0xe9a23bff, // the one accent. 9.70:1, greyscale #B0B0B0
    coral: 0xff6b5eff, // error only. 7.52:1
  },
  /** Contrast ratios against #FFFFFF. Re-derived for a white page, not inverted (light-appearance.md section 2). */
  light: {
    white: 0xffffffff,
    black: 0x000000ff,
    grey94: 0xefefefff, // raised: 1.15:1
    grey92: 0xe9e9e9ff, // raisedHigh
    grey84: 0xd6d6d6ff, // track: 1.45:1, decorative
    grey28: 0x474747ff, // 9.29:1. The first step is wider than dark's (2.1: no halation to lose on white)
    grey36: 0x5a5a5aff, // 6.90:1
    grey42: 0x666666ff, // 5.74:1
    grey48: 0x737373ff, // 4.74:1. The floor: the lightest grey that keeps 4.5:1 on white with margin
    grey58: 0x8b8b8bff, // 3.41:1. Disabled (exempt)
    amber: 0x9d5d03ff, // marigold leaned 7° toward orange, darkened to text contrast. 5.25:1
    red: 0xc5372fff, // the same coral, darkened at constant hue. 5.30:1
  },
} as const

/**
 * System roles, one value per appearance (light-appearance.md section 1). Components read the active scheme's
 * roles through `useColors()` (src/theme/scheme.ts), never `ref` and never a literal.
 */
export const colors = {
  dark: {
    page: ref.dark.black,
    /** The tone a surface takes off the page (here lighter), and the material's solid fallback. Never a shadow. */
    raised: ref.dark.grey10,
    /** A menu or field that sits on a sheet; the control material's tint. */
    raisedHigh: ref.dark.grey17,
    /** The page colour at 60% over content behind a sheet: white text under it becomes #666666. */
    scrim: 0x00000099,

    ink: ref.dark.white, // 21:1. Chinese, titles, primary labels
    inkSecondary: ref.dark.grey80, // 12.29:1. Meanings, values
    inkTranslation: ref.dark.grey70, // 9.14:1. English under the Chinese line
    inkTertiary: ref.dark.grey60, // 6.66:1. Speaker names, times, quiet pinyin, partial text
    inkQuiet: ref.dark.grey50, // 4.69:1. Unselected options, silent ear, placeholders. Lowest text tone
    inkDisabled: ref.dark.grey38, // 3.39:1. Exempt from contrast

    /** Strokes that mark a control's edge (outlined button, switch off, field hairline). 3:1 or more. */
    outline: ref.dark.grey50,
    /** Decorative only, never a control's edge. */
    track: ref.dark.grey22,

    /** The one filled control on a screen (the strongest contrast on the page), and its content. */
    primary: ref.dark.white,
    onPrimary: ref.dark.black,

    accent: ref.dark.marigold, // the turn's spotlight word, and the respelling in a held New or Heard word's peek
    error: ref.dark.coral, // blocked states and errors, always with an icon and text

    /** Pressed state layer: `ink` at M3's 10% on the page, `onPrimary` at 10% on the primary. Never the only cue. */
    pressedOnPage: 0xffffff1a,
    pressedOnPrimary: 0x0000001a,
  },
  light: {
    page: ref.light.white,
    /** Here a tone darker than the page: "raised" means a tone step from the page. */
    raised: ref.light.grey94,
    raisedHigh: ref.light.grey92,
    /** The page colour at 60%: content behind a sheet fades toward white (#999999), never a grey fog. */
    scrim: 0xffffff99,

    ink: ref.light.black, // 21:1
    inkSecondary: ref.light.grey28, // 9.29:1
    inkTranslation: ref.light.grey36, // 6.90:1
    inkTertiary: ref.light.grey42, // 5.74:1
    inkQuiet: ref.light.grey48, // 4.74:1
    inkDisabled: ref.light.grey58, // 3.41:1

    outline: ref.light.grey48, // 4.74:1 on the page, 4.12:1 on a solid sheet
    track: ref.light.grey84,

    /** On white the primary is the black fill. */
    primary: ref.light.black,
    onPrimary: ref.light.white,

    accent: ref.light.amber,
    error: ref.light.red, // white on it is 5.30:1 (the Delete pill)

    pressedOnPage: 0x0000001a,
    pressedOnPrimary: 0xffffff1a,
  },
} as const satisfies Record<Scheme, Record<string, number>>

export type ColorRole = keyof (typeof colors)['dark']
/** One appearance's roles. */
export type Colors = Readonly<Record<ColorRole, number>>
// Both appearances carry exactly the same roles.
const _sameRoles: Record<keyof (typeof colors)['light'], number> = colors.dark
void _sameRoles

/**
 * Word marks in the Chinese transcript (DESIGN-SYSTEM section 5, calm transcript), by role. A beginner's transcript
 * is plain `ink`: only the turn's spotlight word is coloured, and a practising word is dotted on its first
 * appearance in a conversation. The running text carries no reading aid.
 */
export const wordMark = {
  new: { ink: 'ink', readingAid: false, underline: 'none' },
  heard: { ink: 'ink', readingAid: false, underline: 'none' },
  practising: { ink: 'ink', readingAid: false, underline: 'dotted' },
  known: { ink: 'ink', readingAid: false, underline: 'none' },
  /** At most one word per roommate turn: the word most worth learning now. */
  spotlight: { ink: 'accent', readingAid: false, underline: 'none' },
  /** Text still being revised by the recogniser. Marks arrive when it is final. */
  partial: { ink: 'inkTertiary', readingAid: false, underline: 'none' },
} as const satisfies Record<string, { ink: ColorRole; readingAid: boolean; underline: string }>

export const dottedUnderline = {
  color: 'ink' as ColorRole,
  dot: 2, // diameter
  pitch: 5, // centre to centre
  offset: 4, // gap between glyph box bottom and dot top
} as const

export type FontWeight = 'regular' | 'medium' | 'semibold' | 'bold'
export interface TypeStyle {
  readonly size: number
  readonly lineHeight: number
  readonly weight: FontWeight
  readonly tracking: number
}
const t = (size: number, lineHeight: number, weight: FontWeight = 'regular', tracking = 0): TypeStyle => ({
  size,
  lineHeight,
  weight,
  tracking,
})

/** Han text: system font, which renders PingFang SC on iOS. */
export const zh = {
  /**
   * The live and History transcript (calm transcript section 10; owner, 2026-12-07, on the large mockup: "this
   * larger version looked nicer than the smaller ones, cause now there less things on the screen"). One size, in
   * the hand and on the table; the system Text Size setting scales it.
   */
  transcript: t(34, 46, 'semibold'),
  live: t(24, 34), // a sentence on a review card, a phrase in the word sheet
  word: t(48, 56), // the word in the word sheet
  card: t(56, 64), // a single word on a review card
  suggestion: t(20, 28), // reply suggestion, quieter than the transcript
  row: t(22, 30), // first line of a phrase or conversation row
  wall: t(40, 52), // today's queue on Learn
} as const

/**
 * Reading aid: the small text that says how a Chinese word sounds.
 * Default is a phrasebook respelling in plain letters the owner can sound out (谢谢 → "sheeyeh-sheeyeh"), from the
 * learning core. It carries no accent marks: each syllable's tone is a small pitch line drawn above it (13.22).
 * Never below 13 pt, so the letters stay clear under their pitch lines.
 */
export type ReadingAid = 'soundItOut' | 'pinyin' | 'both' | 'none' // 'none' is retired: read it as 'soundItOut'
export const defaultReadingAid: ReadingAid = 'soundItOut'
export const readingAid = {
  ruby: t(14, 18), // the held word's peek above its line; the session end
  rubySecond: t(13, 16), // pinyin beside the respelling in the peek (Both mode)
  inline: t(22, 28), // the respelling under the word in the word sheet
  inlineSecond: t(15, 20), // quiet pinyin beside it in the word sheet
  syllable: t(17, 22), // over each syllable on a speaking card
  row: t(15, 20), // beside the Chinese in a phrase row
  /**
   * The band a held word's line opens above itself for the peek: the 18 pt aid line, its 5 pt pitch line and
   * 2 + 2 pt around it. No band is reserved over transcript lines otherwise.
   */
  peekBand: 64,
  /** Syllables inside one word are joined with this. */
  joiner: '-',
} as const

/** Latin text: system face (SF Pro on iOS). */
export const en = {
  display: t(57, 64), // one number that is the screen's major thing (latency)
  title: t(28, 34, 'medium'), // screen titles, beside the back button
  /** The English of the transcript before the role-based chunk (`chunkLine`); History and the Gallery still use it. */
  transcript: t(24, 31),
  translation: t(19, 26), // English under a sentence on cards and in statements
  meaning: t(22, 28), // meaning in the word sheet
  body: t(17, 24), // list labels, values
  button: t(16, 24, 'medium'), // labels on pills and text buttons (M3 Title medium)
  secondary: t(15, 20), // literal meaning, boundary lines, list second lines
  meta: t(13, 18, 'semibold'), // speaker names, day headers, counts
  badge: t(12, 16, 'semibold'),
} as const

/**
 * A chunk's two lines (calm transcript 10.17; owner, 2026-12-07: "their phrases should turn out english for me and
 * then chinese as secondary, my phrases should turn out chinese for them and english as secondary"). The side
 * decides: a roommate's chunk leads with English over the Chinese they said; the owner's leads with Chinese over the
 * English they said. The word behaviour (spotlight, dots, hold, tap) goes with the Chinese line at its size.
 * Inks are the focus ladder: being said, lead `ink` and secondary `inkSecondary`; said, one step down each.
 */
export const chunkLine = {
  lead: { zh: t(34, 46, 'semibold'), en: t(28, 35, 'semibold'), ink: 'ink' },
  secondary: { zh: t(24, 34), en: t(20, 26), ink: 'inkSecondary' },
} as const satisfies Record<'lead' | 'secondary', { zh: TypeStyle; en: TypeStyle; ink: ColorRole }>
export type ChunkRole = keyof typeof chunkLine

/**
 * The app's material (owner, 2026-12-07: "give buttons and menus like a transparent + blur effect but not too strong,
 * very subtle"): a low-opacity tint of the surface colour over a light blur of what is behind. What is behind is
 * softened, not smeared. No shine, no gradient, no refraction, no saturation boost. In each appearance the tint is
 * that scheme's `raised` or `raisedHigh`, so over a blank page the material looks like the flat surface it replaces
 * and the solid fallback (alpha 1, no blur: Android before 12, iOS Reduce Transparency) is the same colour.
 * Text on it, worst case with full-ink content behind and no credit for the blur (light-appearance.md section 6):
 * menu rows `ink`, quieter glyphs `inkTertiary` (never `inkQuiet`); sheets down to `inkTertiary`; controls `ink`
 * only; error text never on the material.
 * `edge`: a 0.5 pt hairline. Dark draws it on controls only (a white line around a dark panel would glow; the tone
 * step is a surface's edge). Light draws it on every material shape (a pale panel over white has no edge where
 * nothing is behind it); the sheet takes it on its top edge only.
 */
export const material = {
  dark: {
    surface: { tint: ref.dark.grey10, alpha: 0.86, blur: 6 }, // the ⋯ menu, the snackbar
    sheet: { tint: ref.dark.grey10, alpha: 0.93, blur: 6 }, // word, sentence and confirm sheets
    control: { tint: ref.dark.grey17, alpha: 0.78, blur: 6 }, // "Latest", Learn, ⋯, icon buttons over content
    primary: { tint: ref.dark.white, alpha: 1, blur: 0 }, // the listen control and pills: solid (see glass/README)
    edge: { color: 0xffffff14, width: 0.5, on: 'controls' },
  },
  light: {
    surface: { tint: ref.light.grey94, alpha: 0.86, blur: 6 },
    sheet: { tint: ref.light.grey94, alpha: 0.9, blur: 6 },
    control: { tint: ref.light.grey92, alpha: 0.78, blur: 6 },
    primary: { tint: ref.light.black, alpha: 1, blur: 0 },
    edge: { color: 0x00000014, width: 0.5, on: 'all' },
  },
} as const satisfies Record<Scheme, Record<string, unknown>>
export type MaterialTokens = (typeof material)[Scheme]
export type MaterialKind = Exclude<keyof (typeof material)['dark'], 'edge'>

/** The held word's peek (calm transcript 13.1): a 64 band above the held line, 8 + the row 32 + 24 over the line. */
export const peek = { above: 8, row: 32, below: 24, text: t(20, 25), pinyin: t(17, 25), gap: 12, twoRow: 89 } as const

/** "How it sounds" (quick view, 14.2): one respelled line under each Chinese line. */
export const soundLine = { type: t(17, 22), gap: 2 } as const

/** The speaker line (10.17): 15/20 semibold, `inkTertiary`, 6 above its chunk. */
export const speakerLine = { type: t(15, 20, 'semibold'), gap: 6 } as const

/**
 * An acknowledgement (11.11): one quiet line between the speaker's chunks, never a new turn. Signals for the core
 * (S2–S4) live here too so they are tuned in one place.
 */
export const ack = {
  en: t(20, 25),
  zh: t(24, 32),
  above: 12,
  below: 16,
  maxSpeechMs: 1200,
  maxZh: 4,
  maxEn: 4,
  gapMs: 700,
  resumeMs: 1000,
  habitAfter: 3,
  habitStretch: 1.5,
} as const

/**
 * The Audio sheet and Settings › Audio (design B, docs/design/mockups/output-visual/b-language-rows): one row per
 * language, its name (`chunkLine.lead.en`) and a still level mark at the start, its places at the end. A place is a glyph
 * with a 16 × 2 bar under it when chosen: `ink` chosen, `inkQuiet` not (two cues, readable in greyscale), the 44
 * pressed circle on the glyph. Under the rows, the one microphone row.
 */
export const audioSheet = {
  /** The sheet's title row: "Audio" and Automatic. */
  titleRow: 48,
  row: 76,
  /** Between a language's name and its level mark. */
  nameGap: 10,
  place: { width: 56, height: 64, glyphBox: 34, glyph: 32, budsGlyph: 30, noneGlyph: 26, barGap: 7 },
  /** The places sit 6 past the content edge so the last glyph's ink lines up with it. */
  placesOverhang: 6,
  level: { bar: 2.5, gap: 2, playing: [5, 10, 13, 8, 4], still: 2, height: 14 },
  input: { row: 48, top: 20, gap: 20, glyph: 18, mic: 20, labelGap: 7, check: 14 },
} as const

/**
 * Quick view (14.3): three icon toggles at the top of the ⋯ menu, each with one word under its glyph (round 1 review:
 * ABC, pencil and speech bubble are not familiar symbols for "how it sounds", "word marks" and "what was said", and
 * minimal-ui gives an icon that could be misread one word). On: `ink` glyph and word with a 16 × 2 bar 5 under the
 * word. Off: both in `inkQuiet`, no bar. The 44 pressed circle stays on the glyph.
 */
export const quickView = {
  row: 76,
  pitch: 72,
  glyph: 22,
  /** The glyph's centre from the row's top. */
  glyphCenter: 26,
  word: t(12, 14),
  /** From the glyph's bottom edge to the word's top. */
  wordGap: 4,
  bar: { width: 16, height: 2, gap: 5 },
} as const

/**
 * The gloss line under a roommate turn's English at the first pause: the spotlight word, how it sounds (with
 * pitch lines) and what it means in this sentence. Table size in `table`.
 */
export const gloss = {
  zh: t(20, 25),
  aid: t(20, 25),
  meaning: t(20, 25),
  /** Under its chunk's Chinese. */
  gap: 4,
  /** Between the word, its sound and its meaning. */
  partGap: 10,
} as const

/**
 * Soft scroll edges (calm transcript 10.9): where a scrolling area has content beyond an edge, that content goes out
 * of focus and into the page colour over a band. Opacity follows smoothstep (3t² − 2t³, t = 0 at the edge); the blur is
 * 8·(1−t)² pt, drawn as four strips (8, 4.5, 2, 0.5 from the edge in). An edge's strength is min(1, overflow / band).
 */
export const softEdge = {
  top: 72,
  bottom: 48,
  /** Blur radius at the edge itself (points); it falls as (1 − t)² to none at the band's inner end, continuously. */
  blur: 8,
  opacity: 'smoothstep',
  /** A strength change when content appears or goes at once. */
  fade: 0.2,
} as const

/** The transcript's behaviour (calm transcript 10.3–10.8). */
export const transcript = {
  /**
   * Placement at each chunk's opening (12.4): the new chunk's top on the rest line, 272 above the bottom of the area;
   * lower only to keep an earlier chunk's English clear while it is read; never lower than the floor (164 while
   * How it sounds is on, 14.5).
   */
  rest: { fromBottom: 272, floor: 116, floorWithSound: 164 },
  /** Reading speed for the read-by guard (12.1, subtitle model). */
  read: { cps: 15, minS: 1.5, takeInS: 1.0 },
  /** The one calm step per new chunk (12.5): a scroll of the transcript, never mid-growth, never down. */
  advance: { durationMs: 280 },
  /**
   * How text arrives (docs/MOTION.md; owner, 2026-12-07: "just the words fade/blur in one by one … it doesnt look like
   * lag but its intentional"). Whole words go through a short queue and resolve in place at an even cadence.
   * `intervalMs`: the gap between word starts when the queue is steady, eased toward the stream's own word rate within
   * `minIntervalMs`–`maxIntervalMs`; past `backlog` queued words each further word shortens it by `speedUp`.
   * `wordMs`: one word's resolve (blur 5 → 0 and opacity, `resolve` curve), so consecutive words overlap slightly.
   * `queueMs`: the least a word waits after it is known (the translated voice runs about this far behind its text).
   * `saidBeatMs`: after the lead line's last word, before the said line resolves (`saidMs`, as one piece).
   * `speakerBeatMs`: a new turn's speaker name resolves this long before its first word (one thing at a time).
   * `lagCeilingMs` / `catchUpMs`: never a flush. When the queue is so far behind that a word would start more than
   * `lagCeilingMs` after it was known, the gap eases further down, to `catchUpMs` at the least: still single words at
   * an even, faster rhythm, never several at once (owner: "never a burst of five at once").
   * `voiceWaitMs`: with the engine's voice marks flowing, how long a final word may wait for its voice to be placed
   * before the cadence releases it anyway (a mark arrives about 220 ms after its text; p90 1.1 s).
   */
  cadence: { intervalMs: 330, minIntervalMs: 190, maxIntervalMs: 450, backlog: 3, speedUp: 0.15, wordMs: 320, queueMs: 200, saidBeatMs: 60, saidMs: 280, saidRunMs: 60, speakerBeatMs: 200, lagCeilingMs: 2500, catchUpMs: 120, voiceWaitMs: 900 },
  /** The between-chunk step: the column eases up (`chunkAdvance`, `glide`); nothing dims or softens with it. */
  step: { glideMs: 280 },
  /** Reserved lead line while the translation has not arrived (10.17). */
  reserve: { en: 35, zh: 46 },
  /** The ink ladder (`stepInk`). Live no longer steps a said chunk down it (docs/MOTION.md, "Nothing darkens"). */
  said: { ladder: ['ink', 'inkSecondary', 'inkTranslation', 'inkTertiary', 'inkQuiet'] as const },
  /** Seconds of quiet after which the speaker line carries the time again. */
  speakerTimeAfter: 300,
  /** Seconds without a touch (newest chunk on screen) before the view returns to live by itself. */
  returnAfter: 3,
  /** The chunk rule (10.3), at the one transcript size (CPL 10, so two lines are 20 characters). */
  chunk: { min: 4, clauseMin: 8, maxChars: 20, pauseMs: 450, particleGapMs: 250, finalAfterMs: 300 },
} as const

/** The smallest text anywhere is 13 pt (the badge digit, 12, is the one exception). */
export const minTextSize = 13

/** 4 pt grid. Margins are 20 on every screen. */
export const space = {
  s2: 2,
  s4: 4,
  s8: 8,
  s12: 12,
  s16: 16,
  s20: 20,
  s24: 24,
  s32: 32,
  s40: 40,
  s48: 48,
  s56: 56,
  s64: 64,
  margin: 20,
} as const

/** Corner radii (M3 scale, checked against androidx ShapeTokens). Nested radius = outer - inset. */
export const radius = {
  none: 0,
  small: 8,
  medium: 12,
  large: 16,
  largeIncreased: 20,
  extraLarge: 28,
  full: 999, // pass height / 2 to NitroUI
} as const

/** Component measurements. */
export const size = {
  minTarget: 48,
  icon: 24,
  iconSmall: 20,
  iconButton: 56, // M3 icon button M: 56 tall, 24 icon
  pill: 56, // M3 button M: 56 tall, 24 side padding, Title medium label
  pillPadding: 24,
  listenControl: 64, // the hero control on Live
  bottomBarHeight: 64,
  bottomBarGap: 8,
  bottomBarLift: 12, // above the bottom safe-area inset
  headerHeight: 56, // back button and title on one line
  earStatusHeight: 32,
  /**
   * The transcript's distances (calm transcript 10.2): inside a chunk (its two lines), the gloss under its English,
   * between chunks of one speaker, between speakers (`turnGap`); the owner's turns sit on an inset.
   */
  chunk: { inner: 4, gloss: 4, between: 28 },
  turnGap: 56, // between two turns
  rowOne: 56,
  rowTwo: 72,
  groupGap: 24,
  sheetHandle: { width: 32, height: 4, zone: 48 },
  sheetPadding: 24,
  sheetMaxHeightRatio: 0.9,
  menuWidth: 232,
  menuInset: 8,
  menuRow: 52,
  switchTrack: { width: 52, height: 32, outline: 2 },
  switchHandle: { off: 16, on: 24, pressed: 28 },
  field: { height: 56, hairline: 1, focusedHairline: 2 },
  snackbar: { minHeight: 48, twoLineHeight: 68, padding: 16 },
  progress: { thickness: 4, gap: 4, stop: 4 },
  meter: { bars: 5, width: 4, gap: 4, min: 4, max: 28 },
  badge: { height: 18, minWidth: 18 },
} as const

/**
 * Motion. docs/MOTION.md is the spec: principles, every choreography and its Reduce Motion form.
 *
 * Ting's motion is optical: content resolving out of the page (black in dark, white in light). Things arrive by coming into focus (blur and
 * opacity together), recede by defocusing, and change state by cross-fading in place. Nothing bounces,
 * overshoots, pops from nothing, slides in from the side or spins. Every curve below settles without
 * overshoot. Durations are seconds; blur radii and distances are points.
 */

/** Cubic Bézier curves [x1, y1, x2, y2]. None overshoots. */
export const ease = {
  /** Light resolving: about 70% of the change in the first fifth, then a long soft tail. Arrivals. */
  resolve: [0.16, 1, 0.3, 1],
  /** A surface gliding into place: sheets, cards, the menu. */
  glide: [0.32, 0.72, 0, 1],
  /** A change in place: ink, fill, shape, a press. */
  settle: [0.2, 0, 0, 1],
  /** Leaving: gathers speed and is gone. Exits only. */
  depart: [0.4, 0, 1, 1],
  /** Time itself: playback progress. */
  linear: [0, 0, 1, 1],
} as const
export type EaseName = keyof typeof ease

/** A look a motion view can start from or end at. Omitted fields are at rest. */
export interface LookToken {
  readonly opacity?: number
  readonly blur?: number
  readonly translateX?: number
  readonly translateY?: number
  readonly scale?: number
  /** 0–1 soft wipe left to right. */
  readonly reveal?: number
}

/** One choreographed step: where it starts (or ends), how long, which curve, and the gap between siblings. */
export interface StepToken {
  readonly look: LookToken
  readonly duration: number
  readonly ease: EaseName
  readonly delay?: number
  /** Added per item when several arrive together. */
  readonly stagger?: number
}

const step = (look: LookToken, duration: number, curve: EaseName, delay = 0, stagger = 0): StepToken => ({
  look,
  duration,
  ease: curve,
  delay,
  stagger,
})

/**
 * Choreography. `look` is the start for arrivals and the end for departures (`leave`, `recede`).
 * Caption text is legible by about 40 ms (blur under 1.5 and opacity over 0.75 on the `resolve` curve).
 */
export const choreo = {
  // Live transcript
  caption: step({ opacity: 0.2, blur: 4 }, 0.2, 'resolve'), // each Chinese word as it arrives
  translation: step({ opacity: 0.2, blur: 3 }, 0.2, 'resolve'), // each English word as it arrives
  revise: step({ blur: 2.5, opacity: 0.6 }, 0.16, 'resolve'), // a partial word the recogniser rewrote
  final: step({}, 0.2, 'settle'), // partial grey settling to its final ink (cross-fade)
  mark: step({}, 0.36, 'settle'), // a word's state changing: new, heard, practising, known (cross-fade)
  aid: step({ opacity: 0, blur: 3 }, 0.28, 'resolve', 0.06), // a held word's peek coming into focus in its band
  aidLeave: step({ opacity: 0, blur: 3 }, 0.3, 'settle'), // the peek defocusing before its band closes
  // Calm transcript (docs/design/calm-transcript.md section 8)
  gloss: step({ opacity: 0, blur: 6 }, 0.42, 'resolve'), // the spotlight's gloss line arriving at a pause
  peekOut: step({ opacity: 0, blur: 3 }, 0.14, 'depart'), // holding another word: the old peek goes out first…
  chunkAdvance: step({}, 0.28, 'glide'), // the one sanctioned programmatic scroll: a new chunk's step up (12.5)
  said: step({ opacity: 0, blur: 5 }, 0.28, 'resolve'), // a chunk's said line once it has closed, its acknowledgement, a new turn's speaker line: in place
  focusAll: step({}, 0.2, 'settle'), // scrolling starts: every chunk to full ink (a cross-fade of ink in place)
  // Out-then-in replacement (`Swap`): the old content is fully gone before the new begins to resolve
  swapOut: step({ opacity: 0, blur: 6 }, 0.16, 'depart'),
  swapIn: step({ opacity: 0, blur: 6 }, 0.28, 'resolve'),
  pitch: step({ reveal: 0 }, 0.3, 'settle', 0.1, 0.07), // each pitch line drawing in the direction of time
  suggestion: step({ opacity: 0, blur: 8 }, 0.6, 'resolve'), // the reply suggestion, arriving after silence
  underline: step({ reveal: 0 }, 0.42, 'settle'), // the practising dots drawing under the word
  // Surfaces
  sheet: step({ opacity: 0, blur: 10 }, 0.36, 'resolve'), // the sheet resolving in place (no slide)
  sheetLeave: step({ opacity: 0, blur: 10 }, 0.24, 'depart'), // the sheet going out of focus
  // What is behind a sheet: blur 5 and the page colour at 40%, in both appearances. Light was compared at 40% and 60% on
  // the simulator (docs/design/built/light/README.md): with the blur, 60% of white leaves the transcript at 1.56:1,
  // near gone; 40% leaves it at 2.01:1, closest to dark's 2.48:1.
  depth: step({ blur: 5, opacity: 0.4 }, 0.44, 'glide'),
  menuDepth: step({ blur: 0, opacity: 0 }, 0.3, 'glide'), // the menu has no scrim (13.9, live-11): the page stays sharp
  sheetContent: step({ opacity: 0, blur: 8 }, 0.4, 'resolve', 0.1), // the sheet's content, all at once
  menu: step({ opacity: 0, blur: 8 }, 0.28, 'resolve'), // the menu resolving in place, rows with it
  menuItem: step({ opacity: 0, blur: 6 }, 0.26, 'resolve'),
  menuLeave: step({ opacity: 0, blur: 6 }, 0.18, 'depart'),
  snackbar: step({ opacity: 0, blur: 6 }, 0.32, 'resolve'),
  // Screens and statements
  message: step({ opacity: 0, blur: 12 }, 0.5, 'resolve'), // a centred statement arriving, all of it at once
  leave: step({ opacity: 0, blur: 10 }, 0.22, 'depart'), // a statement or card leaving
  screenContent: step({ opacity: 0, blur: 8 }, 0.42, 'resolve', 0.12), // a pushed screen's content, all at once
  row: step({ opacity: 0, blur: 6 }, 0.3, 'resolve'), // search results, list rows arriving (together)
  // Learn
  answer: step({ opacity: 0, blur: 10 }, 0.5, 'resolve', 0.22), // a review card's answer, after its front has gone
  recede: step({ opacity: 0, blur: 14 }, 0.32, 'depart'), // the card that was answered goes out of focus…
  // …and the next one resolves. No delay: its callers mount it only once `recede` has finished (ReviewSessionScreen
  // `onGrade`, MotionLab), so a delay here would be a second wait on an empty screen.
  advance: step({ opacity: 0, blur: 14 }, 0.48, 'resolve'),
  trace: step({ reveal: 0 }, 0.5, 'settle', 0, 0.09), // the owner's tone trace per syllable
  count: step({}, 0.9, 'resolve'), // numbers counting up on the session end
  wordInOrder: step({ opacity: 0, blur: 10 }, 0.5, 'resolve', 0.25), // words on the session end, together
  // Controls
  stateChange: step({ opacity: 0, blur: 6 }, 0.3, 'resolve'), // the listen control's new content refocusing in place
} as const
export type ChoreoName = keyof typeof choreo

/**
 * Press feedback: a 10% state layer, quick in, unhurried out. Nothing scales (owner, 2026-12-07: no zoom); the
 * second cue is the control's own result (a haptic, a sheet, a state change).
 */
export const press = {
  scale: 1,
  /** Pressed shapes (calm transcript 13.3): a circle on the glyph; the English's layer; menu and list rows. */
  circle: 44,
  englishPad: { x: 8, top: 4, bottom: 0, radius: 10 },
  rowInset: 8,
  rowRadius: 12,
  in: { duration: 0.09, ease: 'settle' as EaseName },
  out: { duration: 0.28, ease: 'settle' as EaseName },
} as const

/** The waiting wave: light travelling across dots while Ting connects or checks. Never a spinner. */
export const wave = { period: 1.4, low: 0.3 } as const

/**
 * Earlier motion tokens, kept so existing callers compile. Springs are critically damped (ratio 1):
 * no overshoot anywhere. NitroUI takes `view.animateSpring(duration, dampingRatio, fn)`.
 */
export const motion = {
  pressScale: press.scale,
  press: { duration: press.in.duration, curve: 'easeOut' }, // the state layer
  listenMorph: { duration: 0.42, dampingRatio: 1 }, // the listen control's radius and fill: no bounce
  fastSpatial: { duration: 0.35, dampingRatio: 1 }, // switches, small moves
  defaultSpatial: { duration: 0.5, dampingRatio: 1 }, // sheets, menus
  slowSpatial: { duration: 0.75, dampingRatio: 1 }, // full-screen
  fastEffects: { duration: 0.15, dampingRatio: 1 }, // colour, opacity on small things
  defaultEffects: { duration: 0.2, dampingRatio: 1 }, // cross-fades
  slowEffects: { duration: 0.3, dampingRatio: 1 }, // full-screen fades
  // The level meter (13.5) follows the engine's meter feed (about 30 a second): each bar eases to its band's newest value
  // over one feed interval (linear, so consecutive updates join into one continuous movement); when nobody is speaking
  // the bars settle into five still dots (`meterSettle`, settle curve) and rise again with the first syllable.
  meterFollow: 0.034,
  meterSettle: 0.32,
  snackbarAutoDismiss: 6, // seconds, only when it has no action
} as const

/** Haptics (needs a native module: NitroUI 0.4.0 has none). Never during live audio for routine events. */
export const haptic = {
  select: 'selection', // segment, grade, word long-press
  save: 'success', // word saved, session finished, tone matched
  warn: 'warning', // connection lost, microphone blocked, route problem
} as const

/** Icons: SF Symbols through ImageFactory.loadFromSymbol on iOS; bundled SVG of the same name on Android. */
export const icon = {
  back: 'chevron.left',
  // Quick view (calm transcript 14.1)
  quickSound: 'abc',
  quickMarks: 'highlighter',
  quickSaid: 'quote.bubble',
  learn: 'book',
  more: 'ellipsis',
  phrases: 'text.quote',
  history: 'clock',
  settings: 'gearshape',
  search: 'magnifyingglass',
  recentSearch: 'clock.arrow.circlepath',
  clearField: 'xmark.circle.fill',
  offline: 'wifi.slash',
  close: 'xmark',
  play: 'play.fill',
  replay: 'speaker.wave.2',
  slower: 'tortoise',
  mic: 'mic',
  micOff: 'mic.slash',
  stop: 'stop.fill',
  retry: 'arrow.counterclockwise',
  check: 'checkmark',
  suggestion: 'lightbulb',
  earLeft: 'airpod.gen3.left',
  earRight: 'airpod.gen3.right',
  route: 'airpods.gen4',
  budsBoth: 'airpods.gen4', // the ear row's one-tap correction: "both AirPods are in"
  phoneSpeaker: 'iphone', // a language playing from the phone (ear row, earsAndSpeaker and turn-by-turn)
  noSound: 'speaker.slash', // a language set to no sound (the Audio sheet, the ear row)
  alert: 'exclamationmark.triangle',
  key: 'key',
  trash: 'trash',
  latest: 'arrow.down',
  reveal: 'eye',
  conceal: 'eye.slash',
  paste: 'doc.on.clipboard',
} as const

/**
 * Everything, for docs/design/mockups/build.mjs. `color` is the dark scheme under its old name and
 * `dottedUnderline.color` its dark number, as the mockup builder still reads them (it pins its own light values);
 * the app reads `useColors()`.
 */
export const theme = { ref, colors, audioSheet, color: colors.dark, material, wordMark, dottedUnderline: { ...dottedUnderline, color: colors.dark.ink }, zh, readingAid, en, gloss, softEdge, transcript, space, radius, size, motion, ease, choreo, press, wave, haptic, icon } as const
export type Theme = typeof theme
