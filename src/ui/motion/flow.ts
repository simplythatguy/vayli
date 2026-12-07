// How text arrives (docs/MOTION.md): a line's whole known text is laid out at once in its final place, hidden, and its
// words resolve into focus one at a time at the times the app's stager chose (src/app/stage.ts). The native line
// (`MotionText` for English, `MotionReveal` over Chinese character boxes) starts each word's resolve on the render
// server's clock; React only hands it the times, once per word.

import { useLayoutEffect, useRef } from 'react'
import { transcript } from '../../theme/tokens'
import { isReducedMotion } from '../settings'
import type { MotionReveal, MotionText } from './native'

type WordView = Pick<MotionText, 'takeSamples'> & Partial<Pick<MotionText, 'reveal'>> & Partial<Pick<MotionReveal, 'setFlow'>>

/** Words already handed to each native line, and the first word's time (a different line in the same view resets). */
const handed = new WeakMap<object, { first: number; count: number }>()

/** Measurement only (the motion evidence in docs/design/built/motion): every flowing line, to read its samples. */
const measured = new Map<WordView, number>()
let nextId = 0
let measuring = false

export function measureFronts(on: boolean): void {
  measuring = on
  if (!on) measured.clear()
}

/** The samples each measured line recorded since the last call: [mediaTime, word or box, kind] triples. */
export function takeFrontSamples(): { readonly id: number; readonly samples: number[] }[] {
  const out: { id: number; samples: number[] }[] = []
  for (const [view, id] of measured) {
    const samples = view.takeSamples()
    if (samples.length > 0) out.push({ id, samples })
  }
  return out
}

/**
 * Seconds from now until `at` (performance.now() ms). Negative while its resolve is under way (a row re-created
 * mid-resolve continues where it was, instead of several words restarting together); -1 once it would be over (it
 * then shows at once: it was already on screen).
 */
export function delayOf(at: number, now: number, duration: number): number {
  const delay = (at - now) / 1000
  if (delay <= -duration) return -1
  return delay
}

/**
 * Hands a line's word times to its native view after every render. `times` undefined: the line is not flowing and
 * everything shows. `boxEnds` (Chinese): word i is boxes `boxEnds[i - 1] ?? 0` up to `boxEnds[i]`. `resolveMs`: each
 * word's resolve (a lead word `wordMs`; the said line, one piece, `saidMs`).
 */
export function useWordReveal(times: readonly number[] | undefined, boxEnds?: readonly number[], resolveMs: number = transcript.cadence.wordMs) {
  const ref = useRef<WordView | null>(null)
  useLayoutEffect(() => {
    const view = ref.current
    if (view == null) return
    if (typeof view.setFlow === 'function') view.setFlow(times !== undefined)
    if (times === undefined || times.length === 0) return
    const before = handed.get(view)
    let from = before !== undefined && before.first === times[0] ? before.count : 0
    if (from > times.length) from = 0
    const now = performance.now()
    const duration = isReducedMotion() ? 0 : resolveMs / 1000
    for (let i = from; i < times.length; i++) {
      const delay = delayOf(times[i]!, now, duration)
      if (boxEnds !== undefined) {
        const start = i === 0 ? 0 : (boxEnds[i - 1] ?? 0)
        const end = boxEnds[i] ?? start
        ;(view as unknown as MotionReveal).reveal(start, end, delay, delay === -1 ? 0 : duration)
      } else {
        view.reveal?.(i, delay, delay === -1 ? 0 : duration)
      }
    }
    handed.set(view, { first: times[0]!, count: times.length })
    if (measuring && !measured.has(view)) measured.set(view, nextId++)
  })
  return ref
}
