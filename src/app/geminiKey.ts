// Checks a Gemini API key with the cheapest real request: list one model. No tokens are used.

export type KeyCheck = 'valid' | 'rejected' | 'offline'

export interface FetchResponseLike {
  readonly status: number
}
export type KeyFetch = (url: string, init: { method: string; headers: Record<string, string> }) => Promise<FetchResponseLike>

declare function setTimeout(callback: () => void, ms: number): unknown

export const KEY_CHECK_URL = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1'
const TIMEOUT_MS = 8000

/**
 * Plausible shape of a pasted key: at least 20 characters, no spaces. Classic keys are 39 ("AIza…");
 * newer AI Studio keys are longer and contain dots.
 */
export function looksLikeKey(text: string): boolean {
  return /^[A-Za-z0-9._-]{20,}$/.test(text.trim())
}

/**
 * `valid`: Google accepted the key (also when it is only rate-limited). `rejected`: Google said the
 * key is wrong. `offline`: no answer, a timeout or a server error, so the key could not be checked.
 */
export async function checkGeminiKey(key: string, fetchImpl: KeyFetch = fetch as unknown as KeyFetch, timeoutMs = TIMEOUT_MS): Promise<KeyCheck> {
  const trimmed = key.trim()
  if (!looksLikeKey(trimmed)) return 'rejected'
  try {
    const response = await Promise.race([
      fetchImpl(KEY_CHECK_URL, { method: 'GET', headers: { 'x-goog-api-key': trimmed } }),
      new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), timeoutMs)),
    ])
    if (response === 'timeout') return 'offline'
    if (response.status >= 200 && response.status < 300) return 'valid'
    if (response.status === 429) return 'valid'
    if (response.status === 400 || response.status === 401 || response.status === 403) return 'rejected'
    return 'offline'
  } catch {
    return 'offline'
  }
}
