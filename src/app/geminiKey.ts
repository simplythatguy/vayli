// The one Gemini key check in the app (first run and Settings › Gemini key both use it): the cheapest
// authenticated request, listing one model. No tokens are used. The key goes in a header, never in the URL.

export type KeyCheck = 'valid' | 'rejected' | 'offline'

export interface FetchResponseLike {
  readonly status: number
}
export type KeyFetch = (url: string, init: { method: string; headers: Record<string, string> }) => Promise<FetchResponseLike>

declare function setTimeout(callback: () => void, ms: number): unknown

export const KEY_CHECK_URL = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1'
export const KEY_CHECK_TIMEOUT_MS = 8000

/** What the owner reads when a key could not be taken or checked, in first run and Settings alike (design system 14.8). */
export const KEY_CHECK_COPY = {
  rejected: 'Google rejected this key. Paste a new one.',
  offline: "No internet. The key is saved and will be checked when you're online.",
  noKey: 'The clipboard has no key.',
} as const

/**
 * Plausible shape of a pasted key: at least 20 characters, no spaces. Classic keys are 39 ("AIza…");
 * newer AI Studio keys are longer and contain dots.
 */
export function looksLikeKey(text: string): boolean {
  return /^[A-Za-z0-9._-]{20,}$/.test(text.trim())
}

/**
 * What an HTTP status from the models list says about the key. 429 means the key works but is over quota;
 * a server error says nothing about the key, so it reads as offline.
 */
export function classifyKeyStatus(status: number): KeyCheck {
  if (status >= 200 && status < 300) return 'valid'
  if (status === 429) return 'valid'
  if (status === 400 || status === 401 || status === 403) return 'rejected'
  return 'offline'
}

/**
 * `valid`: Google accepted the key (also when it is only rate-limited). `rejected`: Google said the key is
 * wrong, or it cannot be a key. `offline`: no answer, a timeout or a server error, so it could not be checked.
 */
export async function checkGeminiKey(
  key: string,
  fetchImpl: KeyFetch = (url, init) => (fetch as unknown as KeyFetch)(url, init),
  timeoutMs: number = KEY_CHECK_TIMEOUT_MS,
): Promise<KeyCheck> {
  const trimmed = key.trim()
  if (!looksLikeKey(trimmed)) return 'rejected'
  // Started inside `then`, so a fetch that throws at once (or no fetch at all) reads as offline like a failed request.
  const request = Promise.resolve()
    .then(() => fetchImpl(KEY_CHECK_URL, { method: 'GET', headers: { 'x-goog-api-key': trimmed } }))
    .then(
      (response) => classifyKeyStatus(response.status),
      (): KeyCheck => 'offline',
    )
  const timeout = new Promise<KeyCheck>((resolve) => setTimeout(() => resolve('offline'), timeoutMs))
  return Promise.race([request, timeout])
}
