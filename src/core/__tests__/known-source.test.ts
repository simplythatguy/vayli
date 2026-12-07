import { describe, expect, test } from 'bun:test'
import { createMemoryStorage } from '../index'
import { createTestCore } from './helpers'

describe('where "known" came from', () => {
  test('HSK seeding and the owner are told apart', () => {
    const { core } = createTestCore()
    core.seedFromHsk({ levels: [1, 2] })
    expect(core.describeWord('牛奶').knownSource).toBe('hsk')
    expect(core.getState('牛奶')).toBe('known')
    core.markKnown('冰箱')
    expect(core.describeWord('冰箱').knownSource).toBe('owner')
    // The owner confirming a seeded word makes it theirs.
    core.markKnown('手机')
    expect(core.describeWord('手机').knownSource).toBe('owner')
    expect(core.describeWord('饺子').knownSource).toBeNull()
  })

  test('known from review is reported as such', () => {
    const { core, clock } = createTestCore()
    core.practise('饺子')
    let card = core.dueCards().find((c) => c.text === '饺子' && c.direction === 'listen')!
    for (let i = 0; i < 8 && core.getState('饺子') !== 'known'; i++) {
      clock.now = Math.max(clock.now, card.due)
      card = core.review(card.id, 4)
    }
    expect(core.getState('饺子')).toBe('known')
    expect(core.describeWord('饺子').knownSource).toBe('review')
  })

  test('lowering the HSK level un-marks only seeded words of the dropped levels', () => {
    const { core, clock } = createTestCore()
    core.seedFromHsk({ levels: [1, 2] })
    core.markKnown('手机') // HSK 2, confirmed by the owner
    for (const id of ['a', 'b', 'c']) core.finalizeUtterance({ id, time: clock.now, speaker: 'S1', language: 'zh', text: '我想喝牛奶' }) // 牛奶: HSK 2, heard 3 times
    const removed = core.unseedFromHsk({ levels: [2] })
    expect(removed).toBeGreaterThan(50)
    expect(core.getState('旅游')).toBe('new')
    expect(core.describeWord('旅游').knownSource).toBeNull()
    expect(core.getState('牛奶')).toBe('heard') // its own history remains
    expect(core.getState('手机')).toBe('known')
    expect(core.describeWord('手机').knownSource).toBe('owner')
    expect(core.getState('我')).toBe('known') // HSK 1 stays
    // Raising the level again seeds them again.
    expect(core.seedFromHsk({ levels: [1, 2] })).toBeGreaterThan(50)
    expect(core.getState('旅游')).toBe('known')
  })

  test('words seeded as heard are un-seeded too', () => {
    const { core } = createTestCore()
    core.seedFromHsk({ levels: [2], as: 'heard' })
    expect(core.getState('旅游')).toBe('heard')
    core.unseedFromHsk({ levels: [2] })
    expect(core.getState('旅游')).toBe('new')
  })

  test('records seeded by an earlier build (no source stored) count as seeded when they have no other history', () => {
    const storage = createMemoryStorage([
      ['k/w/旅游', JSON.stringify({ h: 0, f: null, l: null, p: 0, k: 1, sh: 0, r: 0 })],
      ['k/w/介绍', JSON.stringify({ h: 2, f: 1, l: 2, p: 0, k: 1, sh: 0, r: 0 })],
    ])
    const { core } = createTestCore({ storage })
    expect(core.describeWord('旅游').knownSource).toBe('hsk')
    expect(core.describeWord('介绍').knownSource).toBe('owner')
    core.unseedFromHsk({ levels: [2] })
    expect(core.getState('旅游')).toBe('new')
    expect(core.getState('介绍')).toBe('known')
  })
})
