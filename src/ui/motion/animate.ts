// Imperative motion on a mounted MotionView: run a choreography step in or out, or cross-fade a change.
// Called from layout effects and gesture callbacks, so nothing here re-renders React.

import { wave as waveToken } from '../../theme/tokens'
import { isReducedMotion } from '../settings'
import type { MotionBackdrop, MotionView } from './native'
import { effectiveStep, lookOf, REST, stepOf, timingOf, type Look, type StepRef, type Timing } from './timing'

export type Ref<T> = T | null | undefined

/**
 * The view if it is a native motion view. Unit-test renderers mount plain host records with no native
 * methods; motion is skipped for them, so every helper below is safe to call from a component.
 */
export function native(view: Ref<MotionView>): MotionView | null {
  return view != null && typeof (view as Partial<MotionView>).animateLook === 'function' ? view : null
}

/** Jump to a look with no animation. */
export function setLook(target: Ref<MotionView>, look: Look): void {
  native(target)?.setLook(look)
}

/** Run (or with `false`, stop) the waiting wave across the view's children. */
export function setWave(target: Ref<MotionView>, on: boolean): void {
  native(target)?.setWave(on ? { period: waveToken.period, low: waveToken.low } : undefined)
}

/** Set a backdrop's depth (blur radius, and the dim toward its `dimColor`, the page colour). */
export function setDepth(target: Ref<MotionBackdrop>, blur: number, dim: number, timing?: Timing): void {
  if (target == null || typeof (target as Partial<MotionBackdrop>).setDepth !== 'function') return
  target.setDepth(blur, dim, timing)
}

/** The view's frame height, or 0 where there is no native view. */
export function frameOf(target: Ref<MotionView>): { width: number; height: number } {
  const view = native(target)
  return view === null ? { width: 0, height: 0 } : view.getFrame()
}

export interface StepOptions {
  /** Index among siblings arriving together (adds the step's stagger). */
  readonly order?: number
  /** Extra delay in seconds. */
  readonly delay?: number
}

/** Bring a view in: from the step's look to rest. */
export function stepIn(target: Ref<MotionView>, ref: StepRef, options: StepOptions = {}): void {
  const view = native(target)
  if (view === null) return
  const s = effectiveStep(ref, isReducedMotion())
  if (s === null) {
    view.setLook(REST)
    return
  }
  view.animateLook(REST, timingOf(s, options.order, options.delay), lookOf(s.look))
}

/** Take a view out: from what is on screen to the step's look. Returns the time it takes, in ms. */
export function stepOut(target: Ref<MotionView>, ref: StepRef, options: StepOptions = {}): number {
  const view = native(target)
  const reduced = isReducedMotion()
  const s = effectiveStep(ref, reduced)
  // Under Reduce Motion an exit still ends invisible: opacity only.
  const end: Look = s === null ? { opacity: 0 } : lookOf(s.look)
  if (view === null) return 0
  if (s === null) {
    view.setLook(end)
    return 0
  }
  const timing = timingOf(s, options.order, options.delay)
  view.animateLook(end, timing)
  return Math.round((timing.duration + (timing.delay ?? 0)) * 1000)
}

/** Animate to an arbitrary look with a step's timing (Reduce Motion: opacity only, or at once). */
export function stepTo(target: Ref<MotionView>, look: Look, ref: StepRef, options: StepOptions = {}): void {
  const view = native(target)
  if (view === null) return
  const reduced = isReducedMotion()
  const s = effectiveStep(ref, reduced)
  const end = reduced ? (look.opacity !== undefined ? { opacity: look.opacity } : REST) : look
  if (s === null) {
    view.setLook(end)
    return
  }
  view.animateLook(end, timingOf(s, options.order, options.delay))
}

/** Cross-fade whatever changes inside the view in this frame (ink, label, icon). */
export function crossfade(target: Ref<MotionView>, ref: StepRef, options: StepOptions = {}): void {
  const view = native(target)
  if (view === null) return
  const s = effectiveStep(ref, isReducedMotion())
  if (s === null) return
  const timing = timingOf(stepOf(s), options.order, options.delay)
  view.crossfade(timing.duration, timing.delay ?? 0)
}
