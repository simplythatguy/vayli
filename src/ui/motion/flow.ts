// How text arrives (docs/MOTION.md): a line's boxes sit in a `MotionRevealHost`, laid out at once in their final
// places, and one soft-edged front flows along them, paced natively. React only says how many leading boxes are
// stable (may show) and whether the line is live; it never animates.

import { useLayoutEffect, useRef } from 'react'
import type { MotionReveal } from './native'

/** A flowing view: a row of boxes (`MotionReveal`) or a native line of English (`MotionText`, set by props). */
type FlowView = Pick<MotionReveal, 'takeSamples'> & Partial<Pick<MotionReveal, 'setTarget'>>

/** Measurement only (the motion evidence in docs/design/built/motion): every live front, to read its samples. */
const measured = new Map<FlowView, number>()
let nextId = 0
let measuring = false

/** Start keeping a reference to every live front (a measurement run). */
export function measureFronts(on: boolean): void {
  measuring = on
  if (!on) measured.clear()
}

/** The samples each measured front recorded since the last call, by front: [seconds, front, target] triples. */
export function takeFrontSamples(): { readonly id: number; readonly samples: number[] }[] {
  const out: { id: number; samples: number[] }[] = []
  for (const [view, id] of measured) {
    const samples = view.takeSamples()
    if (samples.length > 0) out.push({ id, samples })
  }
  return out
}

/** Sets the line's stable count after every render. With `flow` false a line that never flowed shows at once. */
export function useFlowFront(target: number, flow: boolean) {
  const ref = useRef<MotionReveal | null>(null)
  useLayoutEffect(() => {
    const view = ref.current as FlowView | null
    if (view == null) return
    // A row of boxes takes its target here; a native English line takes it through its props.
    if (typeof view.setTarget === 'function') view.setTarget(target, flow)
    if (measuring && flow && typeof view.takeSamples === 'function' && !measured.has(view)) measured.set(view, nextId++)
  })
  return ref
}
