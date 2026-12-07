import { describe, expect, test } from 'bun:test'
import { applyHskLevel, hskCounts } from '../hsk'
import { at, createHistoryFixture } from '../../history/__tests__/helpers'

describe('Words you know: HSK seeding through the core', () => {
  test('counts grow by level', () => {
    const { core } = createHistoryFixture()
    const counts = hskCounts(core)
    expect(counts).toHaveLength(6)
    for (let i = 1; i < 6; i++) expect(counts[i]!).toBeGreaterThan(counts[i - 1]!)
  })

  test('raising seeds Known; lowering undoes only the seed, never what the owner marked', () => {
    const f = createHistoryFixture()
    // 朋友 is an HSK 1 word. The owner hears it and long-presses it Known.
    f.log('1', at(0, 9, 0), 'S1', '朋友', 'Friend')
    f.core.markKnown('朋友')
    // 你好 (HSK 1) was never heard; the owner marked it Known by hand.
    f.core.markKnown('你好')
    expect(f.core.getState('谢谢')).toBe('new')
    expect(applyHskLevel(f.core, 0, 2)).toBeGreaterThan(100)
    expect(f.core.getState('谢谢')).toBe('known')
    applyHskLevel(f.core, 2, 0)
    expect(f.core.getState('谢谢')).toBe('new')
    expect(f.core.getState('朋友')).toBe('known')
    expect(f.core.getState('你好')).toBe('known')
  })
})
