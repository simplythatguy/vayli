// Ting UI kit. docs/ui-kit.md documents every export.

export { a11yProps, type A11y, type A11yRole, type A11yState } from './a11y'
export { setHapticDriver, haptic, type HapticKind, type HapticDriver } from './haptics'
export { isReducedMotion, setReducedMotion, subscribeReducedMotion, useReducedMotion } from './settings'
export { animateCurve, animateEffect, animateSpatial, exitMs, type CurveToken, type SpringToken } from './motion'
export { usePress, pressIn, pressOut, type PressOptions } from './press'
export { useMorph, type Look } from './morph'
export { composite, withAlpha } from './color'

export { Icon, type IconName, type IconProps } from './Icon'
export { Pill, type PillProps } from './Pill'
export { IconButton, type IconButtonProps } from './IconButton'
export { TextButton, type TextButtonProps } from './TextButton'
export { ListenControl, type ListenControlProps, type ListenState } from './ListenControl'
export { EarStatus, type EarMode, type EarStatusProps } from './EarStatus'
export { Sheet, SheetSurface, type SheetProps, type SheetSurfaceProps } from './Sheet'
export { Menu, MenuSurface, type MenuItem, type MenuProps, type MenuSurfaceProps } from './Menu'
export { ListRow, type ListRowProps } from './ListRow'
export { Segmented, type SegmentedOption, type SegmentedProps } from './Segmented'
export { Switch, type SwitchProps } from './Switch'
export { TextField, type TextFieldProps } from './TextField'
export { Snackbar, type SnackbarProps } from './Snackbar'
export { Progress, type ProgressProps } from './Progress'
export { Badge } from './Badge'
export { HeaderRow, type HeaderRowProps } from './HeaderRow'
export { Spinner, type SpinnerProps } from './Spinner'

export type { AidSyllable, LineVariant, LineWord, TranscriptLineData, WordMark } from './transcript/types'
export { TranscriptLine, type TranscriptLineProps } from './transcript/TranscriptLine'
export { TranscriptTurn, turnContentEqual, type TranscriptTurnProps } from './transcript/TranscriptTurn'
export { EnglishLine, type EnglishLineProps } from './transcript/EnglishLine'
export { Suggestion, type SuggestionProps } from './transcript/Suggestion'
export { PitchLine, type PitchLineProps } from './transcript/PitchLine'
export { RespelledSyllables, type RespelledSyllablesProps } from './transcript/ReadingAid'
export { aidContent, bandHeight, lineMetrics, pitchLine, wordAppearance } from './transcript/layout'

// The Gallery is a development screen: import it from './Gallery' so the app bundle never carries it.

// Motion primitives (docs/MOTION.md). The MotionLab is a development screen: import it from './MotionLab'.
export {
  Reveal,
  Depth,
  WaveDots,
  stepIn,
  stepOut,
  stepTo,
  crossfade,
  useChange,
  useMounted,
  usePresence,
  useCountUp,
  entranceOf,
  timeToLegible,
  motionKit,
  MotionViewHost,
  MotionBackdropHost,
  type RevealProps,
  type DepthProps,
  type WaveDotsProps,
  type StepOptions,
  type StepRef,
  type MotionView,
  type MotionBackdrop,
  type FrameStats,
} from './motion/index'
