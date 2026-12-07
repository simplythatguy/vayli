// The one sanctioned movement (calm transcript 12.5; docs/MOTION.md rule 3's named exception): when a new chunk opens,
// the column makes room for it, between chunks, never while a word is resolving. NitroUI 0.4.0 has no programmatic
// scroll and its List moves its anchor at once, so the step is drawn here, on the scroll event that carries the jump
// (the same main-thread pass, before the frame is drawn): the column is put back down by the jump and eases up to rest
// (280 ms, `glide`). The whole column moves as one at full ink; nothing slides against its neighbours, nothing dims
// (the owner on the dimmed and softened variants: "the black flash after every block is weird … feels laggy").
// Reduce Motion: instant.

import { isReducedMotion } from '../settings'
import { native, type Ref } from './animate'
import { curveAt, stepOf, timingOf } from './timing'
import type { MotionView } from './native'

/** The glide in flight, so a second jump during it continues from where the column visibly is. */
let flight: { start: number; dy: number; ms: number } | undefined

function remaining(now: number): number {
  if (flight === undefined) return 0
  const x = (now - flight.start) / flight.ms
  if (x >= 1) return 0
  return flight.dy * (1 - curveAt('glide', x))
}

/** Glide the column up from `dy` points below its resting place (the jump the List just made). */
export function chunkAdvance(target: Ref<MotionView>, dy: number): void {
  const view = native(target)
  if (view === null || dy <= 0 || isReducedMotion()) return
  const now = performance.now()
  const from = dy + remaining(now)
  const timing = timingOf(stepOf('chunkAdvance'))
  flight = { start: now, dy: from, ms: timing.duration * 1000 }
  // The start look is passed: in this frame the presentation layer still shows the old one, and an animation from it
  // would run from rest to rest (no glide at all).
  view.animateLook({ translateY: 0 }, timing, { translateY: from })
}
