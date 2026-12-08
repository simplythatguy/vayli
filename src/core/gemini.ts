/**
 * Gemini text client over `fetch`: `generateContent` with a JSON schema
 * (structured output), one plan per kind of call (model, thinking, output
 * limit, time budget), validation of what comes back, one retry on a
 * transient failure, and a fall back to the next model when a model is not
 * available to the key. Nothing here ever rejects: every failure comes back as
 * a `GeminiFailure` so callers can fall back to offline data, and every call is
 * recorded in `recentGeminiCalls()` and passed to `GeminiOptions.onCall`.
 */

export interface FetchResponseLike {
  readonly ok: boolean
  readonly status: number
  json(): Promise<unknown>
}

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: unknown },
) => Promise<FetchResponseLike>

/** The kinds of Gemini text call the core makes. Each has its own plan in `GEMINI_PLANS`. */
export type GeminiTask = 'translate' | 'replies' | 'enrich' | 'refine' | 'ack'

export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high'

export interface GeminiModelChoice {
  readonly model: string
  /** `thinkingConfig.thinkingLevel`. Gemini 4 and 3.8 Flash accept `low` and up; Flash-Lite and 3.6 Flash also accept `minimal`. */
  readonly thinking: ThinkingLevel
}

export interface GeminiPlan {
  /** In order of preference. The next one is used when a model is not available to the key (no quota on its tier, retired). */
  readonly models: readonly GeminiModelChoice[]
  /** `maxOutputTokens`. Thought tokens count against it. */
  readonly maxOutputTokens: number
  /** One request gives up after this long (it is then retried once if the budget allows). */
  readonly attemptMs: number
  /** The whole call, retries included, gives up after this long. */
  readonly timeoutMs: number
  /** Wait before the retry (doubled with jitter, or the server's own retry delay when it fits). */
  readonly backoffMs: number
}

/**
 * Every Gemini text call's settings, in one place. Measured 2026-12-07 with a
 * free-tier key through the core's own code (`src/core/__tests__/gemini-live.test.ts`;
 * full table in `docs/learning-core.md` § Gemini). Latency is p50 / worst of
 * the whole call; quality is on the hand-checked sets in `__tests__/fixtures`.
 *
 * Flash-Lite 3.5 comes first everywhere because it was the fastest AND scored
 * as high as anything that answered: on meaning-in-sentence it got 161/163 at
 * 2.7 s p50, where 3.6 Flash got 159/163 at 8.3 s, Gemini 4 Hydrogen 71/72 on
 * the 6 of 14 batches it answered (26 s p50, many 503s), and 3.8 Flash
 * (`gemini-flash-latest`, the old default) answered none of 14 (503 "high
 * demand", timeouts, then its 20-a-day free quota). The Pro and Gemini 4
 * Neon/Carbon models have no free-tier quota and are unmeasured.
 */
export const GEMINI_PLANS: Readonly<Record<GeminiTask, GeminiPlan>> = {
  // Search: the owner submitted a phrase and is waiting.
  // 3.5 Flash-Lite/minimal: 24/24 right, p50 810 ms, worst 1,038 ms. 3.1 Flash-Lite/minimal: 24/24, p50 1,581 ms, worst 5,164 ms.
  translate: {
    models: [
      { model: 'gemini-3.5-flash-lite', thinking: 'minimal' },
      { model: 'gemini-3.1-flash-lite', thinking: 'minimal' },
    ],
    maxOutputTokens: 1024,
    attemptMs: 3500,
    timeoutMs: 8000,
    backoffMs: 250,
  },
  // Reply suggestions: the owner is waiting.
  // 3.5 Flash-Lite/minimal: fitting replies for 10/10 lines, p50 919 ms, worst 2,487 ms. 3.1 Flash-Lite: 10/10, p50 999 ms, worst 3,206 ms.
  replies: {
    models: [
      { model: 'gemini-3.5-flash-lite', thinking: 'minimal' },
      { model: 'gemini-3.1-flash-lite', thinking: 'minimal' },
    ],
    maxOutputTokens: 1024,
    attemptMs: 3500,
    timeoutMs: 8000,
    backoffMs: 250,
  },
  // Phrase meanings, in the background. 3.5 Flash-Lite/low: 10/10 one per call and 10/10 as one batch of 10,
  // every one with a usage note and replies, p50 890 ms, worst 3,283 ms. 3.6 Flash/low: 2/2 before its daily quota.
  enrich: {
    models: [
      { model: 'gemini-3.5-flash-lite', thinking: 'low' },
      { model: 'gemini-3.6-flash', thinking: 'low' },
    ],
    maxOutputTokens: 8192,
    attemptMs: 30_000,
    timeoutMs: 60_000,
    backoffMs: 1000,
  },
  // Acknowledgement or turn (calm-transcript 11.11): one short line in its context, answered while the screen waits
  // for the chunk to close (usually 1–3 s). Off the audio path; it may only upgrade an acknowledgement into a turn.
  // Measured 2026-12-07: see docs/learning-core.md § Acknowledgements.
  ack: {
    models: [
      { model: 'gemini-3.5-flash-lite', thinking: 'minimal' },
      { model: 'gemini-3.1-flash-lite', thinking: 'minimal' },
    ],
    maxOutputTokens: 256,
    attemptMs: 2500,
    timeoutMs: 4000,
    backoffMs: 250,
  },
  // Meaning of each word in its sentence and English per chunk, in the background, 12 lines a request.
  // 3.5 Flash-Lite/low: 161/163 words, chunk English 52/52 groups, p50 2.7 s. /minimal: 160/163, same speed.
  // 3.6 Flash/low: 159/163, 50/52, p50 8.3 s, worst 16 s.
  refine: {
    models: [
      { model: 'gemini-3.5-flash-lite', thinking: 'low' },
      { model: 'gemini-3.6-flash', thinking: 'low' },
    ],
    maxOutputTokens: 8192,
    attemptMs: 30_000,
    timeoutMs: 60_000,
    backoffMs: 1000,
  },
}

