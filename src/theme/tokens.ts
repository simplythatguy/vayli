// Ting design tokens. The single source for every colour, size, radius, motion and icon in the app.
// docs/DESIGN-SYSTEM.md explains each value; docs/design/mockups/build.mjs renders the mockups from this file.
// Colours are NitroUI packed numbers in 0xRRGGBBAA order. Sizes are iOS points.
// Contrast ratios in comments are WCAG 2 ratios against #000000 unless stated.

/** Reference palette: raw values. Nothing outside this block may hold a literal colour. */
export const ref = {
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
  marigold: 0xe9a23bff, // the one accent. 9.70:1, 2.17:1 against white, greyscale #B0B0B0
  coral: 0xff6b5eff, // error only. 7.52:1
} as const

/** System roles. Components use these, never `ref`. */
export const color = {
  page: ref.black,
  /** Sheets, menus and the snackbar sit on this lighter tone. Never a shadow. */
  raised: ref.grey10,
  /** A menu or field that sits on a sheet. */
  raisedHigh: ref.grey17,
  /** Black over content behind a sheet: white text under it becomes #666666. */
  scrim: 0x00000099,

  ink: ref.white, // 21:1. Chinese, titles, primary labels
  inkSecondary: ref.grey80, // 12.29:1. Meanings, values
  inkTranslation: ref.grey70, // 9.14:1. English under the Chinese line
  inkTertiary: ref.grey60, // 6.66:1. Speaker names, times, quiet pinyin, partial text
  inkQuiet: ref.grey50, // 4.69:1. Unselected options, silent ear, placeholders. Lowest text tone
  inkDisabled: ref.grey38, // 3.39:1. Exempt from contrast

  /** Strokes that mark a control's edge (outlined button, switch off, field hairline). 3:1 or more. */
  outline: ref.grey50,
  /** Decorative only, never a control's edge. */
  track: ref.grey22,

  onPrimary: ref.black, // glyphs on the white primary fill
  primary: ref.white, // the one filled control on a screen

  accent: ref.marigold, // New and Heard words, the reading aid over New words, the review count
  error: ref.coral, // blocked states and errors, always with an icon and text

  /** Pressed state layer: content colour at M3's 10%. Never the only pressed cue. */
  pressedOnPage: 0xffffff1a,
  pressedOnPrimary: 0x0000001a,
} as const

/** Word marks in the Chinese transcript. Each state differs by at least two cues, one of them not hue. */
export const wordMark = {
  new: { ink: color.accent, readingAid: true, underline: 'none' },
  heard: { ink: color.accent, readingAid: false, underline: 'none' },
  practising: { ink: color.ink, readingAid: false, underline: 'dotted' },
  known: { ink: color.ink, readingAid: false, underline: 'none' },
  /** Text still being revised by the recogniser. Its box is already sized; colour and reading aid arrive when final. */
  partial: { ink: color.inkTertiary, readingAid: false, underline: 'none' },
} as const

export const dottedUnderline = {
  color: color.ink,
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
  live: t(32, 40), // transcript, history transcript, revealed review sentence
  word: t(48, 56), // the word in the word sheet
  card: t(56, 64), // a single word on a review card
  suggestion: t(24, 32), // reply suggestion
  row: t(22, 30), // first line of a phrase or conversation row
  wall: t(40, 52), // today's queue on Learn
} as const

/**
 * Reading aid: the small text that says how a Chinese word sounds.
 * Default is an English-style respelling the owner can sound out (谢谢 → "shyèh-shyeh"), from the learning core.
 * Tone is a mark on the first vowel letter of each respelled syllable, the same four marks pinyin uses; neutral tone has none.
 * Never below 13 pt, so tone marks stay clear.
 */
export type ReadingAid = 'soundItOut' | 'pinyin' | 'both' | 'none'
export const defaultReadingAid: ReadingAid = 'soundItOut'
export const readingAid = {
  ruby: t(14, 18), // over a New word in the transcript (respelling, or pinyin in Pinyin mode)
  rubySecond: t(13, 16), // pinyin under the respelling in Both mode
  inline: t(22, 28), // the respelling under the word in the word sheet
  inlineSecond: t(15, 20), // quiet pinyin beside it in the word sheet
  syllable: t(17, 22), // over each syllable on a speaking card
  row: t(15, 20), // beside the Chinese in a phrase row
  /** Band reserved above every Chinese transcript line, by mode. Keeps every word box at least 48 tall. */
  band: { soundItOut: 18, pinyin: 18, both: 34, none: 8 },
  /** Syllables inside one word are joined with this. */
  joiner: '-',
} as const

/** Latin text: system face (SF Pro on iOS). */
export const en = {
  display: t(57, 64), // one number that is the screen's major thing (latency)
  title: t(28, 34, 'medium'), // screen titles, beside the back button
  translation: t(20, 26), // English under a Chinese line
  meaning: t(22, 28), // meaning in the word sheet
  body: t(17, 24), // list labels, values
  button: t(16, 24, 'medium'), // labels on pills and text buttons (M3 Title medium)
  secondary: t(15, 20), // literal meaning, boundary lines, list second lines
  meta: t(13, 18, 'semibold'), // speaker names, day headers, counts
  badge: t(12, 16, 'semibold'),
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
  wordGap: 6, // space between Chinese words in the transcript
  turnGap: 28, // between two turns
  translationGap: 6, // Chinese line to its English line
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
 * Motion. NitroUI animates with view.animateSpring(duration, dampingRatio, fn) or view.animate(duration, curve, fn).
 * Values are M3 springs (androidx Expressive/StandardMotionTokens) mapped to M3's own published durations.
 * Ting uses the Standard scheme. Expressive fast spatial is kept for the listen control only.
 */
export const motion = {
  pressScale: 0.96,
  press: { duration: 0.15, curve: 'easeOut' }, // scale to 0.96 and back
  listenMorph: { duration: 0.35, dampingRatio: 0.6 }, // expressive fast spatial, k 800
  fastSpatial: { duration: 0.35, dampingRatio: 0.9 }, // standard fast spatial, k 1400: switches, small moves
  defaultSpatial: { duration: 0.5, dampingRatio: 0.9 }, // standard default spatial, k 700: sheets, menus
  slowSpatial: { duration: 0.75, dampingRatio: 0.9 }, // standard slow spatial, k 300: full-screen
  fastEffects: { duration: 0.15, dampingRatio: 1 }, // k 3800: colour, opacity on small things
  defaultEffects: { duration: 0.2, dampingRatio: 1 }, // k 1600: scrim, cross-fades
  slowEffects: { duration: 0.3, dampingRatio: 1 }, // k 800: full-screen fades
  meterRelease: 0.12, // level meter falls over 120 ms, rises on the next frame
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
  earLeft: 'airpodpro.left',
  earRight: 'airpodpro.right',
  route: 'airpodspro',
  alert: 'exclamationmark.triangle',
  key: 'key',
  trash: 'trash',
  latest: 'arrow.down',
  reveal: 'eye',
  conceal: 'eye.slash',
  paste: 'doc.on.clipboard',
} as const

export const theme = { ref, color, wordMark, dottedUnderline, zh, readingAid, en, space, radius, size, motion, haptic, icon } as const
export type Theme = typeof theme
