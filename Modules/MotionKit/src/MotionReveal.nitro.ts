import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/MotionReveal'

/**
 * A row of text boxes (characters, or English words) shown behind one soft-edged front that flows along the line
 * (docs/MOTION.md, "How text arrives"). The children are laid out at once in their final places; the view masks
 * everything past the front. The front moves on a display link at a speed matched to how fast text arrives: a
 * backlog speeds it up gently, a slower stream eases it down, and it never jumps. One animation per line, on the
 * render thread's schedule; React only sets the target.
 *
 * Android: no mask; everything shows at once.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridMotionReveal' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridMotionReveal' } })
export declare class MotionReveal extends View {
  public constructor()
  /**
   * How many leading children may show (the stable ones). With `flow`, the front flows toward it; without, it is
   * there at once (finished, saved or scrolled-back text).
   */
  setTarget(count: number, flow: boolean): void
  /** Development: the front's samples since the last call, as [seconds, front, target] triples. */
  takeSamples(): number[]
}
