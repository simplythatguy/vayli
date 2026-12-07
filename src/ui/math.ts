// Pure helpers for the controls. No native imports, so `bun test` runs them.

import { size, type Colors } from '../theme/tokens'
import { colorsOf, currentScheme } from '../theme/scheme'
import { composite, transparent } from './color'

/** Level meter (13.5): bar heights 4 + 24 × level, clamped, one per bar. Missing levels count as quiet. */
export function meterHeights(levels: readonly number[] | number | undefined): number[] {
  const { bars, min, max } = size.meter
  const heights = new Array<number>(bars)
  for (let i = 0; i < bars; i++) {
    const raw = typeof levels === 'number' ? levels : levels?.[i] ?? 0
    const level = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0
    heights[i] = min + (max - min) * level
  }
  return heights
}

/**
 * What the meter shows (the engine's meter feed, docs/live-engine.md §4g): five band levels 0–1, left to right, and
 * whether someone is speaking. The engine shapes the levels (fast attack, slower release, gated by voice).
 */
export interface MeterFrame {
  readonly bands: readonly number[]
  readonly voice: boolean
}

/** Bar heights for a meter frame: each bar its own band; nobody speaking is five still dots. */
export function meterTargets(frame: MeterFrame | undefined): number[] {
  return meterHeights(frame === undefined || !frame.voice ? undefined : frame.bands)
}

/** Frame of bar `index` with `height`, centred vertically in a box `size.meter.max` tall. */
export function meterBarFrame(index: number, height: number): { x: number; y: number; width: number; height: number } {
  const { width, gap, max } = size.meter
  return { x: index * (width + gap), y: (max - height) / 2, width, height }
}

/** Width of the meter's box: 5 bars and 4 gaps. */
export function meterWidth(): number {
  const { bars, width, gap } = size.meter
  return bars * width + (bars - 1) * gap
}

/** Switch handle (13.12): diameter, centre x within the track, and fill. */
export function switchHandle(on: boolean, pressed: boolean, c: Colors): { diameter: number; centerX: number; fill: number } {
  const { width, height } = size.switchTrack
  const diameter = pressed ? size.switchHandle.pressed : on ? size.switchHandle.on : size.switchHandle.off
  // The handle centre sits half a track-height in from each end.
  const centerX = on ? width - height / 2 : height / 2
  return { diameter, centerX, fill: on ? c.onPrimary : c.outline }
}

/** Badge (13.16): text to show, or null to hide (zero or less). */
export function badgeText(count: number): string | null {
  if (!(count > 0)) return null
  return count > 99 ? '99+' : String(Math.floor(count))
}

/** Progress (13.15): fraction 0–1 of `done` over `total`. */
export function progressFraction(done: number, total: number): number {
  if (!(total > 0)) return 0
  return Math.min(1, Math.max(0, done / total))
}

/**
 * The pressed fill of a control (section 9: the content colour at 10%). On the primary fill (and the destructive
 * pill) the layer is `onPrimary` at 10%; on the page or a raised surface it is `ink` at 10%. Gesture callbacks call
 * this at the moment of the touch, so it reads the appearance then.
 */
export function pressedFill(rest: number | undefined, onPrimary: boolean, c: Colors = colorsOf(currentScheme())): number {
  return composite(rest ?? transparent, onPrimary ? c.pressedOnPrimary : c.pressedOnPage)
}
