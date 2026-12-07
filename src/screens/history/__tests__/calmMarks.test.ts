import { describe, expect, test } from 'bun:test'
import { createCalmStandIn } from '../../../app/calm'
import { conversationMarks, sentenceEnds } from '../calmMarks'
import { at, createHistoryFixture } from './helpers'

describe('calm marks for a logged conversation', () => {
  test('one spotlight per roommate turn, never the same word twice, none for the owner; names by the rule', () => {
    const f = createHistoryFixture()
    f.log('1', at(0, 21, 40), 'S1', '你今天晚上在家吃饭吗？', 'Are you eating at home tonight?')
    f.log('2', at(0, 21, 41), 'owner', '对，我在家。', 'Yes, I am.')
    f.log('3', at(0, 21, 42), 'S1', '晚上在家吗？', 'Home tonight?')
    f.log('4', at(0, 21, 43), 'S2', '冰箱里的牛奶是谁的？', 'Whose milk is in the fridge?')
    f.log('5', at(0, 21, 44), 'S1', '我的。', 'Mine.')
    const lines = f.core.log.byDay('2026-12-07')
    const marks = conversationMarks(lines, f.core.view, createCalmStandIn(f.core, () => 2))
    const spot = (id: string) => marks.get(id)?.spotlightId
    expect(spot('1')).toBeDefined()
    expect(marks.get('1')?.gloss?.wordId).toBe(spot('1'))
    expect(spot('2')).toBeUndefined()
    // The second turn cannot spotlight the word the first already did.
    const word = (id: string) => lines.find((u) => u.id === id.split(':')[0])!.text.slice(Number(id.split(':')[1]))
    if (spot('3') !== undefined) expect(word(spot('3')!).startsWith(word(spot('1')!))).toBeFalse()
    // Names: S1's first turn; not S1's second while S1 is the only roommate; S2's first; S1 again after S2.
    expect([1, 2, 3, 4, 5].map((n) => marks.get(String(n))!.showName)).toEqual([true, false, false, true, true])
  })

  test('a practising word is dotted on its first appearance only', () => {
    const f = createHistoryFixture()
    f.core.practise('牛奶')
    f.log('1', at(0, 9, 0), 'S1', '牛奶呢？', 'The milk?')
    f.log('2', at(0, 9, 1), 'S1', '牛奶在冰箱里。', 'The milk is in the fridge.')
    const marks = conversationMarks(f.core.log.byDay('2026-12-07'), f.core.view, createCalmStandIn(f.core))
    expect([...(marks.get('1')?.dots ?? [])]).toEqual(['1:0'])
    expect(marks.get('2')?.dots).toBeUndefined()
  })

  test('sentence ends', () => {
    expect(sentenceEnds('你好。吃了吗？好')).toEqual([3, 7, 8])
    expect(sentenceEnds('你好')).toEqual([2])
  })
})
