import { Android, iOS, type HybridObject } from 'nitro-core'
import type { FrameStats, MotionTiming } from './MotionTypes'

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
  /** The system Reduce Transparency setting (iOS). Android has none: always false. */
  isReduceTransparencyEnabled(): boolean
  /** Called when Reduce Transparency changes. Pass `undefined` to stop listening. */
  setReduceTransparencyListener(listener?: (enabled: boolean) => void): void
  /** Start counting main-thread frames with a display link. */
  startFrameMeter(): void
  /** Stop counting and return what was measured since `startFrameMeter`. */
  stopFrameMeter(): FrameStats
  /** Development: run every animation in the app's window at this speed (1 normal, 0.1 ten times slower). */
  setAnimationSpeed(speed: number): void
  /**
   * The appearance changing while the app is open (docs/design/light-appearance.md 4.7): lays a snapshot of the
   * window as it is now over it and fades the snapshot out with `timing` (choreo `mark`: 360 ms, settle), so the
   * colours that React re-renders underneath cross-fade in place. Call it before the re-render. Android: nothing
   * (the system recreates the activity in the new appearance).
   */
  crossfadeWindow(timing: MotionTiming): void

}
