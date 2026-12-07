import { describe, expect, test } from 'bun:test'
import type { FetchLike } from '../index'
import {
  DEFAULT_TTS_MODEL,
  DEFAULT_TTS_VOICE,
  SLOW_RATE,
  asWav,
  clipKey,
  createFakeSpeechPlayer,
  createMemoryAudioCache,
  createSpeech,
  decodeBase64,
} from '../speech'
import { createTestCore } from './helpers'

const WAV_BASE64 = 'UklGRiQAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQAAAAA=' // empty 24 kHz WAV
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

function ttsFetch(options: { delayMs?: number; fail?: boolean } = {}) {
  const calls: { url: string; body: Record<string, unknown>; key: string }[] = []
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) as Record<string, unknown>, key: init.headers['x-goog-api-key'] ?? '' })
    if (options.delayMs !== undefined) await new Promise<void>((resolve) => setTimeout(() => resolve(), options.delayMs))
    if (options.fail) return { ok: false, status: 503, json: async () => ({}) }
    return {
      ok: true,
      status: 200,
      json: async () => ({ steps: [{ type: 'user_input' }, { type: 'model_output', content: [{ type: 'audio', mime_type: 'audio/wav', data: WAV_BASE64 }] }] }),
    }
  }
  return { fetch, calls }
}

function setup(options: { apiKey?: string; fetch?: FetchLike; waitMs?: number } = {}) {
  const { core, clock } = createTestCore()
  const player = createFakeSpeechPlayer()
  const cache = createMemoryAudioCache()
  const speech = createSpeech({
    player,
    cache,
    learning: core,
    gemini: { apiKey: () => options.apiKey, ...(options.fetch === undefined ? {} : { fetch: options.fetch }), timeoutMs: 1000 },
    waitMs: options.waitMs ?? 200,
  })
  return { core, clock, player, cache, speech }
}

const plays = (player: ReturnType<typeof createFakeSpeechPlayer>) => player.calls.filter((call) => call.method !== 'stop')

describe('helpers', () => {
  test('base64 decodes without atob', () => {
    expect(Array.from(decodeBase64('TWFu'))).toEqual([77, 97, 110])
    expect(Array.from(decodeBase64('TWE='))).toEqual([77, 97])
    expect(decodeBase64(WAV_BASE64)).toHaveLength(44)
  })

  test('raw PCM gets a WAV header; WAV passes through', () => {
    const pcm = new Uint8Array([1, 0, 2, 0])
    const wav = asWav(pcm)
    expect(wav).toHaveLength(48)
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe('RIFF')
    expect(new DataView(wav.buffer).getUint32(24, true)).toBe(24000)
    expect(asWav(wav)).toBe(wav)
  })

  test('clip keys are stable and change with text, model and voice', () => {
    const key = clipKey('冰箱', DEFAULT_TTS_MODEL, DEFAULT_TTS_VOICE)
    expect(key).toBe(clipKey('冰箱', DEFAULT_TTS_MODEL, DEFAULT_TTS_VOICE))
    expect(key).toMatch(/^tts-zh-cn-techagent-1-[0-9a-f]{16}\.wav$/)
    expect(clipKey('冰箱。', DEFAULT_TTS_MODEL, DEFAULT_TTS_VOICE)).not.toBe(key)
    expect(clipKey('冰箱', DEFAULT_TTS_MODEL, 'Kore')).not.toBe(key)
    expect(clipKey('冰箱', 'other-model', DEFAULT_TTS_VOICE)).not.toBe(key)
  })
})

