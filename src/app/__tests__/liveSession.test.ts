// The live session is the only path from the engine to the Live screen's feed. These tests drive it the way the app
// does (an engine's `subscribe` listener), never by calling the feed directly, so an event kind the session forgets
// to forward fails here.
// The native stubs first: the session reaches the kit (haptics) and so NitroUI.
import '../../screens/learn/__tests__/nativeHarness'
import { describe, expect, test } from 'bun:test'
import { createLearningCore, createMemoryStorage, loadDictionary } from '../../core'
import { DEFAULT_LIVE_CONFIG, type AudioRouteInfo, type LiveEngine, type LiveEvent, type OutputMode } from '../../live/types'
import { createBudsMemory, createMemoryBudsStorage, type BudsMemory } from '../buds'
import type { createLiveSession as CreateLiveSession } from '../liveSession'

// Loaded after the stubs are registered (a static import would reach NitroUI first).
const { createLiveSession } = (await import('../liveSession')) as { createLiveSession: typeof CreateLiveSession }

function fakeEngine(kind: 'demo' | 'native' = 'demo') {
  const listeners = new Set<(event: LiveEvent) => void>()
  const modes: OutputMode[] = []
  let motionRequests = 0
  const engine: LiveEngine = {
    kind,
    setOutputMode: (mode) => void modes.push(mode),
    requestHeadMotionAccess: async () => {
      motionRequests += 1
      return true
    },
    start: async () => {},
    stop: async () => {},
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    saveClip: async () => '',
    getLatencySummary: () => ({}) as ReturnType<LiveEngine['getLatencySummary']>,
    getRoute: () => ({}) as ReturnType<LiveEngine['getRoute']>,
    requestMicrophonePermission: async () => true,
  }
  return { engine, modes, motionRequests: () => motionRequests, emit: (event: LiveEvent) => listeners.forEach((listener) => listener(event)) }
}

function session(options: { kind?: 'demo' | 'native'; buds?: BudsMemory; now?: () => number } = {}) {
  const fake = fakeEngine(options.kind)
  const { engine, emit } = fake
  const core = createLearningCore({ dictionary: loadDictionary(), storage: createMemoryStorage(), writeScheduler: { schedule: () => {} } })
  const live = createLiveSession({
    engine,
    core,
    config: () => ({ ...DEFAULT_LIVE_CONFIG, apiKey: '' }),
    speakerName: () => 'Lin',
    ready: () => true,
    saveClips: () => false,
    requestMicrophonePermission: async () => true,
    ...(options.buds === undefined ? {} : { buds: options.buds }),
    ...(options.now === undefined ? {} : { now: options.now }),
  })
  return { live, emit, modes: fake.modes, motionRequests: fake.motionRequests }
}

const seg = (text: string, language: 'zh' | 'en', startMs: number, endMs = startMs) => ({
  text,
  language,
  units: language === 'zh' ? [...text].filter((ch) => /[㐀-鿿]/.test(ch)).length : text.split(/\s+/).filter((w) => /\w/.test(w)).length,
  startMs,
  endMs,
})

