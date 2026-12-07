/**
 * Every Gemini text call in the core against the real service. Skipped
 * without GEMINI_API_KEY. Each test prints latency (p50 and worst over at
 * least 10 calls) and quality on a hand-checked set, and asserts both.
 *
 *   GEMINI_API_KEY=… bun test src/core/__tests__/gemini-live.test.ts
 *
 * To measure another model through the same code: GEMINI_MODEL=<id>
 * GEMINI_THINKING=<minimal|low|medium|high>. GEMINI_TASKS=translate,replies,enrich,refine
 * runs only those. GEMINI_PACE_MS spaces requests (default 4500, for a free-tier key).
 */
import { describe, expect, test } from 'bun:test'
import { createLearningCore, createMemoryStorage, loadDictionary, type LearningCore } from '../index'
import { Analyzer } from '../analyzer'
import { REFINE_BATCH } from '../refine'
import { GEMINI_PLANS, type GeminiCallRecord, type GeminiTask, type ThinkingLevel } from '../gemini'
import { createSearch } from '../search'
import { judgeChunks } from './chunk-judge'
import { PUNCTUATED, UNPUNCTUATED } from './fixtures/chunk-paragraphs'
import { ENRICH, REPLY_LINES, TRANSLATE_EN, TRANSLATE_ZH } from './fixtures/gemini-cases'
import { BLIND, DEV, TEST } from './fixtures/meanings'
import { report } from './helpers'

const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
const key = env.GEMINI_API_KEY?.trim() ?? ''
const model = env.GEMINI_MODEL?.trim()
const thinking = env.GEMINI_THINKING?.trim() as ThinkingLevel | undefined
/**
 * Minimum time between request starts. A free-tier key allows 15 requests a minute per Flash-Lite model
 * (5 for 3.6 Flash), so by default the calls are spaced 4.5 s apart, as a person's searches would be.
 * The wait is outside every call's timing. GEMINI_PACE_MS=0 on a paid key.
 */
const paceMs = Number(env.GEMINI_PACE_MS ?? 4500)
/** How many of the one-phrase enrichment calls to make (all by default); fewer saves a free-tier daily quota when measuring a model. */
const enrichSingles = Number(env.GEMINI_ENRICH_SINGLES ?? Number.POSITIVE_INFINITY)
const tasks = new Set((env.GEMINI_TASKS ?? 'translate,replies,enrich,refine').split(',').map((task) => task.trim()))
const live = (task: GeminiTask) => test.skipIf(key.length === 0 || !tasks.has(task))

const dictionary = loadDictionary()
const analyzer = new Analyzer(dictionary)
const START = Date.UTC(2026, 11, 7, 9)

declare function setTimeout(callback: () => void, ms: number): unknown
let nextStart = 0
/** Waits until the next request may start under the pace. Outside any request's timing. */
async function pace(): Promise<void> {
  const now = Date.now()
  const at = Math.max(now, nextStart)
  nextStart = at + paceMs
  if (at > now) await new Promise<void>((resolve) => setTimeout(resolve, at - now))
}
const overrides = { ...(model === undefined ? {} : { model }), ...(thinking === undefined ? {} : { thinking }) }

function setup(records: GeminiCallRecord[]): LearningCore {
  return createLearningCore({
    dictionary,
    storage: createMemoryStorage(),
    now: () => START,
    gemini: { apiKey: () => key, onCall: (record) => records.push(record), ...overrides },
  })
}

/** Refines the lines as the app does (one call, batches in parallel), or one batch at a time under a pace. */
async function refineAll(core: LearningCore, ids: readonly string[]): Promise<number> {
  if (paceMs === 0) return core.refineLines(ids)
  let updated = 0
  for (let i = 0; i < ids.length; i += REFINE_BATCH) {
    await pace()
    updated += await core.refineLines(ids.slice(i, i + REFINE_BATCH))
  }
  return updated
}

