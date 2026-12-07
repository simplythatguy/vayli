import { describe, expect, test } from 'bun:test'
import { createHistoryStore } from '../store'
import { MIN, at, createHistoryFixture } from './helpers'

describe('History store', () => {
  test('reads conversations from the core log, newest first', () => {
    const f = createHistoryFixture()
    f.log('1', at(1, 19, 30), 'S1', '你今天晚上在家吃饭吗？', 'Are you eating at home tonight?')
    f.log('2', at(0, 8, 12), 'S1', '早上好', 'Good morning')
    f.log('3', at(0, 21, 40), 'S2', '冰箱里的牛奶是谁的？', 'Whose milk is in the fridge?')
    expect(f.history.days()).toEqual(['2026-12-07', '2026-12-06'])
    expect(f.history.conversationsOn('2026-12-07').map((c) => c.utteranceIds)).toEqual([['3'], ['2']])
    expect(f.history.conversation('2026-12-07/3')?.utterances.map((u) => u.text)).toEqual(['冰箱里的牛奶是谁的？'])
    expect(f.history.hasAny()).toBe(true)
  })

  test('rename and delete persist across launches and bump the version', () => {
    const f = createHistoryFixture()
    f.log('1', at(0, 8, 12), 'S1', '早上好', 'Good morning')
    f.log('2', at(0, 8, 13), 'S1', '你要喝咖啡吗？', 'Coffee?')
    f.log('3', at(0, 21, 40), 'S2', '冰箱里的牛奶是谁的？', 'Whose milk?')
    let calls = 0
    f.history.subscribe(() => calls++)
    f.history.rename('2026-12-07/1', '  Breakfast ')
    f.history.remove('2026-12-07/3')
    expect(calls).toBe(2)
    expect(f.history.title('2026-12-07/1')).toBe('Breakfast')
    expect(f.history.conversationsOn('2026-12-07').map((c) => c.id)).toEqual(['2026-12-07/1'])

    const again = createHistoryStore({
      log: f.core.log,
      storage: { getString: (k) => f.storage.get(k), set: (k, v) => void f.storage.set(k, v) },
      now: () => f.now,
    })
    expect(again.title('2026-12-07/1')).toBe('Breakfast')
    expect(again.conversationsOn('2026-12-07').map((c) => c.id)).toEqual(['2026-12-07/1'])
    again.rename('2026-12-07/1', '')
    expect(again.title('2026-12-07/1')).toBeUndefined()
  })

  test('delete erases the lines from the core log and returns their clip paths', () => {
    const f = createHistoryFixture()
    f.core.finalizeUtterance({ id: 'a', time: at(0, 21, 40), speaker: 'S1', language: 'zh', text: '冰箱里的牛奶是谁的？', translation: 'Whose milk?', audioPath: 'clips/a.wav' })
    f.core.finalizeUtterance({ id: 'b', time: at(0, 21, 41), speaker: 'S1', language: 'zh', text: '我的', translation: 'Mine' })
    expect(f.history.remove('2026-12-07/a')).toEqual(['clips/a.wav'])
    expect(f.core.log.get('a')).toBeUndefined()
    expect(f.core.log.get('b')).toBeUndefined()
    expect(f.core.log.byWord('牛奶')).toEqual([])
    expect(f.history.hasAny()).toBe(false)
  })

  test('delete all erases everything logged so far, but not what is heard next', () => {
    const f = createHistoryFixture()
    f.log('1', at(1, 8, 0), 'S1', '早上好', 'Good morning')
    f.core.finalizeUtterance({ id: '2', time: at(0, 8, 0), speaker: 'S1', language: 'zh', text: '你好', translation: 'Hello', audioPath: 'clips/2.wav' })
    expect(f.history.removeAll()).toEqual(['clips/2.wav'])
    expect(f.core.log.days()).toEqual([])
    expect(f.history.hasAny()).toBe(false)
    expect(f.history.stats().conversations).toBe(0)
    f.log('3', f.now + MIN, 'S1', '晚安', 'Good night')
    expect(f.history.conversationsOn('2026-12-07').map((c) => c.utteranceIds)).toEqual([['3']])
  })

  test('stats count conversations and clips; deleting clips clears the log references', () => {
    const f = createHistoryFixture()
    f.core.finalizeUtterance({ id: 'a', time: at(0, 8, 0), speaker: 'S1', language: 'zh', text: '你好', translation: 'Hello', audioPath: 'clips/a.wav' })
    f.core.finalizeUtterance({ id: 'b', time: at(0, 20, 0), speaker: 'S1', language: 'zh', text: '晚安', translation: 'Good night' })
    const stats = f.history.stats()
    expect(stats.conversations).toBe(2)
    expect(stats.utterances).toBe(2)
    expect(stats.clipPaths).toEqual(['clips/a.wav'])
    expect(stats.transcriptBytes).toBeGreaterThan(0)
    f.history.deleteClips(stats.clipUtteranceIds)
    expect(f.history.stats().clipPaths).toEqual([])
    expect(f.core.log.get('a')?.audioPath).toBe('')
  })
})