describe('engine events through the live session', () => {
  test("a reaction said over the speaker leaves the speaker's text and sits after the chunk it fell in", () => {
    const { live, emit } = session()
    const a = seg('我给房东打了三次电话，他一直没接。', 'zh', 1000, 3000)
    const b = seg('Oh no, ', 'en', 3400)
    const c = seg('后来他说明天来修。', 'zh', 4200, 5000)
    const said = (text: string, segments: ReturnType<typeof seg>[], isFinal: boolean, timestampMs: number): LiveEvent => ({
      type: 'transcript',
      event: { utteranceId: 'u1', role: 'source', session: 'en', language: 'zh-Hans', text, isFinal, timestampMs, speechStartMs: 1000, segments },
    })
    emit(said(a.text, [a], false, 3000))
    emit(said(a.text + b.text, [a, b], false, 3400))
    const reaction = (decision: 'pending' | 'reaction'): LiveEvent => ({
      type: 'reaction',
      event: {
        reactionId: 'r1', utteranceId: 'u1', language: 'en', text: 'Oh no,', holderLanguage: 'zh', startMs: 3400, endMs: 3700, speechMs: 300, units: 2,
        isShort: true, overlapsHolder: true, holderResumed: true, afterQuestion: false, decision, voice: decision === 'pending' ? 'held' : 'dropped', heldMs: 400, timestampMs: 3800,
      },
    })
    emit(reaction('pending'))
    emit(said(a.text + b.text + c.text, [a, b, c], true, 5000))
    emit(reaction('reaction'))

    const line = live.feed.getLines()[0]!
    const chunks = line.chunks!
    expect(chunks.every((chunk) => !`${chunk.words.map((word) => word.text).join('')}${chunk.english}`.includes('Oh no'))).toBe(true)
    expect(chunks.flatMap((chunk) => chunk.acks ?? []).map((ack) => ack.text)).toEqual(['Oh no'])
    live.dispose()
  })

  // bab54d7: with sure, different voices the engine splits runs in the same language (speaker-id §7.7). A voice is
  // known per utterance, so such a reaction is its own utterance between the holder's. The feed draws it like any other
  // reaction while it is not on screen yet; once shown it stays a turn.
  for (const shown of [false, true]) {
    test(`a same-language reaction (the owner's 对对对 between a roommate's Chinese), ${shown ? 'already shown: stays a turn' : 'not shown yet: after her chunk'}`, () => {
      const { live, emit } = session()
      const said = (id: string, text: string, isFinal: boolean, timestampMs: number): LiveEvent => ({
        type: 'transcript',
        event: { utteranceId: id, role: 'source', session: 'en', language: 'zh-Hans', text, isFinal, timestampMs, speechStartMs: 1000 },
      })
      emit(said('u1', '我给房东打了三次电话，他一直没接。', false, 3000))
      emit(said('u2', '对对对，', true, 3700))
      if (shown) live.feed.markPresented('u2')
      emit({
        type: 'reaction',
        event: {
          reactionId: 'r1', utteranceId: 'u2', language: 'zh', text: '对对对，', holderLanguage: 'zh', startMs: 3400, endMs: 3700, speechMs: 300, units: 3,
          isShort: true, overlapsHolder: false, holderResumed: true, afterQuestion: false, decision: 'reaction', voice: 'none', heldMs: 0, timestampMs: 4600,
          speakerId: 'v3', speakerStatus: 'confirmed', speakerConfidence: 0.9, isOwner: true,
        },
      })
      emit(said('u3', '后来他说明天来修。', true, 5000))
      const lines = live.feed.getLines()
      const acks = lines.flatMap((line) => (line.chunks ?? []).flatMap((chunk) => chunk.acks ?? [])).map((ack) => ack.text)
      if (shown) {
        expect(lines.map((line) => line.id)).toEqual(['u1', 'u2', 'u3'])
        expect(acks).toEqual([])
      } else {
        expect(lines.map((line) => line.id)).toEqual(['u1', 'u3'])
        expect(acks).toEqual(['对对对'])
      }
      live.dispose()
    })
  }

  test('a voice mark reaches the lead line, so its words keep time with what is heard', () => {
    const { live, emit } = session()
    emit({ type: 'transcript', event: { utteranceId: 'u1', role: 'source', session: 'en', language: 'zh-Hans', text: '跟你说，今天下午洗衣机又坏了。', isFinal: false, timestampMs: 1000, speechStartMs: 0 } })
    emit({ type: 'transcript', event: { utteranceId: 'u1', role: 'translation', session: 'en', language: 'en', text: 'Listen, the washing machine broke', isFinal: false, timestampMs: 1300, speechStartMs: 0 } })
    expect(live.feed.getLines()[0]!.chunks![0]!.leadVoiceAt).toBeUndefined()
    emit({ type: 'voice', event: { utteranceId: 'u1', language: 'en', textLength: 15, playAtMs: 1600, endMs: 1900, isEstimate: false } })
    const voiceAt = live.feed.getLines()[0]!.chunks![0]!.leadVoiceAt
    expect(voiceAt?.length).toBeGreaterThan(0)
    expect(Number.isFinite(voiceAt![0]!)).toBe(true)
    live.dispose()
  })
})

