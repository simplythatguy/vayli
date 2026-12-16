// A chunk's closing mark hangs past its last character into the margin, and never past the screen's edge, at every
// transcript text size and column width (M3: "？" ran past the edge at the 1.35 cap; "……" did at any size).
//
// The ink widths below are measured, not the layout's own constants: Core Text bounding boxes of PingFang SC
// (semibold and regular agree within 0.02 em), right edge of the ink from the start of the mark's em.

import { describe, expect, test } from 'bun:test'
import { chunkLine, space } from '../../theme/tokens'
import { hangRoom, markReach, marksHang } from '../transcript/layout'

const INK_RIGHT_EM: Record<string, number> = { '？': 0.485, '！': 0.33, '。': 0.394, '，': 0.294, '、': 0.39, '；': 0.35, '：': 0.34, '”': 0.483, '…': 0.92 }
const ADVANCE_EM: Record<string, number> = { '？': 1, '！': 1, '。': 1, '，': 1, '、': 1, '；': 1, '：': 1, '”': 0.63, '…': 1 }
const RUNS = ['？', '！', '。', '，', '、', '；', '：', '…', '……', '？”', '。”', '！？']

/** How far the run's ink really reaches past its character. */
function realReach(run: string, size: number): number {
  const chars = [...run]
  const last = chars.pop()!
  return chars.reduce((sum, ch) => sum + ADVANCE_EM[ch]! * size, 0) + INK_RIGHT_EM[last]! * size
}

/** Where the last character's box ends when `count` characters wrap in `width` (pure Han: one em each). */
function lastEnd(count: number, width: number, size: number, ridingRun: string): number {
  const perRow = Math.max(1, Math.floor((width + 0.001) / size))
  const riding = [...ridingRun].reduce((sum, ch) => sum + ADVANCE_EM[ch]! * size, 0)
  // The riding run widens the last box: it wraps with its character if the row cannot hold both.
  const onRow = count % perRow === 0 ? perRow : count % perRow
  const end = onRow * size + riding
  return end <= width + 0.001 ? end : size + riding
}

const SCALES = Array.from({ length: 54 }, (_, i) => Math.round((0.82 + i * 0.01) * 100) / 100)

describe('a hanging mark stays on the screen', () => {
  test('every size from 0.82 to 1.35, every column 280–420, every closing run, every row length', () => {
    let checked = 0
    for (const scale of SCALES) {
      for (const role of ['lead', 'secondary'] as const) {
        const size = Math.round(chunkLine[role].zh.size * scale)
        const room = hangRoom(size)
        for (let column = 280; column <= 420; column += 1) {
          for (const run of RUNS) {
            const hangs = marksHang(run, size)
            for (let count = 1; count <= 24; count++) {
              const end = lastEnd(count, column - room, size, hangs ? '' : run)
              const inkRight = hangs ? end + realReach(run, size) : end
              // The screen's edge is the column's end plus the margin.
              expect(inkRight).toBeLessThanOrEqual(column + space.margin + 0.5)
              checked++
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(400_000)
  })

  test('the room is the same for every mark at a size, so a mark arriving never changes where a row breaks', () => {
    expect(hangRoom(34)).toBe(0) // the lead's own size: the full measure
    expect(hangRoom(24)).toBe(0)
    expect(hangRoom(46)).toBe(3) // 1.35 × 34: ？ reaches 22.3 pt
    for (const scale of SCALES) expect(hangRoom(Math.round(34 * scale))).toBeLessThanOrEqual(3)
  })

  test('single marks hang at every transcript size; ellipses and two-mark runs ride in their character’s box', () => {
    // The smallest Chinese line is the said line at 0.82: 20 pt, where one ellipsis (19 pt of ink) still fits the margin.
    expect(marksHang('…', 20)).toBe(true)
    for (const size of [24, 28, 34, 41, 46]) {
      for (const mark of ['？', '！', '。', '，', '、', '；', '：', '”']) expect(marksHang(mark, size)).toBe(true)
      for (const run of ['…', '……', '？”', '。”', '！？']) expect(marksHang(run, size)).toBe(false)
    }
    expect(marksHang('', 34)).toBe(false)
  })

  test('the layout never estimates a mark narrower than its ink', () => {
    for (const run of RUNS) for (const size of [24, 34, 46]) expect(markReach(run, size)).toBeGreaterThanOrEqual(realReach(run, size) - 0.01)
  })
})
