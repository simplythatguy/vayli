// Motion helpers for the tokens in DESIGN-SYSTEM.md section 10. Every animation in the kit goes through
// these, so Reduce Motion is honoured in one place:
// - spatial springs (position, scale, size, radius) become an instant change; the caller may add a fade
// - effects (opacity, colour) keep animating, as `defaultEffects` at most
// Transcript text never animates (principle 9); nothing here is used on the caption path.

import { AnimationCurve, type ViewSpec } from 'nitro-ui-renderer'
import { motion } from '../theme/tokens'
import { isReducedMotion } from './settings'

export interface SpringToken {
  readonly duration: number
  readonly dampingRatio: number
}

export interface CurveToken {
  readonly duration: number
  readonly curve: 'linear' | 'easeIn' | 'easeOut' | 'easeInOut'
}

const curves = {
  linear: AnimationCurve.Linear,
  easeIn: AnimationCurve.EaseIn,
  easeOut: AnimationCurve.EaseOut,
  easeInOut: AnimationCurve.EaseInOut,
} as const

/** Spatial motion: moves, scales, resizes, re-rounds. Instant under Reduce Motion. */
export function animateSpatial(view: ViewSpec, token: SpringToken, changes: () => void): void {
  if (isReducedMotion()) {
    changes()
    return
  }
  view.animateSpring(token.duration, token.dampingRatio, changes).startAnimation()
}

/** Effects: opacity and colour. Under Reduce Motion they still animate, capped at `defaultEffects`. */
export function animateEffect(view: ViewSpec, token: SpringToken, changes: () => void): void {
  const t = isReducedMotion() && token.duration > motion.defaultEffects.duration ? motion.defaultEffects : token
  view.animateSpring(t.duration, t.dampingRatio, changes).startAnimation()
}

/** Timed curve (the press token). Instant under Reduce Motion. */
export function animateCurve(view: ViewSpec, token: CurveToken, changes: () => void): void {
  if (isReducedMotion()) {
    changes()
    return
  }
  view.animate(token.duration, curves[token.curve], changes).startAnimation()
}

/** Duration in ms a spring token takes, for scheduling the end of an exit (unmount after close). */
export function exitMs(token: SpringToken): number {
  const t = isReducedMotion() && token.duration > motion.defaultEffects.duration ? motion.defaultEffects : token
  return Math.round(t.duration * 1000)
}
