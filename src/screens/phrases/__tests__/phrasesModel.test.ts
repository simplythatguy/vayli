import { describe, expect, test } from 'bun:test'
import { createTestCore } from '../../../core/__tests__/helpers'
import { phraseRows } from '../phrasesModel'

describe('Phrases', () => {
  test('phrases from real conversations: the phrase, its reading and meaning only (the sheet has the rest)', () => {
    const { core, clock } = createTestCore()
    const say = (id: string, speaker: string, text: string) =>
      core.finalizeUtterance({ id, time: clock.now, speaker, language: 'zh', text, translation: '' })
    say('a', 'S1', '你吃饭了吗？')
    say('b', 'S2', '我做多了，你吃一点。')
    core.finalizeUtterance({ id: 'c', time: clock.now, speaker: 'S2', language: 'zh', text: '我做多了。', translation: 'I made too much.' })
    // Only saved phrases are listed.
    expect(phraseRows(core)).toEqual([])
    core.savePhrase('我做多了')
    const rows = phraseRows(core)
    expect(rows.length).toBeGreaterThan(0)
    const made = rows.find((r) => r.text === '我做多了')!
    expect(made).toBeDefined()
    expect(made.fact).toBeUndefined()
    expect(made.literal).toBeUndefined()
    expect(made.dots).toBe(false)
    expect(made.reading.syllables.every((s) => /^[a-z]+$/.test(s.text))).toBeTrue()
    // The English it was heard with (council round 9 A4); with none, the row shows no meaning rather than a word-by-word one.
    expect(made.meaning).toBe('I made too much.')
    // No two rows for one phrase.
    expect(new Set(rows.map((r) => r.text)).size).toBe(rows.length)
  })

  test('saved phrases come first and stay listed; deleted ones are gone from the core', () => {
    const { core, clock } = createTestCore()
    core.finalizeUtterance({ id: 'a', time: clock.now, speaker: 'S1', language: 'zh', text: '慢慢来，辛苦了。', translation: '' })
    core.savePhrase('辛苦了')
    const rows = phraseRows(core)
    expect(rows[0]!.text).toBe('辛苦了')
    core.deletePhrase('辛苦了')
    expect(phraseRows(core).some((r) => r.text === '辛苦了')).toBeFalse()
    expect(core.isPhraseSaved('辛苦了')).toBeFalse()
  })

  test('nothing heard: no rows (the empty state)', () => {
    const { core, clock } = createTestCore()
    expect(phraseRows(core)).toEqual([])
  })
})
