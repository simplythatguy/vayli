import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'
import type { MotionTiming } from './MotionTypes'

export * from '#nitro/MotionBackdrop'

/**
 * Defocuses and dims whatever is drawn behind it: the content behind a sheet or menu recedes into depth
 * instead of disappearing under a flat scrim. iOS blurs the backdrop; Android and any iOS where the
 * backdrop blur is unavailable dim only.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridMotionBackdrop' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridMotionBackdrop' } })
export declare class MotionBackdrop extends View {
  public constructor()
  /**
   * Set the depth: `blur` radius in points and `dim` as the opacity of black over the content (0–1).
   * Animated when `timing` is given.
   */
  setDepth(blur: number, dim: number, timing?: MotionTiming): void
}
