import { expect, test } from 'bun:test'
import { ADAPTIVE_JITTER as DEFAULT_JITTER, DEFAULT_JITTER as SHIPPED, decideChunk, fixedJitter, initialJitterState, stretchRate } from '../../../src/live/playback'

// The same vectors are asserted for the Swift and Kotlin JitterBuffer.
test('speech after an empty queue waits the cushion; a hole mid-speech grows it', () => {
  const state = initialJitterState(DEFAULT_JITTER)
  expect(decideChunk(state, DEFAULT_JITTER, 0, true, 5000)).toEqual({ action: 'play', leadingMs: 120, rate: 1, underrun: false })
  expect(decideChunk(state, DEFAULT_JITTER, 100, true, 0)).toEqual({ action: 'play', leadingMs: 0, rate: 1, underrun: false })
  expect(decideChunk(state, DEFAULT_JITTER, 0, true, 150)).toEqual({ action: 'play', leadingMs: 200, rate: 1, underrun: true })
  expect(state.cushionMs).toBe(200)
})

test('a long pause by the interpreter is an underrun but does not grow the cushion', () => {
  const state = initialJitterState(DEFAULT_JITTER)
  decideChunk(state, DEFAULT_JITTER, 0, true, 5000)
  const decision = decideChunk(state, DEFAULT_JITTER, 0, true, 900)
  expect(decision).toEqual({ action: 'play', leadingMs: 120, rate: 1, underrun: true })
  expect(state.cushionMs).toBe(120)
})

test('a new turn after 2 s of silence is not an underrun', () => {
  const state = initialJitterState(DEFAULT_JITTER)
  decideChunk(state, DEFAULT_JITTER, 0, true, 5000)
  expect(decideChunk(state, DEFAULT_JITTER, 0, true, 2500)).toEqual({ action: 'play', leadingMs: 120, rate: 1, underrun: false })
})

test('steady speech shrinks the cushion back toward the minimum', () => {
  const state = { cushionMs: 200, steadyChunks: 0, lastVoiced: true }
  for (let index = 0; index < 32; index++) decideChunk(state, DEFAULT_JITTER, 300, true, 0)
  expect(state.cushionMs).toBe(190)
})

test('silence is dropped only beyond cushion + 100 ms; backlog beyond the cushion is stretched', () => {
  const settings = fixedJitter(150)
  const state = initialJitterState(settings)
  expect(decideChunk(state, settings, 240, false, 0)).toEqual({ action: 'play', leadingMs: 0, rate: 1, underrun: false })
  expect(decideChunk(state, settings, 260, false, 0)).toEqual({ action: 'drop' })
  expect(decideChunk(state, settings, 150 + 1050, true, 0)).toMatchObject({ action: 'play', rate: 1.15 })
  expect(stretchRate(600)).toBe(1)
  expect(stretchRate(2000)).toBe(1.25)
})

test('shipped setting is a fixed 400 ms cushion', () => {
  const state = initialJitterState(SHIPPED)
  expect(decideChunk(state, SHIPPED, 0, true, 5000)).toEqual({ action: 'play', leadingMs: 400, rate: 1, underrun: false })
  expect(decideChunk(state, SHIPPED, 0, true, 100)).toEqual({ action: 'play', leadingMs: 400, rate: 1, underrun: true })
  expect(state.cushionMs).toBe(400)
})
