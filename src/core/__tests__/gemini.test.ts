import { describe, expect, test } from 'bun:test'
import { GEMINI_PLANS, recentGeminiCalls, requestJson, resetGeminiAvailability, type FetchLike, type GeminiCallRecord, type GeminiOptions } from '../gemini'

interface Sent {
  readonly url: string
  readonly headers: Record<string, string>
  readonly body: { contents: { parts: { text: string }[] }[]; generationConfig: Record<string, unknown> }
}

type Answer = { status: number; body: unknown } | 'hang' | 'throw'

const ok = (value: unknown, extra: Record<string, unknown> = {}): Answer => ({
  status: 200,
  body: { candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] }, finishReason: 'STOP', ...extra }] },
})

/** A fetch that answers from a script, one entry per request, and records what was sent. */
function scripted(answers: Answer[], sent: Sent[] = []): FetchLike {
  return async (url, init) => {
    sent.push({ url, headers: init.headers, body: JSON.parse(init.body) as Sent['body'] })
    const answer = answers.shift() ?? 'throw'
    if (answer === 'hang') return new Promise(() => {})
    if (answer === 'throw') throw new Error('network down')
    return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, json: async () => answer.body }
  }
}

const parseWord = (value: unknown) => {
  const word = (value as { word?: unknown } | null)?.word
  return typeof word === 'string' && word.length > 0 ? word : undefined
}
const schema = { type: 'object', properties: { word: { type: 'string' } }, required: ['word'] }

async function call(answers: Answer[], options: Partial<GeminiOptions> = {}, sent: Sent[] = []) {
  resetGeminiAvailability()
  const records: GeminiCallRecord[] = []
  const result = await requestJson(
    { task: 'translate', prompt: 'p', schema, parse: parseWord },
    { apiKey: 'test-key', fetch: scripted(answers, sent), onCall: (record) => records.push(record), ...options },
  )
  return { result, records, sent }
}

