import { describe, expect, test } from 'bun:test'
import { OWNER_SPEAKER as CORE_OWNER } from '../../../core'
import type { Utterance } from '../../../core/log'
import {
  CONVERSATION_GAP_MS,
  OWNER_SPEAKER,
  conversationRow,
  dayLabel,
  dayRows,
  defaultSpeakerName,
  durationLabel,
  groupConversations,
  joinNames,
  relativeDay,
} from '../model'
import { MIN, at } from './helpers'

const NOW = at(0, 22, 0)

function u(id: string, time: number, speaker: string, text: string, language: 'zh' | 'en' = 'zh'): Utterance {
  return { id, time, speaker, language, text, translation: '', words: [] }
}

describe('grouping conversations by day', () => {
  test('a silence longer than the gap starts a new conversation; newest first', () => {
    const lines = [
      u('a', at(0, 8, 12), 'S1', '早上好，你要喝咖啡吗？'),
      u('b', at(0, 8, 14), 'owner', 'Coffee, thanks.', 'en'),
      u('c', at(0, 8, 14) + CONVERSATION_GAP_MS + 1, 'S1', '我走了'),
      u('d', at(0, 21, 40), 'S2', '冰箱里的牛奶是谁的？'),
      u('e', at(0, 21, 49), 'S1', '我的'),
    ]
    const groups = groupConversations('2026-12-07', lines)
    expect(groups.map((g) => g.utteranceIds)).toEqual([['d', 'e'], ['c'], ['a', 'b']])
    expect(groups[0]!.id).toBe('2026-12-07/d')
    expect(groups[0]!.speakers).toEqual(['S2', 'S1'])
    expect(groups[2]!.ownerSpoke).toBe(true)
    expect(groups[2]!.speakers).toEqual(['S1'])
  })

  test('exactly the gap stays one conversation', () => {
    const groups = groupConversations('2026-12-07', [u('a', 0, 'S1', '好'), u('b', CONVERSATION_GAP_MS, 'S1', '好')])
    expect(groups).toHaveLength(1)
  })

  test('the first line is the first Chinese heard, even after the owner spoke first', () => {
    const [c] = groupConversations('2026-12-07', [u('a', 0, 'owner', 'Hi', 'en'), u('b', MIN, 'S1', '你好')])
    expect(c!.firstLine).toBe('你好')
    expect(c!.firstLineIsChinese).toBe(true)
    const [onlyOwner] = groupConversations('2026-12-07', [u('a', 0, 'owner', 'Hello?', 'en')])
    expect(onlyOwner!.firstLine).toBe('Hello?')
    expect(onlyOwner!.firstLineIsChinese).toBe(false)
  })

  test('the owner id matches the learning core', () => {
    expect(OWNER_SPEAKER).toBe(CORE_OWNER)
  })
})

describe('row formatting', () => {
  test('history-01 row: 12-hour time, who spoke without the owner, length', () => {
    const [c] = groupConversations('2026-12-07', [
      u('a', at(0, 21, 40), 'S2', '冰箱里的牛奶是谁的？'),
      u('b', at(0, 21, 45), 'owner', 'Mine.', 'en'),
      u('c', at(0, 21, 54), 'S1', '好的'),
    ])
    const row = conversationRow(c!, { S1: 'Lin' }, undefined)
    expect(row.time).toBe('9:40 PM')
    expect(row.title).toBe('冰箱里的牛奶是谁的？')
    expect(row.subtitle).toBe('Speaker 2 and Lin, 14 min')
  })

  test('a renamed conversation shows its title; only the owner reads "You"', () => {
    const [c] = groupConversations('2026-12-07', [u('a', at(0, 8, 5), 'owner', 'Hello?', 'en')])
    const row = conversationRow(c!, {}, 'Breakfast')
    expect(row.title).toBe('Breakfast')
    expect(row.titleIsChinese).toBe(false)
    expect(row.subtitle).toBe('You, 1 min')
    expect(row.time).toBe('8:05 AM')
  })

  test('names, durations and days', () => {
    expect(defaultSpeakerName('S3')).toBe('Speaker 3')
    expect(joinNames(['Lin'])).toBe('Lin')
    expect(joinNames(['Lin', 'Speaker 2', 'Speaker 3'])).toBe('Lin, Speaker 2 and Speaker 3')
    expect(joinNames(['A', 'B', 'C', 'D', 'E'])).toBe('A, B and 3 others')
    expect(durationLabel(0)).toBe('1 min')
    expect(durationLabel(14 * MIN)).toBe('14 min')
    expect(durationLabel(65 * MIN)).toBe('1 hr 5 min')
    expect(dayLabel('2026-12-07', NOW)).toBe('Today')
    expect(dayLabel('2026-12-06', NOW)).toBe('Yesterday')
    expect(dayLabel('2026-12-01', NOW)).toBe('Tuesday, 1 December')
    expect(dayLabel('2025-12-01', NOW)).toBe('Monday, 1 December 2025')
    expect(relativeDay(at(3, 9, 0), NOW)).toBe('Friday')
    expect(relativeDay(at(0, 1, 0), NOW)).toBe('today')
  })

  test('day rows: a header, then the conversations; an empty day adds nothing', () => {
    const groups = groupConversations('2026-12-06', [u('a', at(1, 19, 30), 'S1', '你今天晚上在家吃饭吗？')])
    const rows = dayRows('2026-12-06', groups, { S1: 'Lin' }, {}, NOW, true)
    expect(rows.map((r) => r.type)).toEqual(['day', 'conversation'])
    expect(rows[0]!.data).toEqual({ label: 'Yesterday', first: true })
    expect(dayRows('2026-12-05', [], {}, {}, NOW, false)).toEqual([])
  })
})

describe('the conversation’s bottom soft edge', () => {
  test('content is below while the last turn is not bound, or ends past the list’s bottom; not once it is in view', async () => {
    const { contentBelow } = await import('../transcript')
    const list = { y: 100, height: 600 }
    expect(contentBelow(undefined, list)).toBeTrue()
    expect(contentBelow({ y: 650, height: 120 }, list)).toBeTrue()
    expect(contentBelow({ y: 560, height: 120 }, list)).toBeFalse()
    expect(contentBelow({ y: 580, height: 120.5 }, list)).toBeFalse()
  })
})