describe('choosing the sound', () => {
  test("the roommate's own recording wins for a whole utterance heard at home, at either speed", async () => {
    const { core, clock, player, speech } = setup({ apiKey: 'k', fetch: ttsFetch().fetch })
    core.finalizeUtterance({ id: 'u1', time: clock.now, speaker: 'S2', language: 'zh', text: '你吃了吗？', audioPath: '/clips/u1.m4a' })
    expect(speech.sourceFor('你吃了吗')).toEqual({ kind: 'recording', path: '/clips/u1.m4a', utteranceId: 'u1', speaker: 'S2', time: clock.now })
    expect(await speech.play('你吃了吗', 'slow')).toMatchObject({ kind: 'recording' })
    expect(plays(player)).toEqual([{ method: 'playFile', arg: '/clips/u1.m4a', rate: SLOW_RATE }])
    // Part of an utterance is not a whole recording.
    expect(speech.sourceFor('吃').kind).toBe('device-voice')
  })

  test('a natural clip is fetched once, cached, and played; slow plays the same clip slower', async () => {
    const tts = ttsFetch()
    const { player, cache, speech } = setup({ apiKey: 'key-1', fetch: tts.fetch })
    expect(await speech.play('冰箱')).toEqual({ kind: 'clip', path: `/cache/${clipKey('冰箱', DEFAULT_TTS_MODEL, DEFAULT_TTS_VOICE)}` })
    expect(await speech.play('冰箱', 'slow')).toMatchObject({ kind: 'clip' })
    expect(tts.calls).toHaveLength(1)
    expect(tts.calls[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions')
    expect(tts.calls[0]!.key).toBe('key-1')
    expect(tts.calls[0]!.body).toEqual({
      model: DEFAULT_TTS_MODEL,
      input: [{ type: 'user_input', content: [{ type: 'text', text: '冰箱' }] }],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice: DEFAULT_TTS_VOICE }] },
    })
    expect(cache.files.size).toBe(1)
    expect(plays(player).map((call) => call.rate)).toEqual([1, SLOW_RATE])
  })

  test('offline, with no key, or on an error the on-device voice speaks', async () => {
    for (const options of [{}, { apiKey: 'k', fetch: ttsFetch({ fail: true }).fetch }]) {
      const { player, cache, speech } = setup(options)
      expect(await speech.play('冰箱', 'slow')).toEqual({ kind: 'device-voice', text: '冰箱' })
      expect(plays(player)).toEqual([{ method: 'speak', arg: '冰箱', rate: SLOW_RATE }])
      expect(cache.files.size).toBe(0)
    }
  })

  test('a clip slower than the wait falls back to the device voice, then lands in the cache for next time', async () => {
    const tts = ttsFetch({ delayMs: 60 })
    const { player, speech } = setup({ apiKey: 'k', fetch: tts.fetch, waitMs: 10 })
    expect((await speech.play('冰箱'))?.kind).toBe('device-voice')
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 100))
    expect(speech.sourceFor('冰箱').kind).toBe('clip')
    expect((await speech.play('冰箱'))?.kind).toBe('clip')
    expect(tts.calls).toHaveLength(1)
    expect(plays(player).map((call) => call.method)).toEqual(['speak', 'playFile'])
  })
})

describe('prefetch', () => {
  test('opening a result fetches its clip once in the background so play is instant', async () => {
    const tts = ttsFetch({ delayMs: 20 })
    const { player, speech } = setup({ apiKey: 'k', fetch: tts.fetch, waitMs: 0 })
    const first = speech.prefetch('谢谢')
    const second = speech.prefetch('谢谢')
    await Promise.all([first, second])
    expect(tts.calls).toHaveLength(1)
    expect((await speech.play('谢谢'))?.kind).toBe('clip')
    expect(plays(player)).toHaveLength(1)
  })

  test('nothing is fetched for a whole utterance that has a recording, or without a key', async () => {
    const tts = ttsFetch()
    const { core, clock, speech } = setup({ apiKey: 'k', fetch: tts.fetch })
    core.finalizeUtterance({ id: 'u1', time: clock.now, speaker: 'S1', language: 'zh', text: '冰箱', audioPath: '/clips/u1.m4a' })
    await speech.prefetch('冰箱')
    expect(tts.calls).toHaveLength(0)
    await setup().speech.prefetch('冰箱')
  })
})

describe('stop and superseded plays', () => {
  test('a newer play or stop wins over one still waiting for its clip', async () => {
    const tts = ttsFetch({ delayMs: 30 })
    const { player, speech } = setup({ apiKey: 'k', fetch: tts.fetch, waitMs: 100 })
    const waiting = speech.play('冰箱')
    await tick()
    speech.stop()
    expect(await waiting).toBeNull()
    expect(plays(player)).toEqual([])
  })

  test('the fake player reports when playback finishes', () => {
    const player = createFakeSpeechPlayer()
    let finished = 0
    const stop = player.onFinished(() => finished++)
    player.finish()
    stop()
    player.finish()
    expect(finished).toBe(1)
  })
})
