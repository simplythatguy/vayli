/**
 * The acknowledgement meaning check against the real service (11.11). Skipped
 * without GEMINI_API_KEY, or when GEMINI_TASKS does not name `ack`.
 *
 *   GEMINI_API_KEY=… bun test src/core/__tests__/ack-live.test.ts
 *
 * Plays every case of the test set through the detector with the meaning
 * check on, waits for each answer, and prints precision and recall for
 * behaviour alone and with the meaning check, how often the check changed the
 * behaviour's answer, and its latency. A case calls Gemini only when behaviour
 * did not already make it a turn (the check may only upgrade). GEMINI_PACE_MS
 * spaces the calls (default 4200: a free-tier key allows about 15 a minute).
 * GEMINI_ACK_LIMIT plays only the first N cases.
 */
import { expect, test } from 'bun:test'
import { AckDetector, type AckDecision, type GeminiCallRecord } from '../index'
import { playCase, pct, score } from './ack-run'
import { ACK_CASES } from './fixtures/ack-lines'
import { createTestCore, report } from './helpers'

const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
const key = env.GEMINI_API_KEY?.trim() ?? ''
const paceMs = Number(env.GEMINI_PACE_MS ?? 4200)
const limit = Number(env.GEMINI_ACK_LIMIT ?? Number.POSITIVE_INFINITY)
const tasks = new Set((env.GEMINI_TASKS ?? 'translate,replies,enrich,refine,ack').split(',').map((task) => task.trim()))

declare function setTimeout(callback: () => void, ms: number): unknown
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

test.skipIf(key.length === 0 || !tasks.has('ack'))(
  'acknowledgements with the meaning check (real Gemini)',
  async () => {
    const { core } = createTestCore()
    const aloneCore = createTestCore().core
    const records: GeminiCallRecord[] = []
    const rows: { expected: 'ack' | 'turn'; alone: AckDecision['kind']; behaviour: AckDecision['kind']; final: AckDecision['kind']; set: string; text: string; context: string; verdict?: string; confidence?: number }[] = []
    const cases = ACK_CASES.slice(0, limit)
    for (const [n, testCase] of cases.entries()) {
      const before = records.length
      // Behaviour alone: no meaning check (no key, or the free-tier limit hit).
      const alone = playCase(aloneCore, new AckDetector({ meaning: false }), testCase, n).behaviour
      const detector = new AckDetector({ gemini: () => ({ apiKey: key, onCall: (record) => records.push(record) }) })
      playCase(core, detector, testCase, n)
      await detector.settle()
      const decision = detector.decision(`c${n}`)!
      rows.push({
        expected: testCase.expected,
        alone,
        behaviour: decision.behaviour,
        final: decision.kind,
        set: testCase.set,
        text: testCase.text,
        context: testCase.context,
        ...(decision.judged === undefined ? {} : { verdict: decision.judged.verdict, confidence: decision.judged.confidence }),
      })
      if (records.length > before) await sleep(paceMs)
    }
    const calls = records.filter((record) => record.task === 'ack')
    const ms = calls.filter((record) => record.ok).map((record) => record.ms).sort((a, b) => a - b)
    const failed = calls.filter((record) => !record.ok)
    const models = new Map<string, number>()
    for (const call of calls) models.set(call.model, (models.get(call.model) ?? 0) + 1)
    const lines: string[] = []
    for (const [label, filter] of [
      ['design set (106 lines, 201 cases)', (r: (typeof rows)[number]) => r.set.startsWith('design')],
      ['extensions (56 cases)', (r: (typeof rows)[number]) => r.set.startsWith('extra')],
      ['round 1 (64 short questions and answers, 32 reactions)', (r: (typeof rows)[number]) => r.set.startsWith('round1')],
      ['blind (48 short turns, 40 reactions)', (r: (typeof rows)[number]) => r.set.startsWith('blind')],
      ['all', () => true],
    ] as const) {
      const subset = rows.filter(filter)
      const alone = score(subset.map((r) => ({ expected: r.expected, got: r.alone })))
      const stage = score(subset.map((r) => ({ expected: r.expected, got: r.behaviour })))
      const checked = score(subset.map((r) => ({ expected: r.expected, got: r.final })))
      const changed = subset.filter((r) => r.behaviour !== r.final).length
      lines.push(
        `  ${label}: behaviour alone precision ${pct(alone.precision)} recall ${pct(alone.recall)} turns kept ${pct(alone.turnsKept)}; behaviour before the check ${pct(stage.precision)} / ${pct(stage.recall)} / ${pct(stage.turnsKept)}; with the meaning check precision ${pct(checked.precision)} recall ${pct(checked.recall)} turns kept ${pct(checked.turnsKept)}; changed ${changed} of ${subset.filter((r) => r.verdict !== undefined).length} judged`,
      )
    }
    const wrong = rows.filter((r) => r.final !== r.expected).map((r) => `${r.text} [${r.context}] → ${r.final}${r.verdict === undefined ? '' : ` (${r.verdict} ${r.confidence})`}`)
    report(
      [
        'acknowledgements, meaning check (Gemini):',
        ...lines,
        `  calls ${calls.length}, failed ${failed.length}${failed.length > 0 ? ` (${failed.map((f) => f.error?.kind).join(', ')})` : ''}; models ${[...models].map(([m, c]) => `${m} ×${c}`).join(', ')}`,
        `  latency p50 ${ms[Math.floor(ms.length / 2)] ?? '-'} ms, p90 ${ms[Math.floor(ms.length * 0.9)] ?? '-'} ms, worst ${ms[ms.length - 1] ?? '-'} ms`,
        `  still wrong: ${wrong.join(' · ')}`,
      ].join('\n'),
    )
    const design = rows.filter((r) => r.set.startsWith('design'))
    const checked = score(design.map((r) => ({ expected: r.expected, got: r.final })))
    // The meaning check can only turn acknowledgements into turns: answers after a question stay turns.
    expect(design.filter((r) => r.context === 'Q').every((r) => r.final === 'turn')).toBe(true)
    // Whatever the service does, no real turn is swallowed (an unsure line whose check fails is a turn).
    expect(score(rows.map((r) => ({ expected: r.expected, got: r.final }))).turnsKept).toBeGreaterThan(0.95)
    // Recall depends on the check answering: asserted only when most calls did (a free-tier quota or a 503 is reported above).
    if (calls.length > 0 && failed.length / calls.length < 0.2) expect(checked.recall).toBeGreaterThan(0.85)
  },
  45 * 60_000,
)
