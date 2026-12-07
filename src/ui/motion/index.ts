// Motion primitives. docs/MOTION.md is the spec; tokens live in src/theme/tokens.ts (`ease`, `choreo`,
// `press`, `wave`).

export { MotionViewHost, MotionBackdropHost, motionKit, type MotionView, type MotionBackdrop, type FrameStats } from './native'
export { Reveal, type RevealProps } from './Reveal'
export { Swap, type SwapProps } from './Swap'
export { Depth, type DepthProps } from './Depth'
export { WaveDots, type WaveDotsProps } from './WaveDots'
export { stepIn, stepOut, stepTo, crossfade, setLook, setWave, setDepth, frameOf, type StepOptions } from './animate'
export { useChange, useMounted, usePresence, useCountUp } from './hooks'
export { useLyingFlat } from './flat'
export {
  countAt,
  curveAt,
  effectiveStep,
  entranceOf,
  lookOf,
  reducedStep,
  stepOf,
  timeToLegible,
  timingOf,
  REST,
  type Entrance,
  type Look,
  type StepRef,
  type Timing,
} from './timing'