describe('how many AirPods are worn, remembered per pair', () => {
  const guessRoute: AudioRouteInfo = {
    output: 'airpods', outputName: 'AirPods 4 + Speaker', isStereo: true, isMonoAudioEnabled: false, outputLatencyMs: 160, warning: 'none',
    activeMode: 'earsAndSpeaker', isEchoCancelledInput: false, budsInEar: 'unknown', budsConfidence: 0.5, requestedMode: 'auto', isModeGuess: true,
  }
  const listening: LiveEvent = { type: 'state', event: { state: 'listening', issue: 'none', detail: '', timestampMs: 0 } }
  let n = 0
  const turn = (emit: (event: LiveEvent) => void) => {
    const id = `t${++n}`
    emit({ type: 'transcript', event: { utteranceId: id, role: 'source', session: 'en', language: 'zh-Hans', text: '你今天晚上在家吃饭吗？', isFinal: true, timestampMs: 1000, speechStartMs: 0 } })
    emit({ type: 'transcript', event: { utteranceId: id, role: 'translation', session: 'en', language: 'en', text: 'Are you eating at home tonight?', isFinal: true, timestampMs: 1500, speechStartMs: 0 } })
    emit({ type: 'transcript', event: { utteranceId: id, role: 'translation', session: 'zh-Hans', language: 'zh-Hans', text: '', isFinal: true, timestampMs: 1500, speechStartMs: 0 } })
  }

  test('one AirPod: the guess offered, kept through a conversation, then offered only quietly when that pair connects again', () => {
    const buds = createBudsMemory(createMemoryBudsStorage())
    const first = session({ kind: 'native', buds })
    first.emit(listening)
    first.emit({ type: 'route', event: guessRoute })
    expect(first.live.view.get().budsGuessed).toBe(true)
    turn(first.emit)
    expect(first.live.view.get().budsGuessed).toBe(true)
    turn(first.emit)
    expect(first.live.view.get().budsGuessed).toBe(false)
    expect(first.modes).toEqual(['earsAndSpeaker'])
    first.live.dispose()

    const next = session({ kind: 'native', buds })
    next.emit(listening)
    next.emit({ type: 'route', event: guessRoute })
    // Remembered: played as one AirPod at once, and "both are in" offered quietly until the first turn has finished.
    expect(next.modes).toEqual(['earsAndSpeaker'])
    expect(next.live.view.get().budsGuessed).toBe(true)
    turn(next.emit)
    expect(next.live.view.get().budsGuessed).toBe(false)
    // The same connection does not offer it again (a route change for the same pair).
    next.emit({ type: 'route', event: { ...guessRoute, outputLatencyMs: 180 } })
    expect(next.live.view.get().budsGuessed).toBe(false)
    expect(next.modes).toEqual(['earsAndSpeaker', 'earsAndSpeaker'])
    expect(buds.count('AirPods 4')).toBe('one')
    // Another pair is its own question.
    next.emit({ type: 'route', event: { ...guessRoute, outputName: 'AirPods Pro + Speaker' } })
    expect(next.live.view.get().budsGuessed).toBe(true)
    next.live.dispose()
  })

  test('two AirPods: the correction is remembered and played the next time that pair connects', () => {
    const buds = createBudsMemory(createMemoryBudsStorage())
    const first = session({ kind: 'native', buds })
    first.emit(listening)
    first.emit({ type: 'route', event: guessRoute })
    first.live.correctBuds()
    expect(first.modes).toEqual(['splitEars'])
    first.live.dispose()
    const next = session({ kind: 'native', buds })
    next.emit(listening)
    next.emit({ type: 'route', event: guessRoute })
    expect(next.modes).toEqual(['splitEars'])
    expect(next.live.view.get().budsGuessed).toBe(false)
    next.live.dispose()
  })

  test('the quiet offer on a remembered pair: one tap says both are in, and it is remembered', () => {
    const buds = createBudsMemory(createMemoryBudsStorage())
    buds.remember('AirPods 4', 'one')
    const s = session({ kind: 'native', buds })
    s.emit(listening)
    s.emit({ type: 'route', event: guessRoute })
    expect(s.live.view.get().budsGuessed).toBe(true)
    s.live.correctBuds()
    expect(s.modes).toEqual(['earsAndSpeaker', 'splitEars'])
    expect(s.live.view.get().budsGuessed).toBe(false)
    expect(buds.count('AirPods 4')).toBe('two')
    s.live.dispose()
  })

  test('Motion access is asked for once, when AirPods are first seen and nobody is speaking', () => {
    const buds = createBudsMemory(createMemoryBudsStorage())
    let t = 10_000
    const level = (speech: boolean): LiveEvent => ({ type: 'level', event: { inputLevel: speech ? 0.5 : 0, isSpeechDetected: speech, isOwnerEarPlaying: false, isOtherEarPlaying: false, timestampMs: t } })
    const first = session({ kind: 'native', buds, now: () => t })
    first.emit(listening)
    first.emit(level(true))
    first.emit({ type: 'route', event: guessRoute })
    first.emit(level(true))
    expect(first.motionRequests()).toBe(0)
    t += 2000
    first.emit(level(false))
    t += 2000
    first.emit(level(false))
    expect(first.motionRequests()).toBe(1)
    first.emit({ type: 'route', event: guessRoute })
    t += 2000
    first.emit(level(false))
    expect(first.motionRequests()).toBe(1)
    first.live.dispose()
    const next = session({ kind: 'native', buds, now: () => t })
    next.emit(listening)
    next.emit({ type: 'route', event: guessRoute })
    t += 2000
    next.emit(level(false))
    expect(next.motionRequests()).toBe(0)
    next.live.dispose()
  })
})

