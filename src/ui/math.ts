// Pure helpers for the controls. No native imports, so `bun test` runs them.

import { color, size } from '../theme/tokens'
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
export function switchHandle(on: boolean, pressed: boolean): { diameter: number; centerX: number; fill: number } {
  const { width, height } = size.switchTrack
  const diameter = pressed ? size.switchHandle.pressed : on ? size.switchHandle.on : size.switchHandle.off
  // The handle centre sits half a track-height in from each end.
  const centerX = on ? width - height / 2 : height / 2
  return { diameter, centerX, fill: on ? color.onPrimary : color.outline }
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
 * The pressed fill of a control (section 9: content colour at 10%). A light fill (the white primary,
 * the destructive pill) darkens with black; anything on the page or a raised surface lightens with white.
 */
export function pressedFill(rest: number | undefined, lightFill: boolean): number {
  return composite(rest ?? transparent, lightFill ? color.pressedOnPrimary : color.pressedOnPage)
}
