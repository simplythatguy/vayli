/**
 * Minimal Gemini text client over `fetch` (generateContent with a JSON
 * response schema). Every failure resolves to `undefined` so callers can fall
 * back to offline data.
 */

export interface FetchResponseLike {
  readonly ok: boolean
  readonly status: number
  json(): Promise<unknown>
}

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<FetchResponseLike>

export interface GeminiOptions {
  /** The owner's Gemini API key. Without it nothing is sent. */
  readonly apiKey?: string
  /** Defaults to the runtime's global `fetch`. */
  readonly fetch?: FetchLike
  /** Text model id. Defaults to `DEFAULT_GEMINI_TEXT_MODEL`. */
  readonly model?: string
  /** Give up after this long. Default 8000 ms. */
  readonly timeoutMs?: number
}

/** Alias that tracks Google's current Flash text model. */
export const DEFAULT_GEMINI_TEXT_MODEL = 'gemini-flash-latest'
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/'

declare function setTimeout(callback: () => void, ms: number): unknown

function globalFetch(): FetchLike | undefined {
  const candidate = (globalThis as { fetch?: unknown }).fetch
  return typeof candidate === 'function' ? (candidate as FetchLike) : undefined
}

/** Sends one prompt and returns the parsed JSON reply, or undefined on any failure. */
export async function generateJson(prompt: string, schema: object, options: GeminiOptions): Promise<unknown> {
  const apiKey = options.apiKey?.trim()
  if (apiKey === undefined || apiKey.length === 0) return undefined
  const fetchImpl = options.fetch ?? globalFetch()
  if (fetchImpl === undefined) return undefined
  const model = options.model ?? DEFAULT_GEMINI_TEXT_MODEL
  const body = JSON.stringify({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0.3 },
  })
  const request = (async () => {
    const response = await fetchImpl(`${ENDPOINT}${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body,
    })
    if (!response.ok) return undefined
    const payload = (await response.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[]
    }
    const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('')
    if (text === undefined || text.length === 0) return undefined
    return JSON.parse(text) as unknown
  })().catch(() => undefined)
  const timeout = new Promise<undefined>((resolve) => {
    setTimeout(() => resolve(undefined), options.timeoutMs ?? 8000)
  })
  return Promise.race([request, timeout])
}