export interface GeminiOptions {
  /** The owner's Gemini API key. Without it nothing is sent. */
  readonly apiKey?: string
  /** Defaults to the runtime's global `fetch`. */
  readonly fetch?: FetchLike
  /** Use this one model for every call instead of the plans' models (for tests and measuring). */
  readonly model?: string
  /** With `model`: its thinking level. Default: the plan's first model's level. */
  readonly thinking?: ThinkingLevel
  /** Overrides the plan's whole-call time budget (and caps each request by it). */
  readonly timeoutMs?: number
  /** Called once per call with what happened, for a debug log. Must not throw (if it does, it is ignored). */
  readonly onCall?: (record: GeminiCallRecord) => void
}

/** Kept for callers that read it: the plans in `GEMINI_PLANS` now choose the model per call. */
export const DEFAULT_GEMINI_TEXT_MODEL = GEMINI_PLANS.translate.models[0]!.model

export type GeminiFailureKind =
  /** No key set: nothing was sent. */
  | 'no-key'
  /** No `fetch` in this runtime. */
  | 'no-fetch'
  /** The request or the whole call ran out of time. */
  | 'timeout'
  /** fetch threw (no network, DNS, TLS). */
  | 'network'
  /** 429 that clears soon (requests per minute). Retried. */
  | 'rate-limited'
  /** 429 for a daily quota, or a limit of 0 on the key's tier: the next model is tried. */
  | 'quota'
  /** 404: the model does not exist or is retired for this key: the next model is tried. */
  | 'unavailable'
  /** 500, 503, 504. Retried. */
  | 'server'
  /** 400, 401, 403 and other 4xx: the request or the key is wrong. Not retried. */
  | 'rejected'
  /** Safety block, or no candidate. */
  | 'blocked'
  /** The reply ran into `maxOutputTokens`. */
  | 'truncated'
  /** The reply was not JSON. Retried. */
  | 'bad-json'
  /** JSON that does not have the asked-for shape. Retried. */
  | 'invalid'

export interface GeminiFailure {
  readonly kind: GeminiFailureKind
  readonly status?: number
  /** Google's message or the thrown error, shortened. */
  readonly message?: string
}

export interface GeminiAttempt {
  readonly model: string
  readonly ms: number
  readonly error?: GeminiFailure
}

export interface GeminiCallRecord {
  readonly task: GeminiTask
  readonly at: number
  readonly ok: boolean
  /** The model that answered (or the last one tried). */
  readonly model: string
  readonly ms: number
  readonly attempts: readonly GeminiAttempt[]
  readonly error?: GeminiFailure
}

export type GeminiResult<T> =
  | { readonly ok: true; readonly value: T; readonly record: GeminiCallRecord }
  | { readonly ok: false; readonly error: GeminiFailure; readonly record: GeminiCallRecord }

export interface GeminiRequest<T> {
  readonly task: GeminiTask
  readonly prompt: string
  /** JSON Schema (`responseJsonSchema`). */
  readonly schema: object
  /** Checks and cleans the parsed JSON; `undefined` means it is not usable. */
  readonly parse: (value: unknown) => T | undefined
}

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/'
const LOG_SIZE = 50

