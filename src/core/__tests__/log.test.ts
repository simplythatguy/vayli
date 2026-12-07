import { describe, expect, test } from 'bun:test'
import { createMemoryStorage, dayKey } from '../index'
import { createTestCore } from './helpers'

const HOUR = 60 * 60 * 1000

describe('conversation log', () => {
  test('stores each final utterance with its words and offsets', () => {
    const { core, clock } = createTestCore()
    const utterance = core.finalizeUtterance({
      id: 'a',
      time: clock.now,
      speaker: 'S1',
      language: 'zh',
      text: '你想吃饺子吗？',
      translation: 'Do you want dumplings?',
      audioPath: 'clips/a.m4a',
    })!
    expect(utterance.words).toEqual([
      { word: '你', start: 0, end: 1 },
      { word: '想', start: 1, end: 2 },
      { word: '吃', start: 2, end: 3 },
      { word: '饺子', start: 3, end: 5 },
    ])
    expect(core.log.get('a')).toEqual(utterance)
  })

  test('queries by day, by speaker and by word', () => {
    const { core, clock } = createTestCore()
    const day1 = dayKey(clock.now)
    core.finalizeUtterance({ id: '1', time: clock.now, speaker: 'S1', language: 'zh', text: '今天吃饺子' })
    clock.advance(HOUR)
    core.finalizeUtterance({ id: '2', time: clock.now, speaker: 'S2', language: 'zh', text: '我不想吃' })
    clock.advance(HOUR)
    core.finalizeUtterance({ id: '3', time: clock.now, speaker: 'owner', language: 'en', text: 'Dumplings again?' })
    clock.advance(30 * HOUR)
    core.finalizeUtterance({ id: '4', time: clock.now, speaker: 'S1', language: 'zh', text: '饺子还有吗？' })
    expect(core.log.byDay(day1).map((u) => u.id)).toEqual(['1', '2', '3'])
    expect(core.log.byDay(clock.now).map((u) => u.id)).toEqual(['4'])
    expect(core.log.bySpeaker('S1').map((u) => u.id)).toEqual(['1', '4'])
    expect(core.log.byWord('饺子').map((u) => u.id)).toEqual(['1', '4'])
    expect(core.log.byWord('吗')).toEqual([])
    expect(core.log.days()).toEqual([dayKey(clock.now), day1])
  })

  test('translation and audio can arrive after the text', () => {
    const { core, clock } = createTestCore()
    core.finalizeUtterance({ id: 'late', time: clock.now, speaker: 'S1', language: 'zh', text: '晚安' })
    expect(core.log.get('late')?.translation).toBe('')
    core.log.update('late', { translation: 'Good night', audioPath: 'clips/late.m4a' })
    expect(core.log.get('late')?.translation).toBe('Good night')
    expect(core.log.get('late')?.audioPath).toBe('clips/late.m4a')
    expect(core.log.update('missing', { translation: 'x' })).toBeUndefined()
  })

  test('is durable across launches', () => {
    const storage = createMemoryStorage()
    const first = createTestCore({ storage })
    first.core.finalizeUtterance({ id: 'p1', time: first.clock.now, speaker: 'S1', language: 'zh', text: '房租交了吗？' })
    first.core.flush()
    const second = createTestCore({ storage })
    expect(second.core.log.get('p1')?.text).toBe('房租交了吗？')
    expect(second.core.log.byWord('房租').map((u) => u.id)).toEqual(['p1'])
  })

  test('writes stay in memory until the next tick, then go to storage in one batch', () => {
    const { core, storage, clock } = createTestCore()
    core.finalizeUtterance({ id: 'w', time: clock.now, speaker: 'S1', language: 'zh', text: '你好' })
    expect(storage.map.size).toBe(0)
    expect(core.log.get('w')?.text).toBe('你好')
    core.flush()
    expect(storage.map.size).toBeGreaterThan(0)
  })
})
