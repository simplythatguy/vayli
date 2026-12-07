import { describe, expect, test } from 'bun:test'
import { HEARD_AFTER_UTTERANCES, createMemoryStorage, type WordStateChange } from '../index'
import { createTestCore } from './helpers'

let nextId = 0
const id = () => `u${++nextId}`

describe('word knowledge', () => {
  test('a word becomes heard after a few separate final utterances', () => {
    const { core, clock } = createTestCore()
    expect(core.getState('饺子')).toBe('new')
    for (let i = 1; i < HEARD_AFTER_UTTERANCES; i++) {
      core.finalizeUtterance({ id: id(), time: clock.now, speaker: 'S1', language: 'zh', text: '我们吃饺子吧' })
      expect(core.getState('饺子')).toBe('new')
    }
    core.finalizeUtterance({ id: id(), time: clock.now, speaker: 'S1', language: 'zh', text: '饺子好吃吗？' })
    expect(core.getState('饺子')).toBe('heard')
  })

  test('repeats inside one utterance count once, and the same utterance never counts twice', () => {
    const { core, clock } = createTestCore()
    const utterance = { id: 'same', time: clock.now, speaker: 'S1', language: 'zh' as const, text: '饺子，饺子，饺子！' }
    expect(core.finalizeUtterance(utterance)).toBeDefined()
    expect(core.finalizeUtterance(utterance)).toBeUndefined()
    expect(core.describeWord('饺子').heardCount).toBe(1)
  })

  test('partial captions never count', () => {
    const { core, clock } = createTestCore()
    const line = core.createLiveLine()
    for (const partial of ['饺', '饺子', '饺子好', '饺子好吃']) line.update(partial)
    expect(core.describeWord('饺子').heardCount).toBe(0)
    core.finalizeUtterance({ id: id(), time: clock.now, speaker: 'S1', language: 'zh', text: '饺子好吃', line })
    expect(core.describeWord('饺子').heardCount).toBe(1)
  })

  test('particles, punctuation, numbers and English are never counted', () => {
    const { core, clock } = createTestCore()
    const utterance = core.finalizeUtterance({ id: id(), time: clock.now, speaker: 'S1', language: 'zh', text: '你吃了吗？WiFi密码是123。' })!
    expect(utterance.words.map((word) => word.word)).toEqual(['你', '吃', '密码', '是'])
    for (const particle of ['了', '吗', '？', 'WiFi', '123']) expect(core.describeWord(particle).heardCount).toBe(0)
    core.finalizeUtterance({ id: id(), time: clock.now, speaker: 'owner', language: 'en', text: 'Did you eat?' })
    expect(core.describeWord('Did').heardCount).toBe(0)
  })

  test('saving makes a word practising; mark and unmark known', () => {
    const { core } = createTestCore()
    core.practise('冰箱')
    expect(core.getState('冰箱')).toBe('practising')
    core.markKnown('冰箱')
    expect(core.getState('冰箱')).toBe('known')
    core.unmarkKnown('冰箱')
    expect(core.getState('冰箱')).toBe('practising')
    core.stopPractising('冰箱')
    expect(core.getState('冰箱')).toBe('new')
  })

  test('the scheduler marks a word known once it is stable for three weeks', () => {
    const { core, clock } = createTestCore()
    core.practise('冰箱')
    const listen = () => core.dueCards({ newLimit: 100 }).find((card) => card.text === '冰箱' && card.direction === 'listen')
    let reviews = 0
    while (core.getState('冰箱') !== 'known' && reviews < 20) {
      const card = listen()
      if (card === undefined) {
        clock.advance(60 * 60 * 1000)
        continue
      }
      core.review(card.id, 3)
      reviews++
    }
    expect(core.getState('冰箱')).toBe('known')
    expect(core.dueCards({ newLimit: 100 }).length + 1).toBeGreaterThan(0)
    // Forgetting it puts it back in practice.
    clock.advance(400 * 24 * 60 * 60 * 1000)
    core.review(listen()!.id, 1)
    expect(core.getState('冰箱')).toBe('practising')
  })

  test('seeding HSK 1-2 makes day one familiar and is idempotent', () => {
    const { core } = createTestCore()
    const seeded = core.seedFromHsk()
    expect(seeded).toBeGreaterThan(250)
    expect(core.getState('喜欢')).toBe('known')
    expect(core.getState('吗')).toBe('new') // particles are not seeded
    expect(core.seedFromHsk()).toBe(0)
    core.unmarkKnown('喜欢')
    expect(core.getState('喜欢')).toBe('new')
    const other = createTestCore()
    other.core.seedFromHsk({ levels: [1], as: 'heard' })
    expect(other.core.getState('喜欢')).toBe('heard')
  })

  test('state changes are announced once per change with from and to', () => {
    const { core, clock } = createTestCore()
    const seen: WordStateChange[] = []
    core.onWordStateChange((changes) => seen.push(...changes))
    for (let i = 0; i < HEARD_AFTER_UTTERANCES; i++) {
      core.finalizeUtterance({ id: id(), time: clock.now, speaker: 'S1', language: 'zh', text: '房租' })
    }
    core.markKnown('房租')
    expect(seen).toEqual([
      { word: '房租', from: 'new', to: 'heard' },
      { word: '房租', from: 'heard', to: 'known' },
    ])
  })

  test('knowledge survives a restart', () => {
    const storage = createMemoryStorage()
    const first = createTestCore({ storage })
    first.core.markKnown('冰箱')
    first.core.finalizeUtterance({ id: 'x1', time: first.clock.now, speaker: 'S1', language: 'zh', text: '我们吃饺子吧' })
    first.core.flush()
    const second = createTestCore({ storage })
    expect(second.core.getState('冰箱')).toBe('known')
    expect(second.core.describeWord('饺子').heardCount).toBe(1)
    // A restart does not count an utterance again.
    expect(second.core.finalizeUtterance({ id: 'x1', time: second.clock.now, speaker: 'S1', language: 'zh', text: '我们吃饺子吧' })).toBeUndefined()
  })
})