declare function setTimeout(callback: () => void, ms: number): unknown
declare function clearTimeout(handle: unknown): void

const clock = (): number => {
  const performance = (globalThis as { performance?: { now(): number } }).performance
  return performance !== undefined ? performance.now() : Date.now()
}

function globalFetch(): FetchLike | undefined {
  const candidate = (globalThis as { fetch?: unknown }).fetch
  return typeof candidate === 'function' ? (candidate as FetchLike) : undefined
}

const log: GeminiCallRecord[] = []

/** The last 50 Gemini calls, oldest first: task, model, time, attempts and any failure. For a debug screen and tests. */
export function recentGeminiCalls(): readonly GeminiCallRecord[] {
  return log.slice()
}

/**
 * Models this key cannot use right now, until when (ms since epoch). A daily
 * quota or a retired model is remembered so the next call goes straight to a
 * model that answers instead of paying a round trip to learn it again.
 */
const unavailableUntil = new Map<string, number>()

/** After a call that could not reach Google at all (no network, or no answer in its budget), how long to stop asking. */
export const OFFLINE_HOLD_MS = 30_000

const keyed = (apiKey: string, model: string) => `${apiKey.slice(-6)}\u0000${model}`

function shorten(text: string, max = 300): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? flat.slice(0, max - 1) + '…' : flat
}

interface ErrorBody {
  readonly error?: {
    readonly code?: number
    readonly message?: string
    readonly status?: string
    readonly details?: readonly { readonly '@type'?: string; readonly retryDelay?: string; readonly violations?: readonly { readonly quotaId?: string }[] }[]
  }
}

/** Classifies an HTTP error reply. Returns the failure and, for a 429, the server's retry delay in ms. */
function httpFailure(status: number, body: unknown): { failure: GeminiFailure; retryMs?: number } {
  const error = (body as ErrorBody | undefined)?.error
  const message = typeof error?.message === 'string' ? shorten(error.message) : undefined
  const base = { status, ...(message === undefined ? {} : { message }) }
  if (status === 429) {
    const details = Array.isArray(error?.details) ? error!.details! : []
    const quotaIds = details.flatMap((detail) => (Array.isArray(detail.violations) ? detail.violations.map((violation: { readonly quotaId?: string }) => violation.quotaId ?? '') : []))
    const delay = details.map((detail) => detail.retryDelay).find((value): value is string => typeof value === 'string')
    const retryMs = delay !== undefined && /^\d+(\.\d+)?s$/.test(delay) ? Math.round(parseFloat(delay) * 1000) : undefined
    const text = error?.message ?? ''
    // Google lists the quotas that were exceeded. A daily one (or a limit of 0 on the key's tier) will not clear in time to retry.
    const daily = quotaIds.length > 0 ? quotaIds.some((id) => /PerDay/i.test(id)) || /limit: 0\b/.test(text) : /per day|limit: 0\b/i.test(text)
    return { failure: { kind: daily ? 'quota' : 'rate-limited', ...base }, ...(retryMs === undefined ? {} : { retryMs }) }
  }
  if (status === 404) return { failure: { kind: 'unavailable', ...base } }
  if (status === 408 || status >= 500) return { failure: { kind: status === 408 ? 'timeout' : 'server', ...base } }
  return { failure: { kind: 'rejected', ...base } }
}

interface Candidate {
  readonly finishReason?: string
  readonly content?: { readonly parts?: readonly { readonly text?: string; readonly thought?: boolean }[] }
}

/** Reads the answer text out of a `generateContent` reply, skipping thought parts. */
function answerText(payload: unknown): { text: string } | { failure: GeminiFailure } {
  const reply = payload as { candidates?: readonly Candidate[]; promptFeedback?: { blockReason?: string } } | undefined
  const candidate = reply?.candidates?.[0]
  if (candidate === undefined) return { failure: { kind: 'blocked', message: reply?.promptFeedback?.blockReason ?? 'no candidate' } }
  const text = (candidate.content?.parts ?? [])
    .filter((part) => part.thought !== true)
    .map((part) => part.text ?? '')
    .join('')
  if (candidate.finishReason === 'MAX_TOKENS') return { failure: { kind: 'truncated', message: `MAX_TOKENS after ${text.length} characters` } }
  if (text.trim().length === 0) return { failure: { kind: 'blocked', message: candidate.finishReason ?? 'empty answer' } }
  return { text }
}

