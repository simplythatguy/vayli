import type { AudioOutputKind } from './AudioOutputKind'
import type { BudsInEar } from './BudsInEar'
import type { Ear } from './Ear'
import type { OutputMode } from './OutputMode'
import type { RouteWarning } from './RouteWarning'
import type { SpeakerTier } from './SpeakerTier'

/**
 * The current audio output and whether the two languages can be kept apart on it.
 * See {@linkcode AudioOutputKind} and {@linkcode RouteWarning}.
 */
export interface AudioRouteInfo {
  /** The earbuds/headphones output when present, otherwise the main output. */
  output: AudioOutputKind
  /** Output names as the system reports them, joined with " + ", e.g. "AirPods Pro + Speaker". */
  outputName: string
  isStereo: boolean
  isMonoAudioEnabled: boolean
  /** Output latency the system reports, in ms (Bluetooth adds most of it). */
  outputLatencyMs: number
  warning: RouteWarning
  /** The {@linkcode OutputMode} actually playing; differs from the requested one after a fallback. */
  activeMode: OutputMode
  /** The microphone input has the system's echo cancellation (iOS 18.2+, some iPhones only). */
  isEchoCancelledInput: boolean
  /** How `earsAndSpeaker` is delivered (see {@linkcode SpeakerTier}); `off` in other modes. Always set by the engines; optional only so older literals still type-check. */
  speakerTier?: SpeakerTier
  /** Plain-English reason for the tier, e.g. why both outputs could not be used together. */
  speakerTierDetail?: string
  /** Last measured time for the output to switch between earbud and loudspeaker, ms (0 if none). */
  routeSwitchMs?: number
  /** Earbuds in the owner's ears, as far as the platform tells (see {@linkcode BudsInEar}). */
  budsInEar?: BudsInEar
  /** 0…1: how sure `budsInEar` is (1 when the route says none, or the owner chose). */
  budsConfidence?: number
  /** The mode asked for: `auto`, or the owner's manual choice. */
  requestedMode?: OutputMode
  /** True when `activeMode` was guessed by `auto` (offer a one-tap correction). */
  isModeGuess?: boolean
  /** Plain-English reason for `activeMode`. */
  modeReason?: string
  /**
   * The ear a worn bud is in, from head-tracking motion (AirPods with head tracking, Motion access
   * granted). With two buds in it names the one supplying motion; it never tells the count.
   */
  budSide?: Ear
  /** Head-tracking motion is arriving from the earbuds: at least one bud is being worn. */
  isHeadMotionActive?: boolean
}
