import { describe, expect, test } from 'bun:test'
import { STABLE_LOOKBACK } from '../index'
import { DEV, TEST } from './fixtures/household-sentences'
import { createTestCore } from './helpers'

describe('live caption line', () => {
  test('splits each update into words with state, pinyin and gloss', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine()
    const snapshot = line.update('你好，你吃饭了吗？')
    const view = snapshot.words.map((word) => [word.text, word.state, word.pinyin, word.gloss])
    expect(view[0]).toEqual(['你好', 'new', 'níhǎo', 'hello'])
    expect(view.find((item) => item[0] === '吃饭')?.[1]).toBe('new')
    expect(view.find((item) => item[0] === '了')?.[1]).toBeNull()
    expect(view.find((item) => item[0] === '，')?.[1]).toBeNull()
  })

  test('re-splits only the changed tail and keeps unchanged word objects', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine()
    const first = line.update('我们今天晚上一起去超市买')
    const second = line.update('我们今天晚上一起去超市买菜吧')
    const kept = first.words.filter((word) => word.end <= '我们今天晚上一起去超市'.length - STABLE_LOOKBACK)
    for (const word of kept) expect(second.words).toContain(word)
    expect(second.words.map((word) => word.text)).toEqual(['我们', '今天', '晚上', '一起', '去', '超市', '买菜', '吧'])
    expect(second.version).toBe(first.version + 1)
    expect(line.update('我们今天晚上一起去超市买菜吧')).toBe(second)
  })

  test('words before a revision never change, however the tail is revised', () => {
    const { core } = createTestCore()
    for (const sentence of [...DEV, ...TEST]) {
      const text = sentence.split(' ').join('')
      const line = core.createLiveLine()
      let previous = line.update('')
      // Grow the caption two characters at a time, revising the last word each time.
      for (let end = 2; end <= text.length; end += 2) {
        line.update(text.slice(0, end - 1) + '那')
        const before = line.getSnapshot()
        const next = line.update(text.slice(0, end))
        const changedAt = end - 1
        for (const word of before.words) {
          if (word.end > changedAt - STABLE_LOOKBACK) continue
          const same = next.words.find((candidate) => candidate.start === word.start)
          expect(same?.end).toBe(word.end)
          expect(same?.text).toBe(word.text)
        }
        previous = next
      }
      const final = line.update(text)
      expect(final.words.map((word) => word.text).join('')).toBe(text)
      expect(previous.text.length).toBeGreaterThan(0)
      line.dispose()
    }
  })

  test('the incremental split matches a full split for the sentence set', () => {
    const { core } = createTestCore()
    let same = 0
    const all = [...DEV, ...TEST]
    for (const sentence of all) {
      const text = sentence.split(' ').join('')
      const line = core.createLiveLine()
      for (let end = 1; end <= text.length; end++) line.update(text.slice(0, end))
      const incremental = line.getSnapshot().words.map((word) => word.text).join(' ')
      const full = core.split(text).map((token) => token.text).join(' ')
      if (incremental === full) same++
      line.dispose()
    }
    expect(same / all.length).toBeGreaterThanOrEqual(0.97)
  })

  test('notifies subscribers on text updates and on word state changes', () => {
    const { core } = createTestCore()
    const line = core.createLiveLine()
    let calls = 0
    const unsubscribe = line.subscribe(() => calls++)
    line.update('我想吃饺子')
    expect(calls).toBe(1)
    const before = line.getSnapshot()
    core.markKnown('饺子')
    expect(calls).toBe(2)
    const after = line.getSnapshot()
    expect(after.words.find((word) => word.text === '饺子')?.state).toBe('known')
    // Words whose state did not change keep their object identity.
    expect(after.words[0]).toBe(before.words[0])
    core.markKnown('冰箱')
    expect(calls).toBe(2)
    unsubscribe()
    line.update('我想吃饺子了')
    expect(calls).toBe(2)
  })
})