const RETRIED: ReadonlySet<GeminiFailureKind> = new Set(['timeout', 'network', 'rate-limited', 'server', 'bad-json', 'invalid', 'truncated'])
const NEXT_MODEL: ReadonlySet<GeminiFailureKind> = new Set(['quota', 'unavailable'])

interface AttemptResult<T> {
  readonly value?: T
  readonly error?: GeminiFailure
  readonly retryMs?: number
}

async function attempt<T>(
  fetchImpl: FetchLike,
  apiKey: string,
  choice: GeminiModelChoice,
  request: GeminiRequest<T>,
  maxOutputTokens: number,
  timeoutMs: number,
): Promise<AttemptResult<T>> {
  const body = JSON.stringify({
    contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseJsonSchema: request.schema,
      maxOutputTokens,
      thinkingConfig: { thinkingLevel: choice.thinking },
    },
  })
  const AbortControllerImpl = (globalThis as { AbortController?: new () => { signal: unknown; abort(): void } }).AbortController
  const controller = AbortControllerImpl === undefined ? undefined : new AbortControllerImpl()
  let timer: unknown
  const timedOut = new Promise<AttemptResult<T>>((resolve) => {
    timer = setTimeout(() => {
      controller?.abort()
      resolve({ error: { kind: 'timeout', message: `no answer in ${timeoutMs} ms` } })
    }, timeoutMs)
  })
  const request_ = (async (): Promise<AttemptResult<T>> => {
    let response: FetchResponseLike
    try {
      response = await fetchImpl(`${ENDPOINT}${encodeURIComponent(choice.model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body,
        ...(controller === undefined ? {} : { signal: controller.signal }),
      })
    } catch (error) {
      return { error: { kind: 'network', message: shorten(String(error)) } }
    }
    let payload: unknown
    try {
      payload = await response.json()
    } catch (error) {
      return response.ok ? { error: { kind: 'bad-json', status: response.status, message: shorten(String(error)) } } : { error: httpFailure(response.status, undefined).failure }
    }
    if (!response.ok) {
      const { failure, retryMs } = httpFailure(response.status, payload)
      return { error: failure, ...(retryMs === undefined ? {} : { retryMs }) }
    }
    const answer = answerText(payload)
    if ('failure' in answer) return { error: answer.failure }
    let json: unknown
    try {
      json = JSON.parse(answer.text)
    } catch {
      return { error: { kind: 'bad-json', message: shorten(answer.text, 120) } }
    }
    let value: T | undefined
    try {
      value = request.parse(json)
    } catch {
      value = undefined
    }
    if (value === undefined) return { error: { kind: 'invalid', message: shorten(answer.text, 200) } }
    return { value }
  })()
  try {
    return await Promise.race([request_, timedOut])
  } finally {
    clearTimeout(timer)
  }
}

function record(entry: GeminiCallRecord, onCall: GeminiOptions['onCall']): GeminiCallRecord {
  log.push(entry)
  if (log.length > LOG_SIZE) log.splice(0, log.length - LOG_SIZE)
  if (onCall !== undefined) {
    try {
      onCall(entry)
    } catch {
      // A debug hook must never break a call.
    }
  }
  return entry
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Sends one structured-output request following the task's plan. Never rejects.
 * Tries the plan's models in order (skipping any known to be unavailable to
 * this key), retries once on a transient failure with backoff, and stops when
 * the task's time budget is spent.
 */
export async function requestJson<T>(request: GeminiRequest<T>, options: GeminiOptions): Promise<GeminiResult<T>> {
  const started = clock()
  const at = Date.now()
  const plan = GEMINI_PLANS[request.task]
  const fail = (error: GeminiFailure, model: string, attempts: GeminiAttempt[]): GeminiResult<T> => ({
    ok: false,
    error,
    record: record({ task: request.task, at, ok: false, model, ms: Math.round(clock() - started), attempts, error }, options.onCall),
  })
  const apiKey = options.apiKey?.trim()
  const firstModel = options.model ?? plan.models[0]!.model
  if (apiKey === undefined || apiKey.length === 0) return { ok: false, error: { kind: 'no-key' }, record: { task: request.task, at, ok: false, model: firstModel, ms: 0, attempts: [], error: { kind: 'no-key' } } }
  const fetchImpl = options.fetch ?? globalFetch()
  if (fetchImpl === undefined) return fail({ kind: 'no-fetch' }, firstModel, [])

  const budget = options.timeoutMs ?? plan.timeoutMs
  const deadline = started + budget
  const choices: GeminiModelChoice[] =
    options.model !== undefined ? [{ model: options.model, thinking: options.thinking ?? plan.models[0]!.thinking }] : [...plan.models]
  const nowMs = Date.now()
  const usable = choices.filter((choice) => (unavailableUntil.get(keyed(apiKey, choice.model)) ?? 0) <= nowMs)
  const queue = usable.length > 0 ? usable : choices

  // No network (fetch threw) or no answer in the whole budget: the device cannot reach Google now, whichever model. Until
  // OFFLINE_HOLD_MS passes, `geminiAvailable` says no, so what waits on a check is decided without one (a short line
  // that is not a reaction by its form is a turn at once) instead of being drawn on the promise of a check that fails.
  const offline = (result: GeminiResult<T>): GeminiResult<T> => {
    if (!result.ok && (result.error.kind === 'network' || result.error.kind === 'timeout')) {
      const until = Date.now() + OFFLINE_HOLD_MS
      for (const choice of queue) unavailableUntil.set(keyed(apiKey, choice.model), Math.max(until, unavailableUntil.get(keyed(apiKey, choice.model)) ?? 0))
    }
    return result
  }
  const attempts: GeminiAttempt[] = []
  let lastError: GeminiFailure = { kind: 'timeout' }
  let lastModel = firstModel
  let retried = false
  for (let i = 0; i < queue.length; i++) {
    const choice = queue[i]!
    lastModel = choice.model
    for (;;) {
      const remaining = deadline - clock()
      if (remaining <= 0) return offline(fail(lastError.kind === 'timeout' ? lastError : { kind: 'timeout', message: `budget of ${budget} ms spent; last: ${lastError.kind}` }, lastModel, attempts))
      const attemptStarted = clock()
      const result = await attempt(fetchImpl, apiKey, choice, request, plan.maxOutputTokens, Math.min(plan.attemptMs, remaining))
      const ms = Math.round(clock() - attemptStarted)
      if (result.error === undefined) {
        attempts.push({ model: choice.model, ms })
        const entry = record({ task: request.task, at, ok: true, model: choice.model, ms: Math.round(clock() - started), attempts }, options.onCall)
        return { ok: true, value: result.value as T, record: entry }
      }
      attempts.push({ model: choice.model, ms, error: result.error })
      lastError = result.error
      const kind = result.error.kind
      if (NEXT_MODEL.has(kind)) {
        // A daily quota resets at midnight Pacific; a retired model stays retired. Either way, ask the next model now.
        unavailableUntil.set(keyed(apiKey, choice.model), Date.now() + (kind === 'quota' ? 60 * 60_000 : 24 * 60 * 60_000))
        break
      }
      if (!RETRIED.has(kind)) return fail(result.error, choice.model, attempts)
      const backoff = plan.backoffMs * (1 + Math.random() * 0.5)
      const delay = result.retryMs !== undefined ? Math.max(backoff, result.retryMs) : backoff
      const fits = clock() + delay < deadline
      if (kind === 'rate-limited' && result.retryMs !== undefined) {
        // Until the per-minute window clears, calls go straight to the next model (each model has its own limit).
        unavailableUntil.set(keyed(apiKey, choice.model), Date.now() + result.retryMs)
        if (!fits && i + 1 < queue.length) break
      }
      if (retried || !fits) return offline(fail(result.error, choice.model, attempts))
      retried = true
      await wait(delay)
    }
  }
  return offline(fail(lastError, lastModel, attempts))
}

/**
 * Whether a call for `task` can be sent now: a key, and at least one of the task's models not held back by a
 * per-minute or daily limit it hit (a free-tier key allows about 15 calls a minute).
 */
export function geminiAvailable(task: GeminiTask, options: GeminiOptions): boolean {
  const apiKey = options.apiKey?.trim()
  if (apiKey === undefined || apiKey.length === 0) return false
  const nowMs = Date.now()
  const models = options.model !== undefined ? [options.model] : GEMINI_PLANS[task].models.map((choice) => choice.model)
  return models.some((model) => (unavailableUntil.get(keyed(apiKey, model)) ?? 0) <= nowMs)
}

/** Forgets which models were unavailable (tests; a newly pasted key). */
export function resetGeminiAvailability(): void {
  unavailableUntil.clear()
}

/**
 * Sends one prompt and returns the parsed JSON reply, or undefined on any
 * failure. Kept for older callers; new code uses `requestJson`, which says why
 * a call failed.
 */
export async function generateJson(prompt: string, schema: object, options: GeminiOptions, task: GeminiTask = 'enrich'): Promise<unknown> {
  const result = await requestJson({ task, prompt, schema, parse: (value) => value }, options)
  return result.ok ? result.value : undefined
}
