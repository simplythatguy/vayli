import { describe, expect, test } from 'bun:test'
import { seamsIn } from './seam'

const W = 600
const H = 120

/** A line of "glyphs" (40 px blocks 10 px apart) across rows 40–80, ink 220 on 0, blurred by `blurOf(row)`. */
function picture(blurOf: (y: number) => number): Uint8Array {
  const px = new Uint8Array(W * H)
  for (let y = 40; y < 80; y++) {
    const blur = blurOf(y)
    for (let x = 0; x < W; x++) {
      const inGlyph = x >= 20 && x < 580 && (x - 20) % 50 < 40
      // A blurred glyph spreads its ink evenly over its own box and the gap beside it.
      px[y * W + x] = blur === 0 ? (inGlyph ? 220 : 0) : x >= 20 && x < 580 ? Math.round(220 * (40 / 50)) : 0
    }
  }
  return px
}

describe('seam', () => {
  test('a step from blurred to sharp across a line of text is a seam', () => {
    const px = picture((y) => (y < 60 ? 1 : 0))
    const found = seamsIn(px, W, H, 0, H, 150, 6)
    expect(found.map((s) => s.y)).toContain(59)
  })

  test('glyph edges alone are not a seam: the gaps between characters break the run', () => {
    const px = picture(() => 0)
    expect(seamsIn(px, W, H, 0, H, 150, 6)).toEqual([])
  })
})
