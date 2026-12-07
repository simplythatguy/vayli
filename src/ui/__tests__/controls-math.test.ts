import { describe, expect, test } from 'bun:test'
import { color, size } from '../../theme/tokens'
import { composite, withAlpha } from '../color'
import { badgeText, meterBarFrame, meterHeights, meterWidth, pressedFill, progressFraction, switchHandle } from '../math'

describe('press state layers (section 9)', () => {
  test('white primary pressed: black 10% over white', () => {
    expect(pressedFill(color.primary, true)).toBe(0xe5e5e5ff) // 0x1a = 10.2%
  })

  test('on the page: white at 10% over nothing', () => {
    expect(pressedFill(undefined, false)).toBe(color.pressedOnPage)
  })

  test('on a raised surface the layer composites to an opaque lighter grey', () => {
    expect(pressedFill(color.raised, false)).toBe(0x323232ff)
  })

  test('composite with a transparent layer keeps the base; withAlpha swaps only alpha', () => {
    expect(composite(color.raised, 0x00000000)).toBe(color.raised)
    expect(withAlpha(color.ink, 0.5)).toBe(0xffffff80)
  })
})

describe('level meter (13.5)', () => {
  test('quiet is five 4 pt dots; full is 28', () => {
    expect(meterHeights(undefined)).toEqual([4, 4, 4, 4, 4])
    expect(meterHeights(1)).toEqual([28, 28, 28, 28, 28])
  })

  test('height = 4 + 24 × level, clamped, per bar', () => {
    expect(meterHeights([0, 0.5, 1, 2, -1])).toEqual([4, 16, 28, 28, 4])
    expect(meterHeights([0.25])).toEqual([10, 4, 4, 4, 4])
    expect(meterHeights([Number.NaN])[0]).toBe(4)
  })

  test('bars are 4 wide with 4 gaps, centred vertically in the 28 box', () => {
    expect(meterWidth()).toBe(36)
    expect(meterBarFrame(0, 4)).toEqual({ x: 0, y: 12, width: 4, height: 4 })
    expect(meterBarFrame(4, 28)).toEqual({ x: 32, y: 0, width: 4, height: 28 })
  })
})

describe('switch (13.12)', () => {
  test('off: 16 outline handle on the left; on: 24 black handle on the right; pressed: 28', () => {
    expect(switchHandle(false, false)).toEqual({ diameter: 16, centerX: 16, fill: color.outline })
    expect(switchHandle(true, false)).toEqual({ diameter: 24, centerX: 36, fill: color.onPrimary })
    expect(switchHandle(true, true).diameter).toBe(28)
    expect(switchHandle(false, true).diameter).toBe(28)
  })

  test('the handle stays inside the track at every size', () => {
    for (const on of [false, true]) {
      for (const pressed of [false, true]) {
        const h = switchHandle(on, pressed)
        expect(h.centerX - h.diameter / 2).toBeGreaterThanOrEqual(0)
        expect(h.centerX + h.diameter / 2).toBeLessThanOrEqual(size.switchTrack.width)
      }
    }
  })
})

describe('badge and progress', () => {
  test('badge hides at zero and caps at 99+', () => {
    expect(badgeText(0)).toBeNull()
    expect(badgeText(-3)).toBeNull()
    expect(badgeText(12)).toBe('12')
    expect(badgeText(99)).toBe('99')
    expect(badgeText(100)).toBe('99+')
  })

  test('progress fraction is clamped and safe for zero totals', () => {
    expect(progressFraction(4, 18)).toBeCloseTo(4 / 18)
    expect(progressFraction(20, 18)).toBe(1)
    expect(progressFraction(1, 0)).toBe(0)
  })
})