describe('tone practice borrows the microphone', () => {
  function lending(hold: boolean | undefined) {
    const calls: string[] = []
    const fake = fakeEngine('native')
    const engine: LiveEngine = {
      ...fake.engine,
      start: async () => void calls.push('start'),
      stop: async () => void calls.push('stop'),
      ...(hold === undefined
        ? {}
        : {
            holdMicrophone: async (on: boolean) => {
              calls.push(on ? 'hold' : 'release')
              return hold
            },
          }),
    }
    const core = createLearningCore({ dictionary: loadDictionary(), storage: createMemoryStorage(), writeScheduler: { schedule: () => {} } })
    const live = createLiveSession({
      engine,
      core,
      config: () => ({ ...DEFAULT_LIVE_CONFIG, apiKey: 'k' }),
      speakerName: () => 'Lin',
      ready: () => true,
      saveClips: () => false,
      requestMicrophonePermission: async () => true,
    })
    const state = (s: 'listening' | 'idle') => fake.emit({ type: 'state', event: { state: s, issue: 'none', detail: '', timestampMs: 0 } })
    return { live, calls, state }
  }

  test('while listening, the engine lends it and keeps its sessions: no stop, no restart', async () => {
    const { live, calls, state } = lending(true)
    state('listening')
    const giveBack = await live.lendMicrophone()
    expect(typeof giveBack).toBe("function")
    giveBack!()
    giveBack!()
    expect(calls).toEqual(['hold', 'release'])
    expect(live.snapshot.get().paused).toBe(false)
  })

  test('an engine that cannot lend it is paused for the attempt and resumed after (a reconnect)', async () => {
    const { live, calls, state } = lending(undefined)
    state('listening')
    const giveBack = await live.lendMicrophone()
    expect(calls).toEqual(['stop'])
    expect(live.snapshot.get().paused).toBe(true)
    giveBack!()
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    expect(calls).toEqual(['stop', 'start'])
    expect(live.snapshot.get().paused).toBe(false)
  })

  test('nothing to lend when not listening, or when the owner paused', async () => {
    const idle = lending(true)
    idle.state('idle')
    expect(await idle.live.lendMicrophone()).toBeUndefined()
    const paused = lending(true)
    paused.state('listening')
    await paused.live.toggle()
    paused.calls.length = 0
    expect(await paused.live.lendMicrophone()).toBeUndefined()
    expect(paused.calls).toEqual([])
  })
})
