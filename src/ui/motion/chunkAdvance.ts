// The one sanctioned movement (calm transcript 12.5; docs/MOTION.md rule 3's named exception): when a new chunk opens,
// the column makes room for it, between chunks, never while a word is resolving. NitroUI 0.4.0 has no programmatic
// scroll and its List moves its anchor at once, so the step is drawn here, on the scroll event that carries the jump
// (the same main-thread pass, before the frame is drawn). Three ways to draw it, for the owner to compare
// (`transcript.step`):
// - `glide`: the column is put back down by the jump and eases up to rest (280 ms, `glide`);
// - `soft`: the same, with the moving column softened (a light blur and a little transparency) that resolves as it lands;
// - `focus`: no travel. Before the jump the column goes out of focus (`stepDefocus`); the jump then happens unseen and
//   the column comes back into focus in its new place (`stepRefocus`).
// The whole column moves as one; nothing slides against its neighbours. Reduce Motion: instant.

import { transcript } from '../../theme/tokens'
import { isReducedMotion } from '../settings'
import { native, type Ref } from './animate'
import { curveAt, stepOf, timingOf } from './timing'
import type { MotionView } from './native'

export type StepStyle = 'glide' | 'soft' | 'focus'

const S = transcript.step

/** The glide in flight, so a second jump during it continues from where the column visibly is. */
let flight: { start: number; dy: number; ms: number } | undefined

function remaining(now: number): number {
  if (flight === undefined) return 0
  const x = (now - flight.start) / flight.ms
  if (x >= 1) return 0
  return flight.dy * (1 - curveAt('glide', x))
}

/** Glide the column up from `dy` points below its resting place (the jump the List just made). */
export function chunkAdvance(target: Ref<MotionView>, dy: number, style: StepStyle = 'glide'): void {
  const view = native(target)
  if (view === null || dy <= 0 || isReducedMotion() || style === 'focus') return
  const now = performance.now()
  const from = dy + remaining(now)
  const timing = timingOf(stepOf('chunkAdvance'))
  flight = { start: now, dy: from, ms: timing.duration * 1000 }
  // The start look is passed: in this frame the presentation layer still shows the old one, and an animation from it
  // would run from rest to rest (no glide at all).
  if (style === 'soft') {
    view.animateLook({ translateY: 0, blur: 0, opacity: 1 }, timing, { translateY: from, blur: S.softBlur, opacity: S.softOpacity })
    return
  }
  view.animateLook({ translateY: 0 }, timing, { translateY: from })
}

/** `focus`: the column goes out of focus before the jump. Returns the ms it takes. */
export function stepDefocus(target: Ref<MotionView>): number {
  const view = native(target)
  if (view === null || isReducedMotion()) return 0
  view.animateLook({ blur: S.focusBlur, opacity: S.focusOpacity }, { duration: S.focusOutMs / 1000, curve: [0.4, 0, 1, 1] })
  return S.focusOutMs
}

/** `focus`: after the jump, the column comes back into focus where it now rests. */
export function stepRefocus(target: Ref<MotionView>): void {
  const view = native(target)
  if (view === null) return
  view.animateLook({ blur: 0, opacity: 1 }, { duration: isReducedMotion() ? 0 : S.focusInMs / 1000, curve: [0.16, 1, 0.3, 1] })
}

/** Milliseconds from a chunk opening to its first word, for each style (the step must be over first). */
export function stepLeadIn(style: StepStyle): number {
  return style === 'focus' ? S.focusOutMs + S.focusHoldMs + S.focusInMs : S.glideMs
}
