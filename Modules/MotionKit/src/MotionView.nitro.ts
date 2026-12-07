import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'
import type { MotionEntrance, MotionLook, MotionTiming, MotionWave } from './MotionTypes'

export * from '#nitro/MotionView'

/**
 * A container whose own layer carries Ting's optical effects: opacity, blur, a small move or scale, and a
 * soft wipe mask. Animations run in Core Animation (the render server) on iOS and on the UI thread's
 * animators on Android, so React never renders a frame of them.
 *
 * The view owns its layer's opacity and transform: do not also set `style.opacity`, `translate*` or
 * `scale` on it.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridMotionView' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridMotionView' } })
export declare class MotionView extends View {
  public constructor()
  /** Played once per view, the first time it is in a window with a non-zero size. */
  entrance?: MotionEntrance
  /** Jump to a look with no animation. Cancels running animations. */
  setLook(look: MotionLook): void
  /** Animate to `to`, starting from `from` if given, otherwise from what is on screen now. */
  animateLook(to: MotionLook, timing: MotionTiming, from?: MotionLook): void
  /** Cross-fade whatever changes inside this view in the current frame (a colour, a label, an icon). */
  crossfade(duration: number, delay: number): void
  /** Start (or, with `undefined`, stop) a wave of light across the direct children. */
  setWave(wave?: MotionWave): void
  /**
   * Watch touches on this view without ever taking them: `listener(true)` once a finger has rested on it for 80 ms,
   * `listener(false)` when it lifts or the touch becomes something else (a scroll, another gesture). Taps, holds and
   * scrolling work exactly as without it. Pass `undefined` to stop. Android: never called.
   */
  setTouchObserver(listener?: (down: boolean) => void): void
}
