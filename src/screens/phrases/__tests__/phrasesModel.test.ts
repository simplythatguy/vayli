import { describe, expect, test } from 'bun:test'
import { createTestCore } from '../../../core/__tests__/helpers'
import { setPhraseSaved } from '../../learn/shared/phraseSaved'
import { phraseRows } from '../phrasesModel'

describe('Phrases', () => {
  test('phrases from real conversations, with meaning, reading and who said it', () => {
    const { core, clock } = createTestCore()
    const say = (id: string, speaker: string, text: string) =>
      core.finalizeUtterance({ id, time: clock.now, speaker, language: 'zh', text, translation: '' })
    say('a', 'S1', '你吃饭了吗？')
    say('b', 'S2', '我做多了，你吃一点。')
    say('c', 'S2', '我做多了。')
    const rows = phraseRows(core, clock.now, (id) => (id === 'S2' ? 'Lin' : 'Speaker 1'))
    expect(rows.length).toBeGreaterThan(0)
    const made = rows.find((r) => r.text === '我做多了')!
    expect(made).toBeDefined()
    expect(made.fact).toBe('Heard from Lin, today')
    expect(made.mark).toBe('plain')
    expect(made.reading.syllables.every((s) => /^[a-z]+$/.test(s.text))).toBeTrue()
    expect(made.meaning.length).toBeGreaterThan(0)
    // No two rows for one phrase.
    expect(new Set(rows.map((r) => r.text)).size).toBe(rows.length)
  })

  test('saved phrases come first and stay listed; deleted ones go', () => {
    const { core, clock } = createTestCore()
    core.finalizeUtterance({ id: 'a', time: clock.now, speaker: 'S1', language: 'zh', text: '慢慢来，辛苦了。', translation: '' })
    setPhraseSaved(core, '辛苦了', true)
    const rows = phraseRows(core, clock.now, () => 'Lin')
    expect(rows[0]!.text).toBe('辛苦了')
    expect(phraseRows(core, clock.now, () => 'Lin', new Set(['辛苦了'])).some((r) => r.text === '辛苦了')).toBeFalse()
    setPhraseSaved(core, '辛苦了', false)
  })

  test('nothing heard: no rows (the empty state)', () => {
    const { core, clock } = createTestCore()
    expect(phraseRows(core, clock.now, () => 'x')).toEqual([])
  })
})
