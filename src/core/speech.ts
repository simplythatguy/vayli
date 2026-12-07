/**
 * "Play it out loud, normally or slowly" for any word or phrase. This module
 * picks the sound source and owns the clip cache; a native `SpeechPlayer`
 * plays it. Sources, best first:
 *
 * 1. The roommate's own recording, when the text is a whole utterance heard at
 *    home that has a clip.
 * 2. A natural-voice clip already cached on disk.
 * 3. A new natural-voice clip from Gemini text-to-speech, cached for next time.
 * 4. The phone's on-device Mandarin voice (offline, no key, or the clip is slow
 *    to arrive).
 *
 * "Slowly" plays the same clip time-stretched with pitch preserved
 * (`SLOW_RATE`), so there is one clip per text. See docs/search-and-speech.md.
 */
import type { LearningCore } from './core'
import type { FetchLike } from './gemini'
import { compactChinese } from './search'

/** Playback rate for "slowly": 0.65× speed, pitch preserved. */
export const SLOW_RATE = 0.65
export type Speed = 'normal' | 'slow'
export const rateFor = (speed: Speed): number => (speed === 'slow' ? SLOW_RATE : 1)

/** Gemini's text-to-speech model for read-aloud: fast and cheap, native Mandarin. */
export const DEFAULT_TTS_MODEL = 'gemini-3.8-flash-lite-tts'
/** A native Mandarin voice from Gemini's voice library (female, clear, polite). */
export const DEFAULT_TTS_VOICE = 'zh-cn-techagent-1'
/**
 * How long a tap on play waits for a natural clip that is not cached yet before
 * the on-device voice speaks instead. The clip still lands in the cache.
 */
export const PLAY_WAIT_MS = 700
const TTS_TIMEOUT_MS = 15_000
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions'

/**
 * Native audio, implemented in Swift/Kotlin. One sound at a time: each play
 * call stops what is playing.
 */
export interface SpeechPlayer {
  /**
   * Plays an audio file (WAV) at `rate` × normal speed with the pitch kept
   * (iOS: AVAudioUnitTimePitch or AVPlayer with `.timeDomain`; Android:
   * PlaybackParams speed with pitch 1).
   */
  playFile(path: string, rate: number): void
  /** Speaks Chinese text with the platform's on-device zh-CN voice at `rate` × its default speaking rate. */
  speak(text: string, rate: number): void
  stop(): void
  /** Called when playback ends on its own or is stopped. Returns unsubscribe. */
  onFinished(listener: () => void): () => void
}

/** Small file cache for natural-voice clips (app caches directory). */
export interface AudioFileCache {
  /** Path of the cached file, or undefined. */
  get(key: string): string | undefined
  /** Writes the file and returns its path. */
  put(key: string, bytes: Uint8Array): Promise<string>
}

export type SoundSource =
  | { readonly kind: 'recording'; readonly path: string; readonly utteranceId: string; readonly speaker: string; readonly time: number }
  | { readonly kind: 'clip'; readonly path: string }
  | { readonly kind: 'device-voice'; readonly text: string }

export interface SpeechOptions {
  readonly player: SpeechPlayer
  readonly cache: AudioFileCache
  readonly learning: Pick<LearningCore, 'view' | 'log'>
  /** `apiKey` is read on every call. Without a key nothing is fetched. */
  readonly gemini?: {
    readonly apiKey?: () => string | undefined
    readonly fetch?: FetchLike
    readonly model?: string
    readonly voice?: string
    readonly timeoutMs?: number
  }
  /** Overrides `PLAY_WAIT_MS`. */
  readonly waitMs?: number
}

export interface Speech {
  /** The best source available right now without the network. */
  sourceFor(text: string): SoundSource
  /**
   * Fetches and caches the natural-voice clip in the background. Call when a
   * result or card is opened, never per keystroke. Never rejects.
   */
  prefetch(text: string): Promise<void>
  /** Plays the best source at the speed. Resolves with the source used, or null when a newer play or stop superseded it. */
  play(text: string, speed?: Speed): Promise<SoundSource | null>
  stop(): void
}

