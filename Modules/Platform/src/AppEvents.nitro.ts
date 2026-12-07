import { Android, iOS, type HybridObject } from 'nitro-core'
import type { LifecycleEvent } from './types/LifecycleEvent'
import type { PlatformSubscription } from './types/PlatformSubscription'

export * from '#nitro/AppEvents'

/** The app moving between foreground and background, and the system text size. */
@iOS({ language: 'swift', implementation: { className: 'HybridAppEvents' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridAppEvents' } })
export declare class AppEvents extends HybridObject {
  public constructor()
  /** True while the app is in the foreground and has focus. */
  readonly isActive: boolean
  /**
   * Called on the main thread. On iOS it runs before the system notification handler returns, so
   * work done in the listener (a storage flush) finishes before the app can be suspended.
   */
  addOnLifecycleListener(listener: (event: LifecycleEvent) => void): PlatformSubscription
  /**
   * The system text size as a multiplier of the default (1). iOS: Dynamic Type, the body style's
   * scale (about 0.82 at the smallest setting, 1.35 at the largest standard one, up to 3.1 with
   * Larger Accessibility Sizes). Android: the font scale.
   */
  getTextScale(): number
  addOnTextScaleListener(listener: (scale: number) => void): PlatformSubscription
}
