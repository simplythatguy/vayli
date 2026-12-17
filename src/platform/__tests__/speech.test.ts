import { describe, expect, test } from 'bun:test'
import { createMemoryAudioCache, createSpeech, SLOW_RATE } from '../../core/speech'
import { createPlatformSpeech } from '../appSpeech'
import { createPlatformSpeechPlayer } from '../speechPlayer'
import { createTestCore } from '../../core/__tests__/helpers'
import { fakeSoundPlayer } from './fakes'

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('platform speech player', () => {
  test('plays through the live session only while live translation runs', () => {
    const native = fakeSoundPlayer()
    let live = false
    const player = createPlatformSpeechPlayer({ native, liveActive: () => live })
    player.playFile('/a.wav', 1)
    live = true
    player.speak('你好', SLOW_RATE)
    expect(native.calls).toEqual([
      { method: 'playFile', arg: '/a.wav', rate: 1, session: 'own' },
      { method: 'speak', arg: '你好', rate: SLOW_RATE, language: 'zh-CN', session: 'shared' },
    ])
  })

  test('reports what started and forgets it when it ends', () => {
    const native = fakeSoundPlayer(2000)
    const player = createPlatformSpeechPlayer({ native })
    const started = player.start('/a.wav', SLOW_RATE)
    expect(started?.durationMs).toBeCloseTo(2000 / SLOW_RATE)
    expect(player.current()?.id).toBe(started!.id)
    native.finish(started!.id)
    expect(player.current()).toBeUndefined()
  })

  test('a file that cannot be played still ends, so nothing waits forever', () => {
    const native = fakeSoundPlayer()
    const errors: unknown[] = []
    const player = createPlatformSpeechPlayer({ native, onError: (error) => errors.push(error) })
    let finished = 0
    player.onFinished(() => finished++)
    native.failNext = new Error('missing file')
    expect(player.start('/missing.wav', 1)).toBeUndefined()
    expect(errors).toHaveLength(1)
    expect(finished).toBe(1)
  })
})

describe('app speech on the native player', () => {
  function setup() {
    const native = fakeSoundPlayer(1000)
    const player = createPlatformSpeechPlayer({ native })
    const cache = createMemoryAudioCache()
    const core = createSpeech({ player, cache, learning: createTestCore().core, waitMs: 0 })
    const speech = createPlatformSpeech({ player, speech: core })
    return { native, player, cache, speech }
  }

  test('Chinese uses the device voice offline and resolves when the voice finishes', async () => {
    const { native, speech } = setup()
    let done = false
    const play = speech.play('你好', { slow: true }).then(() => {
      done = true
    })
    expect(speech.getPlaying()?.slow).toBe(true)
    await tick()
    await tick()
    const call = native.calls.find((c) => c.method === 'speak')
    expect(call).toEqual({ method: 'speak', arg: '你好', rate: SLOW_RATE, language: 'zh-CN', session: 'own' })
    expect(speech.getPlaying()?.durationMs).toBeCloseTo(1000 / SLOW_RATE)
    expect(done).toBe(false)
    native.finish(native.lastId)
    await play
    expect(speech.getPlaying()).toBeUndefined()
  })

  test('a cached natural clip plays as a file at the slow rate', async () => {
    const { native, cache, speech } = setup()
    const { clipKey, DEFAULT_TTS_MODEL, DEFAULT_TTS_VOICE } = await import('../../core/speech')
    await cache.put(clipKey('冰箱', DEFAULT_TTS_MODEL, DEFAULT_TTS_VOICE), new Uint8Array([1]))
    const play = speech.play('冰箱', { slow: true })
    await tick()
    const call = native.calls.at(-1)
    expect(call?.method).toBe('playFile')
    expect(call?.arg?.startsWith('/cache/tts-')).toBe(true)
    expect(call?.rate).toBe(SLOW_RATE)
    native.finish(native.lastId)
    await play
  })

  test('English speaks with the English voice; a recorded clip plays directly', async () => {
    const { native, speech } = setup()
    void speech.play({ text: 'fridge', language: 'en' })
    await tick()
    expect(native.calls.at(-1)).toEqual({ method: 'speak', arg: 'fridge', rate: 1, language: 'en-US', session: 'own' })
    void speech.play({ text: '冰箱里', audioPath: '/clips/u1.wav' })
    await tick()
    expect(native.calls.at(-1)).toEqual({ method: 'playFile', arg: '/clips/u1.wav', rate: 1, session: 'own' })
  })

  test('a new play or stop resolves the earlier one; a stale native end is ignored', async () => {
    const { native, speech } = setup()
    const first = speech.play({ text: 'one', language: 'en' })
    await tick()
    const firstNative = native.lastId
    const second = speech.play({ text: 'two', language: 'en' })
    await first
    await tick()
    native.finish(firstNative)
    expect(speech.getPlaying()?.target.text).toBe('two')
    speech.stop()
    await second
    expect(speech.getPlaying()).toBeUndefined()
  })

  test('the playing length follows the device voice as it is refined', async () => {
    const { native, speech } = setup()
    const seen: number[] = []
    speech.subscribe(() => seen.push(speech.getPlaying()?.durationMs ?? -1))
    void speech.play({ text: 'hello there', language: 'en' })
    await tick()
    native.tick({ id: native.lastId, positionMs: 300, durationMs: 1400 })
    expect(speech.getPlaying()?.durationMs).toBe(1400)
    native.tick({ id: native.lastId, positionMs: 400, durationMs: 1410 })
    expect(seen.filter((ms) => ms === 1410)).toHaveLength(0)
  })

  test('a play that cannot start resolves at once', async () => {
    const { native, speech } = setup()
    native.failNext = new Error('no voice')
    await speech.play({ text: 'x', language: 'en' })
    expect(speech.getPlaying()).toBeUndefined()
  })

  test('a play that can make no sound is named until the next play; one that sounds is not', async () => {
    const { native, speech } = setup()
    let changes = 0
    speech.subscribe(() => changes++)
    // No Mandarin voice on the phone (an Android phone without the voice data) and no clip to play instead.
    native.failNext = new Error('No zh-CN voice is installed')
    await speech.play('你好')
    expect(speech.getUnplayable()?.target.text).toBe('你好')
    expect(changes).toBeGreaterThan(0)
    const next = speech.play('谢谢')
    expect(speech.getUnplayable()).toBeUndefined()
    await tick()
    await tick()
    native.finish(native.lastId)
    await next
    expect(speech.getUnplayable()).toBeUndefined()
  })

  test('a voice found missing only after the play began is named; a play the owner stopped or replaced is not', async () => {
    const { native, speech } = setup()
    // Android: the engine was still starting when the play began, then had no Mandarin voice.
    const late = speech.play('你好')
    await tick()
    await tick()
    native.finishUnplayable(native.lastId)
    await late
    expect(speech.getUnplayable()?.target.text).toBe('你好')

    const stopped = speech.play('谢谢')
    await tick()
    await tick()
    speech.stop()
    await stopped
    expect(speech.getUnplayable()).toBeUndefined()

    const replaced = speech.play('一')
    await tick()
    await tick()
    const replacedNative = native.lastId
    const after = speech.play('二')
    await replaced
    native.finish(replacedNative, false)
    expect(speech.getUnplayable()).toBeUndefined()
    await tick()
    await tick()
    native.finish(native.lastId, false)
    await after
    expect(speech.getUnplayable()).toBeUndefined()
  })
})
