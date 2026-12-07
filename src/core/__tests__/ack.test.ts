import { describe, expect, test } from 'bun:test'
import { AckDetector, ACK_RULES, createMemoryStorage, decideByBehaviour, endsWithQuestion, lineForm, resetGeminiAvailability, type AckDecision, type FetchLike } from '../index'
import { playCase, pct, score } from './ack-run'
import { ACK_CASES } from './fixtures/ack-lines'
import { createTestCore, report } from './helpers'

/** A meaning check that always answers "react" (it can only upgrade, so this shows what behaviour draws). */
const reacts: FetchLike = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"verdict":"react","confidence":0.9}' }] } }] }) })

describe('acknowledgements by behaviour (11.11, no network)', () => {
  test('the signals: S1–S5', () => {
    const base = { otherSide: true, language: 'en' as const, text: 'no way', durationMs: 500, speaking: false, startsInside: true, holderAsked: false, resumed: true, checked: true }
    expect(decideByBehaviour(base)).toEqual({ kind: 'ack', failed: null })
    // S6: the line asks or tells something. S7: without a meaning check, only a reaction by form is an acknowledgement.
    expect(decideByBehaviour({ ...base, text: 'how much?' }).failed).toBe('S6')
    expect(decideByBehaviour({ ...base, language: 'zh', text: '几点来？' }).failed).toBe('S6')
    expect(decideByBehaviour({ ...base, checked: false, text: 'totally' }).failed).toBe('S7')
    expect(decideByBehaviour({ ...base, checked: false, text: 'oh wow' }).kind).toBe('ack')
    expect(decideByBehaviour({ ...base, checked: false, language: 'zh', text: '对对对' }).kind).toBe('ack')
    expect(decideByBehaviour({ ...base, otherSide: false }).failed).toBe('S1')
    expect(decideByBehaviour({ ...base, text: 'yeah but I think we should' }).failed).toBe('S2')
    expect(decideByBehaviour({ ...base, durationMs: 1500 }).failed).toBe('S2')
    expect(decideByBehaviour({ ...base, durationMs: 1500, stretch: ACK_RULES.habitStretch }).kind).toBe('ack')
    // A household habit is taken as the meaning check confirmed it, with no check now.
    expect(decideByBehaviour({ ...base, text: 'totally', checked: false, stretch: ACK_RULES.habitStretch }).kind).toBe('ack')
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

  test('a short line that is itself a question, or tells something, is a turn (S6): grammar, in both languages', () => {
    for (const text of ['多少钱？', '谁啊？', '几点来？', '贵不贵？', '你去吗？', '六点', '不是这个', '在我房间', '用我的吧', '别买了', '我来付', '今天吗？']) expect([text, lineForm(text, 'zh').turn]).toEqual([text, true])
    for (const text of ['how much?', 'who?', 'which one?', 'tomorrow?', 'two hundred?', 'Tuesday', 'the blue one', 'use mine', 'call him now', "it's in my room", 'I already paid', 'did you pay?']) expect([text, lineForm(text, 'en').turn]).toEqual([text, true])
    // A bare echo of surprise is still a question (a turn), marked `echo` so a household habit can learn it.
    for (const text of ['真的吗？', '是吗', '坏了吗？', '明早吗？']) expect([text, lineForm(text, 'zh').turn]).toEqual([text, true])
    expect([lineForm('真的吗？', 'zh').echo, lineForm('really?', 'en').echo, lineForm('你去吗？', 'zh').echo, lineForm('how much?', 'en').echo]).toEqual([true, true, false, false])
    // The design's reactions are not turns by form.
    for (const text of ['不会吧', '天哪', '我的天哪', '对对对', '哈哈', '原来如此', '有道理']) expect([text, lineForm(text, 'zh').turn]).toEqual([text, false])
    for (const text of ['no way', 'oh my god', 'hundred percent', 'good for you', 'that\'s crazy', 'me too']) expect([text, lineForm(text, 'en').turn]).toEqual([text, false])
  })

  for (const mode of ['alone', 'check'] as const)
  test(mode === 'alone' ? "the design's 106 lines and the extensions, behaviour alone (no meaning check: no key, or the free-tier limit hit)" : 'the same, behaviour with a meaning check to follow (what is drawn before it answers; it answers "react" here)', () => {
    resetGeminiAvailability()
    const { core } = createTestCore()
    const results: { expected: 'ack' | 'turn'; got: 'ack' | 'turn' | 'pending'; set: string; text: string; context: string; failed: string | null }[] = []
    ACK_CASES.forEach((testCase, n) => {
      const detector = mode === 'alone' ? new AckDetector({ meaning: false }) : new AckDetector({ gemini: () => ({ apiKey: 'test-key', fetch: reacts }) })
      const decision = playCase(core, detector, testCase, n)
      results.push({ expected: testCase.expected, got: decision.behaviour, set: testCase.set, text: testCase.text, context: testCase.context, failed: decision.failed })
    })
    const design = results.filter((r) => r.set.startsWith('design'))
    const extra = results.filter((r) => r.set.startsWith('extra'))
    const round1 = results.filter((r) => r.set.startsWith('round1'))
    const blind = results.filter((r) => r.set.startsWith('blind'))
    const line = (label: string, rows: typeof results) => {
      const s = score(rows)
      return `${label}: precision ${pct(s.precision)}, recall ${pct(s.recall)}, real turns kept ${pct(s.turnsKept)} (${s.tp} right, ${s.fp} turns taken for acknowledgements, ${s.fn} missed, ${rows.length} cases)`
    }
    const misses = results.filter((r) => r.expected !== r.got).map((r) => `${r.text} [${r.context}] → ${r.got}${r.failed ? ` (${r.failed})` : ''}`)
    report(
      [
        mode === 'alone' ? 'acknowledgements, behaviour alone:' : 'acknowledgements, behaviour with a meaning check to follow:',
        line('  design set', design),
        line('  design, English', design.filter((r) => r.set === 'design-en' || (r.set === 'design-turns' && /[a-z]/i.test(r.text)))),
        line('  design, Chinese', design.filter((r) => r.set === 'design-zh' || (r.set === 'design-turns' && !/[a-z]/i.test(r.text)))),
        line('  extensions', extra),
        line('  round 1 (32 + 32 short questions and answers, 32 new reactions)', round1),
        line('  round 1, English', round1.filter((r) => /[a-z]/i.test(r.text))),
        line('  round 1, Chinese', round1.filter((r) => !/[a-z]/i.test(r.text))),
        line('  blind (48 short turns, 40 reactions; written after the rules)', blind),
        `  wrong: ${misses.join(' · ')}`,
      ].join('\n'),
    )
    // A short answer to a question, a line that grows, and a line the speaker stops for are always turns.
    for (const r of design.filter((r) => r.set === 'design-turns' && r.context !== 'D' && r.context !== 'answered')) expect(r.got).toBe('turn')
    if (mode === 'alone') {
      // Without a meaning check no real turn is swallowed, in any set.
      expect(results.filter((r) => r.expected === 'turn').every((r) => r.got === 'turn')).toBe(true)
    } else {
      // With one to follow, every design reaction is recognised mid-statement (except the bare echo questions —
      // really? 真的吗？ — which are questions, so turns), and every one after a question is a turn.
      expect(design.filter((r) => r.set !== 'design-turns' && !(r.context === 'D' && lineForm(r.text, r.text.match(/[a-z]/i) ? 'en' : 'zh').asks)).every((r) => r.got === r.expected)).toBe(true)
    }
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

  test('a bare echo question is a turn; confirmed a reaction three times by the meaning check, it becomes a habit', async () => {
    resetGeminiAvailability()
    const storage = createMemoryStorage()
    const detector = new AckDetector({ storage, gemini: () => ({ apiKey: 'test-key', fetch: reacts }) })
    const play = (n: number) => {
      const t = n * 10_000
      detector.update({ id: `h${n}`, language: 'en', text: 'So I talked to the landlord this morning,', speechStartMs: t, speechEndMs: t + 3000, atMs: t + 3000 })
      detector.update({ id: `x${n}`, language: 'zh', text: '真的吗？', speechStartMs: t + 3300, speechEndMs: t + 3900, atMs: t + 4000, final: true })
      detector.update({ id: `h${n}b`, language: 'en', text: 'and he said Friday.', speechStartMs: t + 4200, atMs: t + 5000 })
      return detector.decision(`x${n}`)!
    }
    for (let n = 0; n < 3; n++) {
      expect(play(n)).toMatchObject({ kind: 'turn', failed: 'S6' })
      await detector.settle()
    }
    expect(detector.habitCount('zh', '真的吗？')).toBe(3)
    expect(play(3).kind).toBe('ack')
  })

  test('an acknowledgement that is no reaction by form becomes a turn when the meaning check fails', async () => {
    resetGeminiAvailability()
    const down: FetchLike = async () => {
      throw new Error('network down')
    }
    const { core } = createTestCore()
    const play = async (text: string) => {
      const line = core.createLiveLine(`h-${text}`)
      line.updateSaid('我给房东打了三次电话，', { at: 2000 })
      const detector = new AckDetector({ gemini: () => ({ apiKey: 'test-key', fetch: down }) })
      detector.update({ id: 'h', language: 'zh', text: '我给房东打了三次电话，', speechStartMs: 0, speechEndMs: 2000, atMs: 2000 }, line)
      detector.update({ id: 'a', language: 'en', text, speechStartMs: 2300, speechEndMs: 2800, atMs: 2900, final: true })
      detector.update({ id: 'h2', language: 'zh', text: '他一直没接。', speechStartMs: 3200, atMs: 3600 }, line)
      const first = detector.decision('a')?.kind
      await detector.settle()
      return [first, detector.decision('a')?.kind]
    }
    // "totally" needed the meaning check; "oh wow" is a reaction by its form.
    expect(await play('totally')).toEqual(['ack', 'turn'])
    expect(await play('oh wow')).toEqual(['ack', 'ack'])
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
