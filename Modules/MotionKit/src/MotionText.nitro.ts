import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/MotionText'

export type MotionTextWeight = 'regular' | 'medium' | 'semibold' | 'bold'

/**
 * A line of English laid out natively (TextKit) whose words come into focus one at a time (docs/MOTION.md, "How
 * text arrives"). It measures itself in the layout pass, so the whole known text is laid out in its final place the
 * moment it is known and a word never moves once it shows. With `flow`, a word shows only once `reveal` is called
 * for it; without, everything shows. React sets the text and schedules words; it never animates.
 *
 * Words are the runs of the text matched by `/\S+\s*` (a word with its punctuation and the space after it), counted
 * from 0. If the text changes inside a word that already shows, that word goes out of focus and comes back in with
 * its new text (two texts are never visible in the same place).
 *
 * Android: everything shows at once.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridMotionText' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridMotionText' } })
export declare class MotionText extends View {
  public constructor()
  text: string
  /** Live: a word shows only once revealed. Not live: everything is simply there. */
  flow: boolean
  fontSize: number
  fontWeight: MotionTextWeight
  lineHeight: number
  /** 0xRRGGBBAA */
  color: number
  /** From this UTF-16 index on, the text is drawn in `quietColor` (a still-revising tail on a saved line). */
  quietFrom: number
  quietColor: number
  /**
   * Word `index` resolves into focus in place (blur and opacity together, no movement) starting `delay` seconds from
   * now, over `duration` seconds. A `duration` of 0 shows it at once. Calling it again for a word does nothing.
   */
  reveal(index: number, delay: number, duration: number): void
  /** Development: [mediaTime, wordIndex, kind] triples since the last call; kind 1 = a reveal began, 2 = a shown word was rewritten. */
  takeSamples(): number[]
}