declare function setTimeout(callback: () => void, ms: number): unknown

function globalFetch(): FetchLike | undefined {
  const candidate = (globalThis as { fetch?: unknown }).fetch
  return typeof candidate === 'function' ? (candidate as FetchLike) : undefined
}

const delay = <T>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms))

/** Stable cache key for a text in one model and voice: "tts-<voice>-<16 hex>.wav". */
export function clipKey(text: string, model: string, voice: string): string {
  const input = `${model}\u0000${voice}\u0000${text}`
  let a = 0x811c9dc5
  let b = 0x01000193 ^ input.length
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193)
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15)
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0')
  return `tts-${voice.replace(/[^A-Za-z0-9-]/g, '_')}-${hex(a)}${hex(b)}.wav`
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const B64_VALUE = (() => {
  const table = new Int16Array(128).fill(-1)
  for (let i = 0; i < B64.length; i++) table[B64.charCodeAt(i)] = i
  table[45] = 62 // '-' (URL-safe)
  table[95] = 63 // '_'
  return table
})()

/** Base-64 to bytes (Hermes has no atob). Ignores padding and whitespace. */
export function decodeBase64(text: string): Uint8Array {
  const out = new Uint8Array(Math.floor((text.length * 3) / 4))
  let length = 0
  let buffer = 0
  let bits = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    const value = code < 128 ? B64_VALUE[code]! : -1
    if (value < 0) continue
    buffer = (buffer << 6) | value
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[length++] = (buffer >> bits) & 0xff
    }
  }
  return out.subarray(0, length)
}

/** Wraps raw 16-bit mono PCM in a WAV header; returns WAV input unchanged. */
export function asWav(bytes: Uint8Array, sampleRate = 24000): Uint8Array {
  if (bytes.length >= 4 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return bytes
  const out = new Uint8Array(44 + bytes.length)
  const view = new DataView(out.buffer)
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) out[offset + i] = text.charCodeAt(i)
  }
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + bytes.length, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, bytes.length, true)
  out.set(bytes, 44)
  return out
}

/**
 * The roommate's own recording of exactly this text: the latest logged
 * utterance whose text (ignoring punctuation and spaces) equals it and that has
 * a clip.
 */
export function findRecording(learning: Pick<LearningCore, 'view' | 'log'>, text: string): Extract<SoundSource, { kind: 'recording' }> | undefined {
  const target = compactChinese(text)
  if (target.length === 0) return undefined
  const word = learning.view(text).find((token) => token.learnable)
  if (word === undefined) return undefined
  const utterances = learning.log.byWord(word.text)
  for (let i = utterances.length - 1; i >= 0; i--) {
    const utterance = utterances[i]!
    if (utterance.audioPath !== undefined && utterance.audioPath.length > 0 && compactChinese(utterance.text) === target) {
      return { kind: 'recording', path: utterance.audioPath, utteranceId: utterance.id, speaker: utterance.speaker, time: utterance.time }
    }
  }
  return undefined
}

/** One Gemini TTS request (Interactions API, unary, WAV). Resolves to undefined on any failure. */
export async function fetchSpeech(
  text: string,
  options: { apiKey: string; fetch: FetchLike; model: string; voice: string; timeoutMs: number },
): Promise<Uint8Array | undefined> {
  const request = (async () => {
    const response = await options.fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': options.apiKey },
      body: JSON.stringify({
        model: options.model,
        input: [{ type: 'user_input', content: [{ type: 'text', text }] }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice: options.voice }] },
      }),
    })
    if (!response.ok) return undefined
    const payload = (await response.json()) as {
      steps?: { type?: string; content?: { type?: string; data?: string; mime_type?: string }[] }[]
    }
    let audio: { data?: string; mime_type?: string } | undefined
    for (const step of payload.steps ?? []) {
      if (step.type !== 'model_output') continue
      for (const part of step.content ?? []) if (part.type === 'audio' && typeof part.data === 'string') audio = part
    }
    if (audio?.data === undefined) return undefined
    const bytes = decodeBase64(audio.data)
    return bytes.length === 0 ? undefined : asWav(bytes)
  })().catch(() => undefined)
  return Promise.race([request, delay(options.timeoutMs, undefined)])
}

