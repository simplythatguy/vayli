// The one sanctioned movement (calm transcript 12.5; docs/MOTION.md rule 3's named exception): when a new chunk
// opens, the transcript steps up once, 280 ms on `glide`. NitroUI 0.4.0 has no programmatic scroll and its List
// moves its anchor instantly, so the step is drawn here: on the scroll event that carries the jump (the same main-
// thread pass, before the frame is drawn), the list's container is put back down by the jump and glides to rest.
// The content itself never slides against its neighbours: the whole column moves as one, like a scroll.
// Reduce Motion: instant (no glide).

import { isReducedMotion } from '../settings'
import { native, type Ref } from './animate'
import { stepOf, timingOf } from './timing'
import type { MotionView } from './native'

/** Glide the column up from `dy` points below its resting place (the jump the List just made). */
export function chunkAdvance(target: Ref<MotionView>, dy: number): void {
  const view = native(target)
  if (view === null || dy <= 0 || isReducedMotion()) return
  view.setLook({ translateY: dy })
  view.animateLook({ translateY: 0 }, timingOf(stepOf('chunkAdvance')))
}
