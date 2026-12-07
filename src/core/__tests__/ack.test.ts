import { describe, expect, test } from 'bun:test'
import { AckDetector, ACK_RULES, createMemoryStorage, decideByBehaviour, endsWithQuestion, type AckDecision } from '../index'
import { playCase, pct, score } from './ack-run'
import { ACK_CASES } from './fixtures/ack-lines'
import { createTestCore, report } from './helpers'

describe('acknowledgements by behaviour (11.11, no network)', () => {
  test('the signals: S1–S5', () => {
    const base = { otherSide: true, language: 'en' as const, text: 'no way', durationMs: 500, speaking: false, startsInside: true, holderAsked: false, resumed: true }
    expect(decideByBehaviour(base)).toEqual({ kind: 'ack', failed: null })
    expect(decideByBehaviour({ ...base, otherSide: false }).failed).toBe('S1')
    expect(decideByBehaviour({ ...base, text: 'yeah but I think we should' }).failed).toBe('S2')
    expect(decideByBehaviour({ ...base, durationMs: 1500 }).failed).toBe('S2')
    expect(decideByBehaviour({ ...base, durationMs: 1500, stretch: ACK_RULES.habitStretch }).kind).toBe('ack')
    expect(decideByBehaviour({ ...base, startsInside: false }).failed).toBe('S3')
    expect(decideByBehaviour({ ...base, holderAsked: true }).failed).toBe('S5')
    expect(decideByBehaviour({ ...base, resumed: false }).failed).toBe('S4')
    expect(decideByBehaviour({ ...base, resumed: undefined }).kind).toBe('pending')
    expect(endsWithQuestion('你明天在家吗？')).toBe(true)
    expect(endsWithQuestion('你明天在家吗')).toBe(true)
    expect(endsWithQuestion('你呢。')).toBe(true)
    expect(endsWithQuestion('Are you home?')).toBe(true)
    expect(endsWithQuestion('我昨天去那家新开的火锅店，')).toBe(false)
  })

  test("the design's 106 lines and the extensions, behaviour alone", () => {
    const { core } = createTestCore()
    const results: { expected: 'ack' | 'turn'; got: 'ack' | 'turn' | 'pending'; set: string; text: string; context: string; failed: string | null }[] = []
    ACK_CASES.forEach((testCase, n) => {
      const detector = new AckDetector({ meaning: false })
      const decision = playCase(core, detector, testCase, n)
      results.push({ expected: testCase.expected, got: decision.behaviour, set: testCase.set, text: testCase.text, context: testCase.context, failed: decision.failed })
    })
    const design = results.filter((r) => r.set.startsWith('design'))
    const extra = results.filter((r) => !r.set.startsWith('design'))
    const line = (label: string, rows: typeof results) => {
      const s = score(rows)
      return `${label}: precision ${pct(s.precision)}, recall ${pct(s.recall)}, real turns kept ${pct(s.turnsKept)} (${s.tp} right, ${s.fp} turns taken for acknowledgements, ${s.fn} missed, ${rows.length} cases)`
    }
    const misses = results.filter((r) => r.expected !== r.got).map((r) => `${r.text} [${r.context}] → ${r.got}${r.failed ? ` (${r.failed})` : ''}`)
    report(
      [
        'acknowledgements, behaviour alone:',
        line('  design set', design),
        line('  design, English', design.filter((r) => r.set === 'design-en' || (r.set === 'design-turns' && /[a-z]/i.test(r.text)))),
        line('  design, Chinese', design.filter((r) => r.set === 'design-zh' || (r.set === 'design-turns' && !/[a-z]/i.test(r.text)))),
        line('  extensions', extra),
        `  wrong: ${misses.join(' · ')}`,
      ].join('\n'),
    )
    // Every acknowledgement in the design's lists is recognised mid-statement, and every one after a question is a turn.
    expect(design.filter((r) => r.set !== 'design-turns').every((r) => r.got === r.expected)).toBe(true)
    // A short answer to a question, a line that grows, and a line the speaker stops for are always turns.
    for (const r of design.filter((r) => r.set === 'design-turns' && r.context !== 'D' && r.context !== 'answered')) expect(r.got).toBe('turn')
  })

  test('placement in the turn-holder\'s line, never a new turn; growth after placement keeps the line', () => {
    const { core } = createTestCore()
    const detector = new AckDetector({ meaning: false })
    const line = core.createLiveLine('h')
    line.updateSaid('我给房东打了三次电话，他一直', { at: 2000 })
    detector.update({ id: 'h', language: 'zh', text: '我给房东打了三次电话，他一直', speechStartMs: 0, atMs: 2000 }, line)
    // The owner's "oh no" while Lin is still talking (she never stopped).
    let decision: AckDecision = detector.update({ id: 'a', language: 'en', text: 'oh no', speechStartMs: 2500, atMs: 2700 })
    expect(decision.kind).toBe('pending')
    decision = detector.update({ id: 'a', language: 'en', text: 'oh no', speechStartMs: 2500, speechEndMs: 2900, atMs: 3000, final: true })
    expect(decision).toMatchObject({ kind: 'ack', holder: 'h', chunk: 1 })
    expect(line.getSnapshot().chunks[1]!.ack).toBeNull() // the chunk it fell in is still open
    line.updateSaid('我给房东打了三次电话，他一直没接。后来', { at: 3500 })
    expect(line.getSnapshot().chunks[1]!.ack!.text).toBe('oh no')
    // The same utterance keeps going past the limits: it becomes a turn; the placed line stays as it is.
    decision = detector.update({ id: 'a', language: 'en', text: 'oh no, did you try texting him instead', speechStartMs: 2500, speechEndMs: 4800, atMs: 5000, final: true })
    expect(decision).toMatchObject({ kind: 'turn', upgraded: true })
    expect(line.getSnapshot().chunks[1]!.ack).toMatchObject({ text: 'oh no', grew: true })
  })

  test('a reaction the meaning check confirmed three times is a household habit: accepted at 1.5 × the limits', () => {
    const storage = createMemoryStorage()
    storage.set('a/h/zh/真的假的呀', '3')
    const detector = new AckDetector({ meaning: false, storage })
    detector.update({ id: 'h', language: 'en', text: 'So I talked to the landlord this morning,', speechStartMs: 0, speechEndMs: 3000, atMs: 3000 })
    detector.update({ id: 'x', language: 'zh', text: '真的假的呀', speechStartMs: 3300, speechEndMs: 4800, atMs: 4900 })
    detector.update({ id: 'h2', language: 'en', text: 'and he said Friday.', speechStartMs: 5100, atMs: 6000 })
    expect(detector.decision('x')?.kind).toBe('ack')
    const fresh = new AckDetector({ meaning: false })
    fresh.update({ id: 'h', language: 'en', text: 'So I talked to the landlord this morning,', speechStartMs: 0, speechEndMs: 3000, atMs: 3000 })
    expect(fresh.update({ id: 'x', language: 'zh', text: '真的假的呀', speechStartMs: 3300, speechEndMs: 4800, atMs: 4900 }).kind).toBe('turn')
  })
})
