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

  test('a short line that asks for or gives something is a turn (S6); an echo question is not: grammar, in both languages', () => {
    for (const text of ['多少钱？', '谁啊？', '几点来？', '贵不贵？', '你去吗？', '六点', '不是这个', '在我房间', '用我的吧', '别买了', '我来付', '今天吗？', '坏了吗？', '明早吗？', '多少钱', '好不好？', '还是明天？']) expect([text, lineForm(text, 'zh').turn]).toEqual([text, true])
    for (const text of ['how much?', 'who?', 'which one?', 'tomorrow?', 'two hundred?', 'Tuesday', 'the blue one', 'use mine', 'call him now', "it's in my room", 'I already paid', 'did you pay?', 'how much', 'is it far?', 'tea or coffee?']) expect([text, lineForm(text, 'en').turn]).toEqual([text, true])
    // A bare echo or tag question only echoes or weighs what was said: a reaction candidate, not a turn by form.
    for (const text of ['真的吗？', '是吗', '是不是？', '真的假的？', '不会吧？', '哦，是吗？']) expect([text, lineForm(text, 'zh').turn, lineForm(text, 'zh').echo]).toEqual([text, false, true])
    for (const text of ['really?', 'seriously?', 'is it?', 'did he?', 'oh really?', 'wait, really?']) expect([text, lineForm(text, 'en').turn, lineForm(text, 'en').echo]).toEqual([text, false, true])
    expect([lineForm('你去吗？', 'zh').echo, lineForm('how much?', 'en').echo, lineForm('好吗？', 'zh').echo, lineForm('you coming?', 'en').echo]).toEqual([false, false, false, false])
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
    const round2 = results.filter((r) => r.set === 'round2-echo' || r.set === 'round2-turn')
    const unsure = results.filter((r) => r.set === 'round2-unsure')
    const round3 = results.filter((r) => r.set.startsWith('round3'))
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
        line('  blind (48 short turns, 40 reactions; written after the S6 rules; the round-2 content classes were written against its 12 misses)', blind),
        line('  round 2 (32 echo questions mid-statement and into a pause, 32 short real questions)', round2),
        line('  round 2, English', round2.filter((r) => /[a-z]/i.test(r.text))),
        line('  round 2, Chinese', round2.filter((r) => !/[a-z]/i.test(r.text))),
        line('  round 3 blind (48 short turns, 40 reactions; written after the round-2 content classes, untuned)', round3),
        line('  round 3, English', round3.filter((r) => /[a-z]/i.test(r.text))),
        line('  round 3, Chinese', round3.filter((r) => !/[a-z]/i.test(r.text))),
        `  round 2, unsure by form (reported only): ${unsure.map((r) => `${r.text} [${r.context}] → ${r.got}`).join(' · ')}`,
        `  wrong: ${misses.filter((m) => !unsure.some((r) => m.startsWith(`${r.text} [`))).join(' · ')}`,
      ].join('\n'),
    )
    // A short answer to a question, a line that grows, and a line the speaker stops for are always turns.
    for (const r of design.filter((r) => r.set === 'design-turns' && r.context !== 'D' && r.context !== 'answered')) expect(r.got).toBe('turn')
    // Echo questions: a reaction while the speaker goes on, a turn into a pause; real short questions always turns.
    for (const r of round2) expect([r.text, r.context, r.got]).toEqual([r.text, r.context, r.expected])
    if (mode === 'alone') {
      // Without a meaning check no real turn is swallowed, in any set.
      expect(results.filter((r) => r.expected === 'turn').every((r) => r.got === 'turn')).toBe(true)
    } else {
      // With one to follow, every design reaction is recognised mid-statement (the echo questions really?, 真的吗,
      // 是吗 among them), and every one after a question is a turn.
      expect(design.filter((r) => r.set !== 'design-turns').every((r) => r.got === r.expected)).toBe(true)
    }
  })

  test('a meaning check that cannot be reached is not waited on twice: no network or a daily quota, then short lines are decided without it', async () => {
    const offline: FetchLike = async () => {
      throw new Error('The Internet connection appears to be offline.')
    }
    const daily: FetchLike = async () => ({
      ok: false,
      status: 429,
      json: async () => ({ error: { code: 429, message: 'You exceeded your current quota.', status: 'RESOURCE_EXHAUSTED', details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } }),
    })
    const lines = ACK_CASES.filter((c) => c.set === 'round3-turn' && !lineForm(c.text, c.language).turn).slice(0, 6)
    expect(lines.length).toBe(6)
    for (const fetch of [offline, daily]) {
      resetGeminiAvailability()
      const { core } = createTestCore()
      const drawn: string[] = []
      for (const [n, testCase] of lines.entries()) {
        const detector = new AckDetector({ gemini: () => ({ apiKey: 'test-key', fetch }) })
        const first = playCase(core, detector, testCase, n)
        await detector.settle()
        // Nothing is lost: a line drawn on the promise of a check becomes a turn when the check fails.
        expect(detector.decision(`c${n}`)!.kind).toBe('turn')
        if (first.behaviour === 'ack') drawn.push(testCase.text)
      }
      // Only the first line waited on the check; once it failed, the next ones were turns at once (S7).
      expect(drawn).toEqual([lines[0]!.text])
    }
    resetGeminiAvailability()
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

  test('an echo question is a reaction while the speaker goes on and a turn into a pause; the meaning check can make it a turn', async () => {
    resetGeminiAvailability()
    const content: FetchLike = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"verdict":"content","confidence":0.8}' }] } }] }) })
    const play = (detector: AckDetector, text: string, goesOn: boolean) => {
      detector.update({ id: 'h', language: 'en', text: 'So I talked to the landlord this morning,', speechStartMs: 0, speechEndMs: 3000, atMs: 3000 })
      detector.update({ id: 'x', language: 'zh', text, speechStartMs: 3300, speechEndMs: 3900, atMs: 4000, final: true })
      if (goesOn) detector.update({ id: 'h2', language: 'en', text: 'and he said Friday.', speechStartMs: 4200, atMs: 5000 })
      else detector.tick(5000)
      return detector.decision('x')!
    }
    // No meaning check (no key, limit hit): behaviour alone decides.
    for (const text of ['真的吗？', '是吗？', '不会吧？']) {
      expect([text, play(new AckDetector({ meaning: false }), text, true).kind]).toEqual([text, 'ack'])
      expect([text, play(new AckDetector({ meaning: false }), text, false)]).toMatchObject([text, { kind: 'turn', failed: 'S4' }])
    }
    // A question that asks for something is a turn at once, whatever the speaker does.
    expect(play(new AckDetector({ meaning: false }), '多少钱？', true)).toMatchObject({ kind: 'turn', failed: 'S6' })
    // With a meaning check: "react" keeps the reaction (and counts a habit); "content" makes it a turn.
    const storage = createMemoryStorage()
    const confirmed = new AckDetector({ storage, gemini: () => ({ apiKey: 'test-key', fetch: reacts }) })
    expect(play(confirmed, '真的吗？', true).kind).toBe('ack')
    await confirmed.settle()
    expect(confirmed.decision('x')!.kind).toBe('ack')
    expect(confirmed.habitCount('zh', '真的吗？')).toBe(1)
    const asked = new AckDetector({ gemini: () => ({ apiKey: 'test-key', fetch: content }) })
    expect(play(asked, '真的吗？', true).kind).toBe('ack')
    await asked.settle()
    expect(asked.decision('x')).toMatchObject({ kind: 'turn', upgraded: true })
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

describe('why the meaning check cannot answer (the Latency page, round 4)', () => {
  const quota: FetchLike = async () => ({
    ok: false,
    status: 429,
    json: async () => ({ error: { code: 429, message: 'Quota exceeded, limit: 0', details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } }),
  })
  const offline: FetchLike = async () => {
    throw new Error('The Internet connection appears to be offline.')
  }

  test('no key; on; the day\'s quota used up; offline', async () => {
    resetGeminiAvailability()
    expect(new AckDetector({ gemini: () => ({ apiKey: '' }) }).meaningState()).toBe('no-key')
    expect(new AckDetector({ gemini: () => ({ apiKey: 'k1' }) }).meaningState()).toBeUndefined()
    for (const [fetch, state] of [[quota, 'quota'], [offline, 'offline']] as const) {
      resetGeminiAvailability()
      const acks = new AckDetector({ gemini: () => ({ apiKey: `key-${state}`, fetch }) })
      acks.reaction({ reactionId: `r-${state}`, language: 'en', text: 'Totally.', holderLanguage: 'zh', startMs: 0, endMs: 400, decision: 'pending' }, undefined, { own: true })
      await acks.settle()
      expect(acks.meaningState()).toBe(state)
    }
    resetGeminiAvailability()
  })
})