const quota = { status: 429, body: { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 20, model: x, description: Generate content requests per day limit exceeded on Free Tier.', details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }, { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '3600s' }] } } }

describe('Gemini client', () => {
  test('sends structured output with a schema, the plan\'s thinking level and output limit, and the key in a header only', async () => {
    const { result, sent } = await call([ok({ word: '你好' })])
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value).toBe('你好')
    const plan = GEMINI_PLANS.translate
    expect(sent[0]!.url).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${plan.models[0]!.model}:generateContent`)
    expect(sent[0]!.url).not.toContain('test-key')
    expect(sent[0]!.headers['x-goog-api-key']).toBe('test-key')
    expect(sent[0]!.body.generationConfig).toEqual({
      responseMimeType: 'application/json',
      responseJsonSchema: schema,
      maxOutputTokens: plan.maxOutputTokens,
      thinkingConfig: { thinkingLevel: plan.models[0]!.thinking },
    })
  })

  test('retries once on a transient failure, then gives up with the reason', async () => {
    const once = await call([{ status: 503, body: { error: { code: 503, message: 'overloaded' } } }, ok({ word: '好' })])
    expect(once.result.ok).toBe(true)
    expect(once.records[0]!.attempts.map((a) => a.error?.kind ?? 'ok')).toEqual(['server', 'ok'])

    const twice = await call(['throw', 'throw', ok({ word: '好' })])
    expect(twice.result.ok).toBe(false)
    if (!twice.result.ok) expect(twice.result.error.kind).toBe('network')
    expect(twice.sent).toHaveLength(2)
  })

  test('a request that hangs is cut at the per-request limit and retried', async () => {
    const started = Date.now()
    const { result, records } = await call(['hang', ok({ word: '好' })], {}, [])
    // Not the real 3.5 s: the plan's attemptMs is what bounds it, so measure that the retry happened.
    expect(result.ok).toBe(true)
    expect(records[0]!.attempts.map((a) => a.error?.kind ?? 'ok')).toEqual(['timeout', 'ok'])
    expect(Date.now() - started).toBeGreaterThanOrEqual(GEMINI_PLANS.translate.attemptMs - 50)
  }, 15_000)

  test('the whole call respects the time budget', async () => {
    const started = Date.now()
    const { result } = await call(['hang', 'hang'], { timeoutMs: 150 })
    expect(Date.now() - started).toBeLessThan(400)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.kind).toBe('timeout')
  })

  test('a daily quota or a retired model moves to the next model, and is remembered', async () => {
    resetGeminiAvailability()
    const sent: Sent[] = []
    const options: GeminiOptions = { apiKey: 'test-key', fetch: scripted([quota, ok({ word: '一' }), ok({ word: '二' })], sent) }
    const first = await requestJson({ task: 'translate', prompt: 'p', schema, parse: parseWord }, options)
    const second = await requestJson({ task: 'translate', prompt: 'p', schema, parse: parseWord }, options)
    const [primary, fallback] = GEMINI_PLANS.translate.models.map((choice) => choice.model)
    expect(first.ok && second.ok).toBe(true)
    expect(first.record.attempts.map((a) => [a.model, a.error?.kind ?? 'ok'])).toEqual([
      [primary, 'quota'],
      [fallback, 'ok'],
    ])
    // The second call goes straight to the model that answers.
    expect(sent.map((s) => s.url.includes(`/${fallback}:`))).toEqual([false, true, true])

    const retired = await call([{ status: 404, body: { error: { code: 404, message: 'This model is no longer available to new users.' } } }, ok({ word: '三' })])
    expect(retired.result.ok).toBe(true)
    expect(retired.records[0]!.attempts.map((a) => a.error?.kind ?? 'ok')).toEqual(['unavailable', 'ok'])
  })

  test('a per-minute limit that will not clear in time moves to the next model at once', async () => {
    const perMinute = { status: 429, body: { error: { code: 429, message: 'Quota exceeded … limit: 5, model: x, description: Generate content requests per minute limit exceeded on Free Tier.', details: [{ violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }] }, { retryDelay: '31s' }] } } }
    const started = Date.now()
    const { result, records } = await call([perMinute, ok({ word: '好' })])
    expect(result.ok).toBe(true)
    expect(records[0]!.attempts.map((a) => a.error?.kind ?? 'ok')).toEqual(['rate-limited', 'ok'])
    expect(Date.now() - started).toBeLessThan(1000)
  })

  test('a wrong key or a bad request is not retried', async () => {
    const { result, sent } = await call([{ status: 400, body: { error: { code: 400, message: 'API key not valid.' } } }, ok({ word: '好' })])
    expect(sent).toHaveLength(1)
    expect(result.ok).toBe(false)
    if (!result.ok) expect([result.error.kind, result.error.status, result.error.message]).toEqual(['rejected', 400, 'API key not valid.'])
  })

  test('validates the answer: not JSON, the wrong shape, cut off or blocked are failures with a reason', async () => {
    const kinds = async (answers: Answer[]) => {
      const { result } = await call(answers, { timeoutMs: 100 })
      return result.ok ? 'ok' : result.error.kind
    }
    expect(await kinds([{ status: 200, body: { candidates: [{ content: { parts: [{ text: 'not json' }] } }] } }])).toBe('bad-json')
    expect(await kinds([ok({ other: 1 })])).toBe('invalid')
    expect(await kinds([ok({ word: '好' }, { finishReason: 'MAX_TOKENS' })])).toBe('truncated')
    expect(await kinds([{ status: 200, body: { promptFeedback: { blockReason: 'SAFETY' } } }])).toBe('blocked')
    // Thought parts are not part of the answer.
    const thought = { status: 200, body: { candidates: [{ content: { parts: [{ text: 'thinking…', thought: true }, { text: '{"word":"好"}' }] } }] } }
    expect(await kinds([thought])).toBe('ok')
  })

  test('every call lands in the debug log; no key sends nothing and never throws from a bad hook', async () => {
    const before = recentGeminiCalls().length
    await call([ok({ word: '好' })], { onCall: () => { throw new Error('bad hook') } })
    expect(recentGeminiCalls().length).toBeGreaterThan(Math.min(before, 49))
    const last = recentGeminiCalls()[recentGeminiCalls().length - 1]!
    expect([last.task, last.ok]).toEqual(['translate', true])
    const sent: Sent[] = []
    const none = await requestJson({ task: 'refine', prompt: 'p', schema, parse: parseWord }, { apiKey: '  ', fetch: scripted([ok({ word: 'x' })], sent) })
    expect(sent).toHaveLength(0)
    expect(none.ok ? 'ok' : none.error.kind).toBe('no-key')
  })
})