const percentile = (sorted: readonly number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!

/** Latency of the calls, and which models answered, with each failure's reason. */
function summary(task: GeminiTask, records: readonly GeminiCallRecord[]): { p50: number; worst: number; line: string } {
  const ms = records.map((record) => record.ms).sort((a, b) => a - b)
  const models = new Map<string, number>()
  for (const record of records) if (record.ok) models.set(record.model, (models.get(record.model) ?? 0) + 1)
  const failures = records.flatMap((record) => record.attempts.filter((attempt) => attempt.error !== undefined).map((attempt) => `${attempt.model} ${attempt.error!.kind}`))
  const plan = model === undefined ? GEMINI_PLANS[task].models.map((choice) => `${choice.model}/${choice.thinking}`).join(' → ') : `${model}/${thinking ?? GEMINI_PLANS[task].models[0]!.thinking}`
  const p50 = percentile(ms, 0.5)
  const worst = ms[ms.length - 1]!
  const line = `${records.length} calls (${plan}), p50 ${p50} ms, worst ${worst} ms; answered by ${Array.from(models, ([name, n]) => `${name} ×${n}`).join(', ') || 'none'}${failures.length > 0 ? `; failed attempts: ${failures.join(', ')}` : ''}`
  return { p50, worst, line }
}

describe('Gemini, real service', () => {
  live('translate')('search translation, English → Chinese and Chinese → English', async () => {
    const records: GeminiCallRecord[] = []
    const core = setup([])
    const search = createSearch({ learning: core, storage: createMemoryStorage(), now: () => START, gemini: { apiKey: () => key, onCall: (record) => records.push(record), ...overrides } })
    let enRight = 0
    const misses: string[] = []
    for (const testCase of TRANSLATE_EN) {
      await pace()
      const result = await search.translate(testCase.en)
      if (result.status === 'ok' && result.phrase.direction === 'en-zh' && testCase.zh.test(result.phrase.chinese) && result.phrase.meaning.length > 0) enRight++
      else misses.push(`${testCase.en} → ${result.status === 'ok' ? `${result.phrase.chinese} (${result.phrase.meaning})` : result.status}`)
    }
    let zhRight = 0
    let hello: { literal: string; meaning: string } | undefined
    for (const testCase of TRANSLATE_ZH) {
      await pace()
      const result = await search.translate(testCase.zh)
      if (result.status !== 'ok') {
        misses.push(`${testCase.zh} → ${result.status}`)
        continue
      }
      const { literal, meaning, chinese } = result.phrase
      if (testCase.zh === '你好') hello = { literal, meaning }
      if (chinese === testCase.zh && testCase.literal.test(literal) && testCase.meaning.test(meaning)) zhRight++
      else misses.push(`${testCase.zh} → literal "${literal}", meaning "${meaning}"`)
    }
    const { p50, line } = summary('translate', records)
    report(`Gemini translate: English → Chinese ${enRight}/${TRANSLATE_EN.length}, Chinese → English ${zhRight}/${TRANSLATE_ZH.length}; ${line}${misses.length > 0 ? `\n  misses: ${misses.join('; ')}` : ''}`)
    expect(records.length).toBeGreaterThanOrEqual(10)
    expect(hello?.literal.toLowerCase()).toBe('you good')
    expect(hello?.meaning).toMatch(/^(hello|hi)\b/i)
    expect(enRight).toBeGreaterThanOrEqual(TRANSLATE_EN.length - 1)
    expect(zhRight).toBeGreaterThanOrEqual(TRANSLATE_ZH.length - 2)
    // The owner is waiting: the typical call must be quick.
    expect(p50).toBeLessThan(2500)
  }, 240_000)

  live('replies')('reply suggestions for the last roommate line', async () => {
    const records: GeminiCallRecord[] = []
    const core = setup(records)
    let fits = 0
    const misses: string[] = []
    for (const line of REPLY_LINES) {
      await pace()
      const replies = await core.suggestReplies([{ text: line.zh, language: 'zh', speaker: 'S1' }])
      const fromGemini = replies.filter((reply) => reply.source === 'gemini')
      expect(replies.length).toBeGreaterThanOrEqual(1)
      for (const reply of fromGemini) {
        expect(reply.zh).toMatch(/\p{Script=Han}/u)
        expect(reply.pinyin.length).toBeGreaterThan(0)
      }
      if (fromGemini.length > 0 && fromGemini.some((reply) => line.fits.test(reply.en))) fits++
      else misses.push(`${line.zh} → ${replies.map((reply) => `${reply.zh} (${reply.en}, ${reply.source})`).join(' / ')}`)
    }
    const { p50, line } = summary('replies', records)
    report(`Gemini replies: fitting suggestions for ${fits}/${REPLY_LINES.length} lines; ${line}${misses.length > 0 ? `\n  misses: ${misses.join('; ')}` : ''}`)
    expect(fits).toBeGreaterThanOrEqual(REPLY_LINES.length - 1)
    expect(p50).toBeLessThan(2500)
  }, 240_000)

  live('enrich')('phrase enrichment: literal meaning, real meaning, usage, typical replies', async () => {
    const records: GeminiCallRecord[] = []
    const core = setup(records)
    let right = 0
    let complete = 0
    const misses: string[] = []
    // One phrase per call (ten calls), as after a short conversation, then all ten in one batch.
    const singles = ENRICH.slice(0, enrichSingles)
    for (const testCase of singles) {
      await pace()
      const [meaning] = await core.enrichPhrases([testCase.zh])
      if (meaning === undefined || meaning.source !== 'gemini') {
        misses.push(`${testCase.zh} → ${meaning?.source ?? 'nothing'}`)
        continue
      }
      if (testCase.literal.test(meaning.literal) && testCase.meaning.test(meaning.meaning)) right++
      else misses.push(`${testCase.zh} → literal "${meaning.literal}", meaning "${meaning.meaning}"`)
      if (meaning.usage.length > 0 && meaning.replies.length > 0 && meaning.replies.every((reply) => /\p{Script=Han}/u.test(reply.zh) && reply.en.length > 0)) complete++
    }
    const hello = core.phraseMeaning('你好')
    await pace()
    const batch = await core.enrichPhrases(ENRICH.map((testCase) => testCase.zh))
    let batchRight = 0
    ENRICH.forEach((testCase, i) => {
      const meaning = batch[i]!
      if (meaning.source === 'gemini' && testCase.literal.test(meaning.literal) && testCase.meaning.test(meaning.meaning)) batchRight++
    })
    const { line } = summary('enrich', records)
    report(
      `Gemini enrich: one phrase per call ${right}/${singles.length} right (${complete} with usage and replies), batch of ${ENRICH.length} ${batchRight}/${ENRICH.length}; 你好 → "${hello.literal}" / "${hello.meaning}"; ${line}${misses.length > 0 ? `\n  misses: ${misses.join('; ')}` : ''}`,
    )
    expect(hello.literal.toLowerCase()).toBe('you good')
    expect(hello.meaning).toMatch(/^(hello|hi)\b/i)
    expect(right).toBeGreaterThanOrEqual(singles.length - 1)
    expect(batchRight).toBeGreaterThanOrEqual(ENRICH.length - 1)
    expect(complete).toBeGreaterThanOrEqual(singles.length - 1)
  }, 600_000)

  live('refine')('meaning in sentence: 163 hand-checked words through refineLines', async () => {
    const records: GeminiCallRecord[] = []
    const core = setup(records)
    const all = [...DEV, ...TEST, ...BLIND]
    all.forEach((testCase, i) => core.finalizeUtterance({ id: `m${i}`, time: START + i, speaker: 'S1', language: 'zh', text: testCase.zh, translation: testCase.en }))
    const updated = await refineAll(core, all.map((_, i) => `m${i}`))
    let right = 0
    let fromGemini = 0
    const misses: string[] = []
    all.forEach((testCase, i) => {
      const tokens = analyzer.split(testCase.zh)
      const index = tokens.flatMap((token, k) => (token.text === testCase.word ? [k] : []))[testCase.nth ?? 0]!
      const word = core.wordInLine({ id: `m${i}`, text: testCase.zh }, tokens[index]!.start)
      if (word?.meaningSource === 'gemini') fromGemini++
      if (word !== undefined && word.meaningSource === 'gemini' && testCase.ok.test(word.meaning)) right++
      else misses.push(`${testCase.zh} ${testCase.word} → ${word?.meaning} (${word?.meaningSource})`)
    })
    const { line } = summary('refine', records)
    report(`Gemini meaning in sentence: ${right}/${all.length} right (${fromGemini} from Gemini, ${updated} lines refined); ${line}${misses.length > 0 ? `\n  misses: ${misses.join('; ')}` : ''}`)
    expect(records.length).toBeGreaterThanOrEqual(10)
    expect(updated).toBe(all.length)
    expect(right / all.length).toBeGreaterThanOrEqual(0.93)
  }, 600_000)

  live('refine')('English per chunk: the hand-checked paragraphs through refineLines', async () => {
    const records: GeminiCallRecord[] = []
    const core = setup(records)
    const cases = [...PUNCTUATED, ...UNPUNCTUATED]
    const lines = cases.map((testCase, i) => {
      const zh = testCase.pieces.map(([z]) => z).join('')
      const en = testCase.pieces.map(([, e]) => e).filter((e) => e.length > 0).join(' ')
      core.finalizeUtterance({ id: `c${i}`, time: START + i, speaker: 'S1', language: 'zh', text: zh, translation: en })
      return { testCase, before: core.log.get(`c${i}`)!.chunks! }
    })
    await refineAll(core, cases.map((_, i) => `c${i}`))
    let groups = 0
    let rightBefore = 0
    let rightAfter = 0
    let groupsBefore = 0
    let replaced = 0
    const worse: string[] = []
    lines.forEach(({ testCase, before }, i) => {
      const after = core.log.get(`c${i}`)!.chunks!
      if (after.some((chunk, k) => chunk.english !== before[k]?.english)) replaced++
      const b = judgeChunks(testCase, before)
      const a = judgeChunks(testCase, after)
      groupsBefore += b.groups
      rightBefore += b.right
      groups += a.groups
      rightAfter += a.right
      if (a.right / a.groups < b.right / b.groups) worse.push(`${testCase.name}: ${after.map((chunk) => `[${chunk.english}]`).join(' ')}`)
    })
    const { line } = summary('refine', records)
    report(
      `Gemini chunk English: ${rightAfter}/${groups} chunk groups right after refinement (offline split ${rightBefore}/${groupsBefore}); Gemini's split stored for ${replaced}/${cases.length} lines; ${line}${worse.length > 0 ? `\n  worse than offline: ${worse.join('; ')}` : ''}`,
    )
    expect(rightAfter / groups).toBeGreaterThanOrEqual(rightBefore / groupsBefore)
  }, 600_000)
})