export function createSpeech(options: SpeechOptions): Speech {
  const { player, cache, learning } = options
  const model = options.gemini?.model ?? DEFAULT_TTS_MODEL
  const voice = options.gemini?.voice ?? DEFAULT_TTS_VOICE
  const waitMs = options.waitMs ?? PLAY_WAIT_MS
  const inFlight = new Map<string, Promise<string | undefined>>()
  let playToken = 0

  const keyFor = (text: string) => clipKey(text.trim(), model, voice)

  /** Path of the natural clip, fetching it if needed; undefined offline. */
  const clip = (text: string): Promise<string | undefined> => {
    const key = keyFor(text)
    const cached = cache.get(key)
    if (cached !== undefined) return Promise.resolve(cached)
    const pending = inFlight.get(key)
    if (pending !== undefined) return pending
    const apiKey = options.gemini?.apiKey?.()?.trim()
    const fetchImpl = options.gemini?.fetch ?? globalFetch()
    if (apiKey === undefined || apiKey.length === 0 || fetchImpl === undefined) return Promise.resolve(undefined)
    const request = fetchSpeech(text.trim(), { apiKey, fetch: fetchImpl, model, voice, timeoutMs: options.gemini?.timeoutMs ?? TTS_TIMEOUT_MS })
      .then((bytes) => (bytes === undefined ? undefined : cache.put(key, bytes)))
      .catch(() => undefined)
      .finally(() => inFlight.delete(key))
    inFlight.set(key, request)
    return request
  }

  const sourceFor = (text: string): SoundSource => {
    const recording = findRecording(learning, text)
    if (recording !== undefined) return recording
    const cached = cache.get(keyFor(text))
    if (cached !== undefined) return { kind: 'clip', path: cached }
    return { kind: 'device-voice', text: text.trim() }
  }

  const start = (source: SoundSource, rate: number): SoundSource => {
    if (source.kind === 'device-voice') player.speak(source.text, rate)
    else player.playFile(source.path, rate)
    return source
  }

  return {
    sourceFor,
    async prefetch(text) {
      if (text.trim().length === 0 || findRecording(learning, text) !== undefined) return
      await clip(text)
    },
    async play(text, speed = 'normal') {
      const token = ++playToken
      const rate = rateFor(speed)
      player.stop()
      const now = sourceFor(text)
      if (now.kind !== 'device-voice') return start(now, rate)
      const path = await Promise.race([clip(text), delay(waitMs, undefined)])
      if (token !== playToken) return null
      return start(path === undefined ? now : { kind: 'clip', path }, rate)
    },
    stop() {
      playToken++
      player.stop()
    },
  }
}

// ---------------------------------------------------------------------------
// In-memory fakes for tests and for UI work before the native module exists.

export interface FakeSpeechPlayer extends SpeechPlayer {
  readonly calls: { readonly method: 'playFile' | 'speak' | 'stop'; readonly arg?: string; readonly rate?: number }[]
  /** Simulates the end of playback. */
  finish(): void
}

export function createFakeSpeechPlayer(): FakeSpeechPlayer {
  const listeners = new Set<() => void>()
  const calls: FakeSpeechPlayer['calls'] = []
  return {
    calls,
    playFile: (path, rate) => {
      calls.push({ method: 'playFile', arg: path, rate })
    },
    speak: (text, rate) => {
      calls.push({ method: 'speak', arg: text, rate })
    },
    stop: () => {
      calls.push({ method: 'stop' })
    },
    onFinished: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    finish: () => {
      for (const listener of listeners) listener()
    },
  }
}

export function createMemoryAudioCache(): AudioFileCache & { readonly files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>()
  return {
    files,
    get: (key) => (files.has(key) ? `/cache/${key}` : undefined),
    put: async (key, bytes) => {
      files.set(key, bytes)
      return `/cache/${key}`
    },
  }
}
