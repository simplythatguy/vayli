import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/MotionReveal'

/**
 * A row of text boxes (Chinese characters) whose words come into focus one at a time (docs/MOTION.md, "How text
 * arrives"). The children are laid out at once in their final places; with `flow`, a box shows only once `reveal` is
 * called for it, so the boxes of one word resolve together, in place. One set of Core Animation animations per word,
 * on the render server's clock; React only schedules.
 *
 * Android: everything shows at once.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridMotionReveal' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridMotionReveal' } })
export declare class MotionReveal extends View {
  public constructor()
  /** Live: boxes show only once revealed. Not live (the default): every box shows. */
  setFlow(flow: boolean): void
  /** Boxes `from` up to (not including) `to` resolve into focus starting `delay` seconds from now, over `duration`. */
  reveal(from: number, to: number, delay: number, duration: number): void
  /** Development: [mediaTime, fromBox, 1] for every reveal since the last call. */
  takeSamples(): number[]
}
