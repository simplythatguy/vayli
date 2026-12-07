import { describe, expect, test } from 'bun:test'
import { createMemoryStorage } from '../index'
import { createTestCore } from './helpers'

describe('heardWordsBySound: History search by pinyin', () => {
  test('finds heard words by toneless pinyin, tone marks or tone numbers, most heard first', () => {
    const { core, clock } = createTestCore()
    core.finalizeUtterance({ id: 'a', time: clock.now, speaker: 'S1', language: 'zh', text: '冰箱里还有饺子' })
    core.finalizeUtterance({ id: 'b', time: clock.now, speaker: 'S1', language: 'zh', text: '他叫什么？' })
    core.finalizeUtterance({ id: 'c', time: clock.now, speaker: 'S2', language: 'zh', text: '饺子好吃吗？' })
    for (const query of ['jiaozi', 'jiao zi', 'Jiǎozi', 'jiao3 zi5', 'JIAOZI']) expect(core.heardWordsBySound(query)).toEqual(['饺子'])
    expect(core.heardWordsBySound('jiao')).toEqual(['叫'])
    expect(core.heardWordsBySound('bingxiang')).toEqual(['冰箱'])
    expect(core.heardWordsBySound('shuijiao')).toEqual([]) // never heard
    expect(core.heardWordsBySound('')).toEqual([])
    // The caller then lists the lines: core.log.byWord('饺子').
    expect(core.log.byWord(core.heardWordsBySound('jiaozi')[0]!).map((u) => u.id)).toEqual(['a', 'c'])
  })

  test('follows new and deleted lines, and works after a restart', () => {
    const storage = createMemoryStorage()
    const first = createTestCore({ storage })
    expect(first.core.heardWordsBySound('jiaozi')).toEqual([])
    first.core.finalizeUtterance({ id: 'a', time: first.clock.now, speaker: 'S1', language: 'zh', text: '饺子好吃吗？' })
    expect(first.core.heardWordsBySound('jiaozi')).toEqual(['饺子'])
    first.core.flush()
    const second = createTestCore({ storage })
    expect(second.core.heardWordsBySound('jiaozi')).toEqual(['饺子'])
    second.core.log.remove(['a'])
    expect(second.core.heardWordsBySound('jiaozi')).toEqual([])
  })

  test('ü typed as v or u:', () => {
    const { core, clock } = createTestCore()
    core.finalizeUtterance({ id: 'a', time: clock.now, speaker: 'S1', language: 'zh', text: '我们去旅游吧' })
    expect(core.heardWordsBySound('lvyou')).toEqual(['旅游'])
    expect(core.heardWordsBySound('lu:you')).toEqual(['旅游'])
    expect(core.heardWordsBySound('lǚyóu')).toEqual(['旅游'])
  })
})
