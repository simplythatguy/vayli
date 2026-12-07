import { describe, expect, test } from 'bun:test'
import {
  chunkSamples, frameChunks, level, mixStereo, resampleLinear, routeToStereo,
} from '../../../src/live/pcm'

describe('PCM framing', () => {
  test('40 ms at 16 kHz is 640 samples; 100 ms is 1600', () => {
    expect(chunkSamples(40, 16_000)).toBe(640)
    expect(chunkSamples(100, 16_000)).toBe(1600)
  })
  test('chunks are fixed size and the remainder is kept', () => {
    const { chunks, rest } = frameChunks(new Int16Array(1500).map((_, i) => i), 640)
    expect(chunks.map((c) => c.length)).toEqual([640, 640])
    expect(chunks[1]![0]).toBe(640)
    expect(rest.length).toBe(220)
  })
})

describe('resampling', () => {
  test('48 kHz to 16 kHz keeps length ratio and a low tone', () => {
    const input = new Int16Array(48_000).map((_, i) => Math.round(10_000 * Math.sin((2 * Math.PI * 200 * i) / 48_000)))
    const output = resampleLinear(input, 48_000, 16_000)
    expect(output.length).toBe(16_000)
    expect(output[20]).toBeCloseTo(10_000 * Math.sin((2 * Math.PI * 200 * 20) / 16_000), -2)
  })
})

describe('levels', () => {
  test('silence is 0, full scale near 1', () => {
    expect(level(new Int16Array(160))).toBe(0)
    expect(level(new Int16Array(160).fill(32767))).toBeCloseTo(1, 3)
  })
})

describe('stereo routing and mixing', () => {
  test('owner on the left, other language on the right, summed and clamped', () => {
    const en = routeToStereo(new Int16Array([16384, 16384]), 'left', 1, false)
    const zh = routeToStereo(new Int16Array([16384, -32768]), 'right', 1, false)
    expect([...en]).toEqual([0.5, 0, 0.5, 0])
    expect([...mixStereo(en, zh)]).toEqual([0.5, 0.5, 0.5, -1])
  })
  test('both ears duplicates with gain', () => {
    expect([...routeToStereo(new Int16Array([16384]), 'right', 0.5, true)]).toEqual([0.25, 0.25])
  })
})
