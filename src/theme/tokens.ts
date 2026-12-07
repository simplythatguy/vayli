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

  accent: ref.marigold, // the turn's spotlight word, and the respelling in a held New or Heard word's peek
  error: ref.coral, // blocked states and errors, always with an icon and text

  /** Pressed state layer: content colour at M3's 10%. Never the only pressed cue. */
  pressedOnPage: 0xffffff1a,
  pressedOnPrimary: 0x0000001a,
} as const

/**
 * Word marks in the Chinese transcript (DESIGN-SYSTEM section 5, calm transcript). A beginner's transcript is
 * plain white: only the turn's spotlight word is coloured, and a practising word is dotted on its first
 * appearance in a conversation. The running text carries no reading aid.
 */
export const wordMark = {
  new: { ink: color.ink, readingAid: false, underline: 'none' },
  heard: { ink: color.ink, readingAid: false, underline: 'none' },
  practising: { ink: color.ink, readingAid: false, underline: 'dotted' },
  known: { ink: color.ink, readingAid: false, underline: 'none' },
  /** At most one word per roommate turn: the word most worth learning now. */
  spotlight: { ink: color.accent, readingAid: false, underline: 'none' },
  /** Text still being revised by the recogniser. Marks arrive when it is final. */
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
  live: t(24, 34), // transcript held in the hand, history transcript, revealed review sentence
  liveTable: t(34, 46), // transcript while the phone lies flat on the table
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
  peekBand: 27,
  /** Syllables inside one word are joined with this. */
  joiner: '-',
} as const

/** Latin text: system face (SF Pro on iOS). */
export const en = {
  display: t(57, 64), // one number that is the screen's major thing (latency)
  title: t(28, 34, 'medium'), // screen titles, beside the back button
  translation: t(19, 26), // English in the transcript, held in the hand
  translationStep: t(17, 23), // English under a roommate's Chinese once the owner reads most of it
  translationTable: t(26, 33), // English at table size
  translationTableStep: t(24, 31),
  meaning: t(22, 28), // meaning in the word sheet
  body: t(17, 24), // list labels, values
  button: t(16, 24, 'medium'), // labels on pills and text buttons (M3 Title medium)
  secondary: t(15, 20), // literal meaning, boundary lines, list second lines
  meta: t(13, 18, 'semibold'), // speaker names, day headers, counts
  badge: t(12, 16, 'semibold'),
} as const

/**
 * The gloss line under a roommate turn's English at the first pause: the spotlight word, how it sounds (with
 * pitch lines) and what it means in this sentence. Table size in `table`.
 */
export const gloss = {
  zh: t(17, 22),
  aid: t(15, 20),
  meaning: t(15, 20),
  table: { zh: t(24, 29), aid: t(20, 25), meaning: t(20, 25) },
  /** Under the English. */
  gap: 8,
  /** Between the word, its sound and its meaning. */
  partGap: 10,
} as const

/**
 * Soft scroll edges (owner, 2026-12-07: "blur/fade on the top and bottom where text overflows so that vision is
 * concentrated in the important text in the center"). Where a scrolling area has content beyond an edge, that
 * content fades into the black (and, where the device can, goes progressively out of focus) over `band` pt.
 * PLACEHOLDERS until the design's "Chunks" section sets the band heights and falloff.
 */
export const softEdge = {
  top: 56,
  bottom: 40,
  /** Progressive blur radii from the edge inwards, one strip each (iOS backdrop blur only). */
  blur: [6, 3, 1.5] as readonly number[],
  /** How long an edge takes to appear or go when content starts or stops being beyond it. */
  fade: 0.2,
} as const

/**
 * Where the newest chunk rests in the transcript: 1 at the bottom edge, 0.5 in the middle. PLACEHOLDER (1, today's
 * behaviour) until the design's "Chunks" section sets it; older chunks recede upward into the soft top edge.
 */
export const transcript = { restAt: 1 } as const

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
   * The transcript's three distances (calm transcript, "Chunks"): inside a chunk (its Chinese to its English),
   * between chunks of one speaker, between speakers. PLACEHOLDERS until the design's "Chunks" section sets them;
   * `inner` is `translationGap`, `ownerInner` is `ownerTranslationGap`, between speakers is `turnGap`.
   */
  chunk: { inner: 4, ownerInner: 2, between: 14, betweenTable: 20 },
  turnGap: 24, // between two turns, held in the hand
  turnGapTable: 32, // between two turns at table size
  translationGap: 4, // a roommate's Chinese to its English
  ownerTranslationGap: 2, // the owner's English to the Chinese said for them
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
 * Ting's motion is optical: light resolving out of black. Things arrive by coming into focus (blur and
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
  rescale: step({ opacity: 0, blur: 6 }, 0.18, 'depart'), // hand ↔ table size: the feed defocuses out…
  rescaleIn: step({ opacity: 0, blur: 6 }, 0.36, 'resolve'), // …re-lays out unseen, and resolves at the new size
  // Out-then-in replacement (`Swap`): the old content is fully gone before the new begins to resolve
  swapOut: step({ opacity: 0, blur: 6 }, 0.16, 'depart'),
  swapIn: step({ opacity: 0, blur: 6 }, 0.28, 'resolve'),
  pitch: step({ reveal: 0 }, 0.3, 'settle', 0.1, 0.07), // each pitch line drawing in the direction of time
  suggestion: step({ opacity: 0, blur: 8 }, 0.6, 'resolve'), // the reply suggestion, arriving after silence
  underline: step({ reveal: 0 }, 0.42, 'settle'), // the practising dots drawing under the word
  // Surfaces
  sheet: step({ opacity: 0, blur: 10 }, 0.36, 'resolve'), // the sheet resolving in place (no slide)
  sheetLeave: step({ opacity: 0, blur: 10 }, 0.24, 'depart'), // the sheet going out of focus
  depth: step({ blur: 5, opacity: 0.4 }, 0.44, 'glide'), // what is behind a sheet: blur 5, black 40%
  menuDepth: step({ blur: 4, opacity: 0.25 }, 0.3, 'glide'), // what is behind the menu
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
  advance: step({ opacity: 0, blur: 14 }, 0.48, 'resolve', 0.32), // …and only then the next one resolves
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
  meterRelease: 0.16, // level meter falls over 160 ms, rises on the next frame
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
  earLeft: 'airpod.gen3.left',
  earRight: 'airpod.gen3.right',
  route: 'airpods.gen4',
  budsBoth: 'airpods.gen4', // the ear row's one-tap correction: "both AirPods are in"
  phoneSpeaker: 'iphone', // a language playing from the phone (ear row, earsAndSpeaker and turn-by-turn)
  alert: 'exclamationmark.triangle',
  key: 'key',
  trash: 'trash',
  latest: 'arrow.down',
  reveal: 'eye',
  conceal: 'eye.slash',
  paste: 'doc.on.clipboard',
} as const

export const theme = { ref, color, wordMark, dottedUnderline, zh, readingAid, en, gloss, softEdge, transcript, space, radius, size, motion, ease, choreo, press, wave, haptic, icon } as const
export type Theme = typeof theme
