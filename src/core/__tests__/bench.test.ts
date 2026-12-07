import { describe, expect, test } from 'bun:test'
import { Segmenter, loadDictionary } from '../index'
import { DEV, TEST } from './fixtures/household-sentences'
import { createTestCore, nowMs, report } from './helpers'

// A 30-character household sentence.
const SENTENCE = '我们今天晚上七点半一起去超市买菜，然后回家一起包饺子吃好不好'

function median(values: number[]): number {
  const sorted = values.slice().sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]!
}

describe('hot path cost', () => {
  test('splitting a 30-character sentence', () => {
    const segmenter = new Segmenter(loadDictionary())
    for (let i = 0; i < 200; i++) segmenter.segment(SENTENCE)
    const samples: number[] = []
    for (let round = 0; round < 20; round++) {
      const start = nowMs()
      for (let i = 0; i < 100; i++) segmenter.segment(SENTENCE)
      samples.push((nowMs() - start) / 100)
    }
    const perSplit = median(samples)
    const all = [...DEV, ...TEST].map((line) => line.split(' ').join(''))
    const chars = all.reduce((sum, text) => sum + text.length, 0)
    const start = nowMs()
    for (let round = 0; round < 20; round++) for (const text of all) segmenter.segment(text)
    const charsPerMs = (chars * 20) / (nowMs() - start)
    report(`split ${SENTENCE.length}-char sentence: median ${(perSplit * 1000).toFixed(1)} µs; ${Math.round(charsPerMs * 1000).toLocaleString()} chars/s over the sentence set`)
    expect(perSplit).toBeLessThan(1)
  })

  test('per caption update: incremental split + state, pinyin and gloss for every word', () => {
    const { core } = createTestCore()
    core.seedFromHsk()
    // Warm up caches the way a running app would be.
    for (let i = 0; i < 50; i++) {
      const line = core.createLiveLine()
      for (let end = 1; end <= SENTENCE.length; end++) line.update(SENTENCE.slice(0, end))
      line.dispose()
    }
    const perUpdate: number[] = []
    const fullLine: number[] = []
    for (let round = 0; round < 50; round++) {
      const line = core.createLiveLine()
      for (let end = 1; end <= SENTENCE.length; end++) {
        const text = SENTENCE.slice(0, end)
        const start = nowMs()
        line.update(text)
        perUpdate.push(nowMs() - start)
      }
      // A revision of the last two characters of the full sentence.
      line.update(SENTENCE.slice(0, -2) + '那个')
      const start = nowMs()
      line.update(SENTENCE)
      fullLine.push(nowMs() - start)
      line.dispose()
    }
    const sorted = perUpdate.slice().sort((a, b) => a - b)
    const p99 = sorted[Math.floor(sorted.length * 0.99)]!
    report(
      `caption update (≤30 chars): median ${(median(perUpdate) * 1000).toFixed(1)} µs, p99 ${(p99 * 1000).toFixed(1)} µs; revising the tail of the full 30-char line: median ${(median(fullLine) * 1000).toFixed(1)} µs`,
    )
    expect(median(fullLine)).toBeLessThan(1)
    expect(p99).toBeLessThan(1)
  })

  test('per update with the English streaming alongside and practising words (chunks, alignment, dots)', () => {
    const { core } = createTestCore()
    core.seedFromHsk()
    core.practise('超市')
    core.practise('饺子')
    const english = "Tonight at seven thirty let's go to the supermarket together to buy groceries, then come home and make dumplings together, OK?"
    const perUpdate: number[] = []
    for (let round = 0; round < 60; round++) {
      const line = core.createLiveLine()
      for (let end = 1; end <= SENTENCE.length; end++) {
        const start = nowMs()
        line.update(SENTENCE.slice(0, end))
        line.updateEnglish(english.slice(0, Math.max(0, Math.round((english.length * (end - 4)) / SENTENCE.length))))
        if (round >= 10) perUpdate.push(nowMs() - start)
      }
      line.dispose()
    }
    const sorted = perUpdate.slice().sort((a, b) => a - b)
    const p99 = sorted[Math.floor(sorted.length * 0.99)]!
    report(`caption update + English update with chunks and dots (≤30 chars): median ${(median(perUpdate) * 1000).toFixed(1)} µs, p99 ${(p99 * 1000).toFixed(1)} µs`)
    expect(p99).toBeLessThan(1)
  })
})
