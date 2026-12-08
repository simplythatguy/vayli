import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'
import type { MotionTiming } from './MotionTypes'

export * from '#nitro/MotionBackdrop'

/**
 * Defocuses and dims whatever is drawn behind it: the content behind a sheet or menu recedes into depth
 * instead of disappearing under a flat scrim. The dim is the page colour (`dimColor`: black in dark, white in
 * light), so what is behind recedes toward the page and never into a grey fog. iOS blurs the backdrop; Android and any iOS where the
 * backdrop blur is unavailable dim only.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridMotionBackdrop' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridMotionBackdrop' } })
export declare class MotionBackdrop extends View {
  public constructor()
  /** The colour the content recedes toward, 0xRRGGBBAA (alpha ignored): the page colour. Default black. */
  dimColor: number
  /**
   * Set the depth: `blur` radius in points and `dim` as the opacity of `dimColor` over the content (0–1).
   * Animated when `timing` is given.
   */
  setDepth(blur: number, dim: number, timing?: MotionTiming): void
  /**
   * One continuous blur across the view for a soft scroll edge: `blur` points at the top edge (`fromTop`) or the
   * bottom edge, falling smoothly to none at the other side ((1 − t)², t from that edge), with no steps. Replaces any
   * `setDepth` blur and leaves the dim alone. iOS only (a gradient-masked variable blur); ignored where the backdrop
   * cannot blur.
   */
  setEdgeBlur(blur: number, fromTop: boolean): void
}
