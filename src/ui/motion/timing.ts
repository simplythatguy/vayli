// Pure motion math: turns the choreography tokens into what the native motion view takes, applies the
// Reduce Motion form, and evaluates curves for the few values JavaScript drives (counting numbers).
// No native imports, so `bun test` runs it. docs/MOTION.md is the spec.

import { choreo, ease, type ChoreoName, type EaseName, type LookToken, type StepToken } from '../../theme/tokens'

/** Structurally the native `MotionLook`. */
export interface Look {
  opacity?: number
  blur?: number
  translateX?: number
  translateY?: number
  scale?: number
  reveal?: number
}

/** Structurally the native `MotionTiming`. */
export interface Timing {
  duration: number
  delay?: number
  curve: number[]
}

/** Structurally the native `MotionEntrance`. */
export interface Entrance {
  from: Look
  timing: Timing
}

export type StepRef = ChoreoName | StepToken

export const REST: Look = {}

const CURVES = Object.fromEntries(Object.entries(ease).map(([k, v]) => [k, [...v]])) as Record<EaseName, number[]>

export function stepOf(ref: StepRef): StepToken {
  return typeof ref === 'string' ? choreo[ref] : ref
}

/**
 * Steps that carry no meaning beyond "this just arrived" and would only add motion: under Reduce Motion
 * they are instant. Live text appears whole on its first frame; drawn lines appear drawn.
 */
const INSTANT_WHEN_REDUCED: ReadonlySet<ChoreoName> = new Set<ChoreoName>([
  'caption',
  'translation',
  'revise',
  'pitch',
  'underline',
  'trace',
  'count',
])

/** The longest any step lasts under Reduce Motion. */
export const REDUCED_MAX_DURATION = 0.2

/**
 * The Reduce Motion form of a step: opacity only (no blur, movement, scale or wipe), at most 200 ms,
 * on the `settle` curve. `null` means the change happens at once.
 */
export function reducedStep(ref: StepRef): StepToken | null {
  if (typeof ref === 'string' && INSTANT_WHEN_REDUCED.has(ref)) return null
  const s = stepOf(ref)
  const look: LookToken = s.look.opacity !== undefined && s.look.opacity < 1 ? { opacity: s.look.opacity } : {}
  // A step whose only change was blur, movement or a wipe keeps nothing to animate: make it instant,
  // unless it is a cross-fade (empty look), which is colour, not motion.
  const wasCrossfade = Object.keys(s.look).length === 0
  if (!wasCrossfade && look.opacity === undefined) return null
  return { look, duration: Math.min(s.duration, REDUCED_MAX_DURATION), ease: 'settle', delay: 0, stagger: 0 }
}

/** The step to run now: the full one, or its Reduce Motion form (`null`: instant). */
export function effectiveStep(ref: StepRef, reduced: boolean): StepToken | null {
  return reduced ? reducedStep(ref) : stepOf(ref)
}

export function lookOf(token: LookToken): Look {
  const look: Look = {}
  if (token.opacity !== undefined) look.opacity = token.opacity
  if (token.blur !== undefined) look.blur = token.blur
  if (token.translateX !== undefined) look.translateX = token.translateX
  if (token.translateY !== undefined) look.translateY = token.translateY
  if (token.scale !== undefined) look.scale = token.scale
  if (token.reveal !== undefined) look.reveal = token.reveal
  return look
}

/** Timing of the `order`-th item of a step (0 = first), plus any extra delay in seconds. */
export function timingOf(s: StepToken, order = 0, extraDelay = 0): Timing {
  return {
    duration: s.duration,
    delay: (s.delay ?? 0) + order * (s.stagger ?? 0) + extraDelay,
    curve: CURVES[s.ease],
  }
}

const entranceCache = new Map<string, Entrance | undefined>()

/**
 * The entrance a motion view plays when it first appears, or `undefined` for none. Named steps are cached,
 * so the same object is handed to every word of a caption stream (no per-word allocation).
 */
export function entranceOf(ref: StepRef, order = 0, extraDelay = 0, reduced = false): Entrance | undefined {
  const key = typeof ref === 'string' ? `${ref}|${order}|${extraDelay}|${reduced ? 1 : 0}` : undefined
  if (key !== undefined && entranceCache.has(key)) return entranceCache.get(key)
  const s = effectiveStep(ref, reduced)
  const entrance = s === null ? undefined : { from: lookOf(s.look), timing: timingOf(s, order, extraDelay) }
  if (key !== undefined) entranceCache.set(key, entrance)
  return entrance
}

// ---------------------------------------------------------------------------------------------
// Curves evaluated in JavaScript (counting numbers). Same Bézier as Core Animation.

function bezier(a1: number, a2: number, t: number): number {
  // 1-D cubic Bézier with end points 0 and 1.
  const u = 1 - t
  return 3 * u * u * t * a1 + 3 * u * t * t * a2 + t * t * t
}

/** Progress (0–1) of a curve at time fraction `x` (0–1). Solves x(t) = x by bisection. */
export function curveAt(name: EaseName, x: number): number {
  if (x <= 0) return 0
  if (x >= 1) return 1
  const [x1, y1, x2, y2] = ease[name]
  let lo = 0
  let hi = 1
  let t = x
  for (let i = 0; i < 24; i++) {
    t = (lo + hi) / 2
    if (bezier(x1, x2, t) < x) lo = t
    else hi = t
  }
  return bezier(y1, y2, t)
}

/** The number shown at time fraction `x` of a count from `from` to `to` (whole numbers only). */
export function countAt(from: number, to: number, x: number, curve: EaseName = 'resolve'): number {
  return Math.round(from + (to - from) * curveAt(curve, x))
}

/** The earliest time (seconds) at which a resolve from `blur`/`opacity` is legible: blur ≤ 1.5, opacity ≥ 0.75. */
export function timeToLegible(ref: StepRef, blurLimit = 1.5, opacityLimit = 0.75): number {
  const s = stepOf(ref)
  const blur = s.look.blur ?? 0
  const opacity = s.look.opacity ?? 1
  for (let ms = 0; ms <= s.duration * 1000; ms += 1) {
    const p = curveAt(s.ease, ms / (s.duration * 1000))
    if (blur * (1 - p) <= blurLimit && opacity + (1 - opacity) * p >= opacityLimit) return (s.delay ?? 0) + ms / 1000
  }
  return (s.delay ?? 0) + s.duration
}
