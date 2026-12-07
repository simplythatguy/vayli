// The motion language's rules that can be checked without a device (docs/MOTION.md).

import { describe, expect, test } from 'bun:test'
import { choreo, ease, motion, type ChoreoName } from '../../theme/tokens'
import { countAt, curveAt, entranceOf, reducedStep, timeToLegible } from '../motion/timing'
import { LAB_PARAGRAPH, LAB_TURNS, TurnStream } from '../labStream'

describe('motion tokens', () => {
  test('no curve overshoots: every Bézier stays within 0–1 and never runs backwards', () => {
    for (const [name, [, y1, , y2]] of Object.entries(ease)) {
      expect([name, y1 >= 0 && y1 <= 1 && y2 >= 0 && y2 <= 1]).toEqual([name, true])
      let previous = 0
      for (let x = 0; x <= 1; x += 0.01) {
        const y = curveAt(name as keyof typeof ease, x)
        expect(y).toBeGreaterThanOrEqual(previous - 1e-9)
        expect(y).toBeLessThanOrEqual(1 + 1e-9)
        previous = y
      }
    }
  })

  test('every spring is critically damped (no bounce anywhere)', () => {
    for (const value of Object.values(motion)) {
      if (typeof value === 'object' && 'dampingRatio' in value) expect(value.dampingRatio).toBe(1)
    }
  })

  test('caption text is legible within 50 ms of arriving, and resolves fully within 200 ms', () => {
    expect(timeToLegible('caption')).toBeLessThanOrEqual(0.05)
    expect(timeToLegible('translation')).toBeLessThanOrEqual(0.05)
    expect(choreo.caption.duration).toBeLessThanOrEqual(0.2)
    expect(choreo.caption.delay ?? 0).toBe(0)
    // Words never move: no translation or scale on live text.
    for (const name of ['caption', 'translation', 'revise'] as ChoreoName[]) {
      const look = choreo[name].look
      expect([look.translateX, look.translateY, look.scale]).toEqual([undefined, undefined, undefined])
    }
  })

  test('nothing scales in from nothing: any start scale is within 3% of rest', () => {
    for (const step of Object.values(choreo)) {
      if (step.look.scale !== undefined) expect(Math.abs(1 - step.look.scale)).toBeLessThanOrEqual(0.03 + 1e-9)
    }
  })
})

describe('Reduce Motion', () => {
  test('live text, drawn lines and counting become instant', () => {
    for (const name of ['caption', 'translation', 'revise', 'pitch', 'underline', 'trace', 'count'] as ChoreoName[]) {
      expect(reducedStep(name)).toBeNull()
      expect(entranceOf(name, 0, 0, true)).toBeUndefined()
    }
  })

  test('everything else keeps its meaning as an opacity change of at most 200 ms, with no blur or movement', () => {
    for (const name of Object.keys(choreo) as ChoreoName[]) {
      const s = reducedStep(name)
      if (s === null) continue
      expect(s.duration).toBeLessThanOrEqual(0.2)
      expect(Object.keys(s.look).every((k) => k === 'opacity')).toBe(true)
    }
  })
})

describe('count and stream', () => {
  test('counting ends on the exact value and never passes it', () => {
    let previous = 0
    for (let x = 0; x <= 1.0001; x += 0.05) {
      const n = countAt(0, 14, x)
      expect(n).toBeGreaterThanOrEqual(previous)
      expect(n).toBeLessThanOrEqual(14)
      previous = n
    }
    expect(countAt(0, 14, 1)).toBe(14)
  })

  test('the lab stream keeps earlier word objects when a later word arrives (the hot path relies on it)', () => {
    for (const turn of [...LAB_TURNS, LAB_PARAGRAPH]) {
      const stream = new TurnStream('t', turn, 0)
      let previous = stream.line().words
      while (!stream.done) {
        stream.step()
        const words = stream.line().words
        // Words two or more behind the newest are final and, once final, never replaced.
        for (let i = 0; i < previous.length - 3; i++) {
          if (!previous[i]!.isPartial) expect(words[i]).toBe(previous[i]!)
        }
        previous = words
      }
      expect(stream.line().words.every((w) => !w.isPartial)).toBe(true)
      expect(stream.line().endedAt).toBeDefined()
    }
  })
})
