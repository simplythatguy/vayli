import { describe, expect, test } from 'bun:test'
import { colors, size } from '../../theme/tokens'
import { setScheme } from '../../theme/scheme'
import { composite, withAlpha } from '../color'
import { badgeText, meterBarFrame, meterHeights, meterTargets, meterWidth, pressedFill, progressFraction, switchHandle } from '../math'

describe('press state layers (section 9): the content colour at 10%, in both appearances', () => {
  const dark = colors.dark
  const light = colors.light
  test('primary pressed: onPrimary at 10% over the primary (black over white in dark, white over black in light)', () => {
    expect(pressedFill(dark.primary, true, dark)).toBe(0xe5e5e5ff) // 0x1a = 10.2%
    expect(pressedFill(light.primary, true, light)).toBe(0x1a1a1aff)
  })

  test('on the page: ink at 10% over nothing', () => {
    expect(pressedFill(undefined, false, dark)).toBe(0xffffff1a)
    expect(pressedFill(undefined, false, light)).toBe(0x0000001a)
  })

  test('on a raised surface the layer composites to an opaque step away from the page', () => {
    expect(pressedFill(dark.raised, false, dark)).toBe(0x323232ff) // lighter on black
    expect(pressedFill(light.raised, false, light)).toBe(0xd7d7d7ff) // darker on white
  })

  test('without colours given it reads the active appearance at the moment of the press', () => {
    setScheme('light')
    expect(pressedFill(undefined, false)).toBe(light.pressedOnPage)
    setScheme('dark')
    expect(pressedFill(undefined, false)).toBe(dark.pressedOnPage)
  })

  test('composite with a transparent layer keeps the base; withAlpha swaps only alpha', () => {
    expect(composite(dark.raised, 0x00000000)).toBe(dark.raised)
    expect(withAlpha(dark.ink, 0.5)).toBe(0xffffff80)
    expect(withAlpha(light.ink, 0.5)).toBe(0x00000080)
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

  test('each bar is its own band; nobody speaking is five still dots whatever the bands say', () => {
    expect(meterTargets({ bands: [0, 0.5, 1, 0.25, 0], voice: true })).toEqual([4, 16, 28, 10, 4])
    expect(meterTargets({ bands: [0.9, 0.9, 0.9, 0.9, 0.9], voice: false })).toEqual([4, 4, 4, 4, 4])
    expect(meterTargets(undefined)).toEqual([4, 4, 4, 4, 4])
  })

  test('bars are 4 wide with 4 gaps, centred vertically in the 28 box', () => {
    expect(meterWidth()).toBe(36)
    expect(meterBarFrame(0, 4)).toEqual({ x: 0, y: 12, width: 4, height: 4 })
    expect(meterBarFrame(4, 28)).toEqual({ x: 32, y: 0, width: 4, height: 28 })
  })
})

describe('switch (13.12)', () => {
  test('off: 16 outline handle on the left; on: 24 onPrimary handle on the right; pressed: 28', () => {
    for (const c of [colors.dark, colors.light]) {
      expect(switchHandle(false, false, c)).toEqual({ diameter: 16, centerX: 16, fill: c.outline })
      expect(switchHandle(true, false, c)).toEqual({ diameter: 24, centerX: 36, fill: c.onPrimary })
      expect(switchHandle(true, true, c).diameter).toBe(28)
      expect(switchHandle(false, true, c).diameter).toBe(28)
    }
    expect(switchHandle(true, false, colors.dark).fill).toBe(0x000000ff) // a black handle on the white track
    expect(switchHandle(true, false, colors.light).fill).toBe(0xffffffff) // a white handle on the black track
  })

  test('the handle stays inside the track at every size', () => {
    for (const on of [false, true]) {
      for (const pressed of [false, true]) {
        const h = switchHandle(on, pressed, colors.dark)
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
