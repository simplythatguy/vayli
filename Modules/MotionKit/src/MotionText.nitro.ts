import { Android, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/MotionText'

export type MotionTextWeight = 'regular' | 'medium' | 'semibold' | 'bold'

/**
 * A line of English laid out natively (TextKit) and shown behind one soft-edged front that flows along its line
 * fragments (docs/MOTION.md, "How text arrives"). It measures itself in the layout pass, so the text is laid out in
 * its final place the moment it is known and never drawn at a stale size. React sets the text and how much of it
 * is stable; it never animates.
 *
 * Android: not used (the app draws English word by word there).
 */
@iOS({ language: 'swift', implementation: { className: 'HybridMotionText' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridMotionText' } })
export declare class MotionText extends View {
  public constructor()
  text: string
  /** UTF-16 units of `text` that are stable and may show; the front flows toward it. */
  stableLength: number
  /** Live: the front flows. Not live: what is stable is simply there. */
  flow: boolean
  fontSize: number
  fontWeight: MotionTextWeight
  lineHeight: number
  /** 0xRRGGBBAA */
  color: number
  /** From this UTF-16 index on, the text is drawn in `quietColor` (a still-revising tail on a saved line). */
  quietFrom: number
  quietColor: number
  /** Development: the front's samples since the last call, as [seconds, front, target] triples. */
  takeSamples(): number[]
}
