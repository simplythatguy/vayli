import { Android, iOS, type HybridObject } from 'nitro-core'
import type { FrameStats } from './MotionTypes'

export * from '#nitro/MotionKit'

/** System motion settings and the development tools the motion lab uses. */
@iOS({ language: 'swift', implementation: { className: 'HybridMotionKit' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridMotionKit' } })
export declare class MotionKit extends HybridObject {
  public constructor()
  /** True when this device can blur a view's content (iOS; Android 12+). */
  readonly blurSupported: boolean
  /** True when this device can blur what is behind a view (iOS only). */
  readonly backdropBlurSupported: boolean
  /** The system Reduce Motion setting (iOS) or "Remove animations" (Android). */
  isReduceMotionEnabled(): boolean
  /** Called when Reduce Motion changes. Pass `undefined` to stop listening. */
  setReduceMotionListener(listener?: (enabled: boolean) => void): void
  /** Start counting main-thread frames with a display link. */
  startFrameMeter(): void
  /** Stop counting and return what was measured since `startFrameMeter`. */
  stopFrameMeter(): FrameStats
  /** Development: run every animation in the app's window at this speed (1 normal, 0.1 ten times slower). */
  setAnimationSpeed(speed: number): void
  /**
   * True while the phone lies flat, face up and still (on a table), from the gravity vector (Core Motion on
   * iOS, the gravity sensor on Android). With hysteresis: it turns true after 2 s flat and still, and false
   * after 0.5 s tilted or moving. Always false where there is no motion sensor (the simulator).
   */
  isLyingFlat(): boolean
  /**
   * Called when `isLyingFlat` changes. Listening starts the motion updates (10 per second); pass
   * `undefined` to stop them.
   */
  setLyingFlatListener(listener?: (flat: boolean) => void): void
}
