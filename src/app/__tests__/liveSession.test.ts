// The live session is the only path from the engine to the Live screen's feed. These tests drive it the way the app
// does (an engine's `subscribe` listener), never by calling the feed directly, so an event kind the session forgets
// to forward fails here.
// The native stubs first: the session reaches the kit (haptics) and so NitroUI.
import '../../screens/learn/__tests__/nativeHarness'
import { describe, expect, test } from 'bun:test'
import { createLearningCore, createMemoryStorage, loadDictionary, OWNER_SPEAKER, resetGeminiAvailability, type FetchLike } from '../../core'
import { DEFAULT_LIVE_CONFIG, type AudioRouteInfo, type LiveEngine, type LiveEvent, type MeterEvent, type OutputMode, type TranscriptEvent } from '../../live/types'
import { createBudsMemory, createMemoryBudsStorage, type BudsMemory } from '../buds'
import type { createLiveSession as CreateLiveSession } from '../liveSession'

// Loaded after the stubs are registered (a static import would reach NitroUI first).
const { createLiveSession } = (await import('../liveSession')) as { createLiveSession: typeof CreateLiveSession }

function fakeEngine(kind: 'demo' | 'native' = 'demo', meter = false) {
  const listeners = new Set<(event: LiveEvent) => void>()
  const meters = new Set<(event: MeterEvent) => void>()
  const modes: OutputMode[] = []
  /** What the feed told the engine about each run's voice, and the clips it asked to delete, in order. */
  const resolved: string[] = []
  const deleted: string[] = []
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
    deleteClip: async (id) => void deleted.push(id),
    resolveReaction: (id, outcome) => void resolved.push(`${id} ${outcome}`),
    getLatencySummary: () => ({}) as ReturnType<LiveEngine['getLatencySummary']>,
    getRoute: () => ({}) as ReturnType<LiveEngine['getRoute']>,
    requestMicrophonePermission: async () => true,
    ...(meter
      ? {
          subscribeMeter: (listener: (event: MeterEvent) => void) => {
            meters.add(listener)
            return () => void meters.delete(listener)
          },
        }
      : {}),
  }
  return {
    engine,
    modes,
    resolved,
    deleted,
    motionRequests: () => motionRequests,
    emit: (event: LiveEvent) => listeners.forEach((listener) => listener(event)),
    /** One meter reading: someone speaking or not at `atMs` (engine clock). */
    hear: (isVoice: boolean, atMs: number, isPhoneSpeaking = false) =>
      meters.forEach((listener) => listener({ bands: [0, 0, 0, 0, 0], level: 0, isVoice: isVoice && !isPhoneSpeaking, isPhoneSpeaking, timestampMs: atMs })),
  }
}

/** Timers by hand: `advance(ms)` runs what falls due. */
function manualTimers() {
  let t = 0
  const timers: { at: number; run: () => void; dead: boolean }[] = []
  return {
    schedule: (run: () => void, ms: number) => {
      const timer = { at: t + ms, run, dead: false }
      timers.push(timer)
      return () => void (timer.dead = true)
    },
    advance(ms: number) {
      const end = t + ms
      for (;;) {
        const next = timers.filter((x) => !x.dead && x.at <= end).sort((a, b) => a.at - b.at)[0]
        if (next === undefined) break
        t = next.at
        next.dead = true
        next.run()
      }
      t = end
    },
  }
}

function session(options: { kind?: 'demo' | 'native'; buds?: BudsMemory; now?: () => number; timers?: ReturnType<typeof manualTimers>; fetch?: FetchLike; meter?: boolean } = {}) {
  const fake = fakeEngine(options.kind, options.meter)
  const { engine, emit } = fake
  const core = createLearningCore({
    dictionary: loadDictionary(),
    storage: createMemoryStorage(),
    writeScheduler: { schedule: () => {} },
    ...(options.fetch === undefined ? {} : { gemini: { apiKey: () => 'test-key', fetch: options.fetch } }),
  })
  const live = createLiveSession({
    ...(options.timers === undefined ? {} : { schedule: options.timers.schedule }),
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
  return { live, emit, hear: fake.hear, core, modes: fake.modes, resolved: fake.resolved, deleted: fake.deleted, motionRequests: fake.motionRequests }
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
    const { live, emit, resolved } = session()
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
    expect(resolved).toEqual([])
    emit(said(a.text + b.text + c.text, [a, b, c], true, 5000))
    emit(reaction('reaction'))
    // Its voice is not heard.
    expect(resolved).toEqual(['r1 reaction'])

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

  // Round 3 (Opus UX 1, Sol 6): a same-language reaction left its logged line behind, forgot its disposition, and a late
  // translation for it opened it again as a second turn.
  describe("a candidate said inside the speaker's utterance: its translated voice follows the core's decision", () => {
    const a = seg('我给房东打了三次电话，他一直没接。', 'zh', 1000, 3000)
    const b = seg('Hundred percent, ', 'en', 3400)
    const c = seg('后来他说明天来修。', 'zh', 4200, 5000)
    const said = (segments: ReturnType<typeof seg>[], isFinal: boolean, timestampMs: number): LiveEvent => ({
      type: 'transcript',
      event: { utteranceId: 'u1', role: 'source', session: 'en', language: 'zh-Hans', text: segments.map((s) => s.text).join(''), isFinal, timestampMs, speechStartMs: 1000, segments },
    })
    // The engine's candidate: behaviour says reaction, its form does not; it holds the voice for the app.
    const candidate = (decision: 'pending' | 'reaction'): LiveEvent => ({
      type: 'reaction',
      event: {
        reactionId: 'r1', utteranceId: 'u1', language: 'en', text: 'Hundred percent,', holderLanguage: 'zh', startMs: 3400, endMs: 3700, speechMs: 600, units: 2,
        isShort: true, overlapsHolder: true, holderResumed: decision === 'reaction', afterQuestion: false, decision, voice: 'held', heldMs: 0, timestampMs: 4600,
      },
    })

    test('no meaning check: the core keeps it as words of the turn (S7), and its voice plays at once', () => {
      const { live, emit, resolved } = session()
      emit(said([a, b], false, 3400))
      emit(candidate('pending'))
      emit(said([a, b, c], true, 5000))
      emit(candidate('reaction'))
      expect(resolved).toEqual(['r1 turn'])
      live.dispose()
    })

    test('with a meaning check: its voice waits for the answer, then is dropped (react) or played (content)', async () => {
      resetGeminiAvailability()
      const answers: ((verdict: 'react' | 'content') => void)[] = []
      const fetch: FetchLike = (_url, init) =>
        new Promise((resolve) => {
          if (!init.body.includes('person B says')) return
          answers.push((verdict) => resolve({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: `{"verdict":"${verdict}","confidence":0.9}` }] } }] }) }))
        })
      const settle = async () => {
        for (let i = 0; i < 10; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0))
      }
      for (const verdict of ['react', 'content'] as const) {
        const { live, emit, resolved } = session({ kind: 'native', fetch })
        emit(said([a, b], false, 3400))
        emit(candidate('pending'))
        emit(said([a, b, c], true, 5000))
        emit(candidate('reaction'))
        expect(answers.length).toBe(1)
        expect(resolved).toEqual([])
        answers.shift()!(verdict)
        await settle()
        expect(resolved).toEqual([`r1 ${verdict === 'react' ? 'reaction' : 'turn'}`])
        live.dispose()
      }
    })
  })

  test('a same-language reaction leaves the log, is recorded on the holder\'s line, and stays a reaction for every later event', () => {
    const { live, emit, core, resolved, deleted } = session({ kind: 'native' })
    const said = (id: string, text: string, isFinal: boolean, timestampMs: number): LiveEvent => ({
      type: 'transcript',
      event: { utteranceId: id, role: 'source', session: 'en', language: 'zh-Hans', text, isFinal, timestampMs, speechStartMs: 1000 },
    })
    emit(said('u1', '我给房东打了三次电话，他一直没接。', true, 3000))
    emit(said('u2', '对对对，', true, 3700))
    emit({
      type: 'reaction',
      event: {
        reactionId: 'r1', utteranceId: 'u2', language: 'zh', text: '对对对，', holderLanguage: 'zh', startMs: 3400, endMs: 3700, speechMs: 300, units: 3,
        isShort: true, overlapsHolder: false, holderResumed: true, afterQuestion: false, decision: 'reaction', voice: 'none', heldMs: 0, timestampMs: 4600,
      },
    })
    // A late translation of the reaction, then the holder going on.
    emit({ type: 'transcript', event: { utteranceId: 'u2', role: 'translation', session: 'en', language: 'en', text: 'Right, right.', isFinal: true, timestampMs: 5200, speechStartMs: 3400 } })
    emit(said('u3', '后来他说明天来修。', true, 6000))
    emit({ type: 'transcript', event: { utteranceId: 'u2', role: 'translation', session: 'en', language: 'en', text: 'Right, right, right.', isFinal: true, timestampMs: 9000, speechStartMs: 3400 } })
    expect(live.feed.getLines().map((line) => line.id)).toEqual(['u1', 'u3'])
    expect(core.log.get('u2')).toBeUndefined()
    // Its saved clip goes with its logged line, and the engine is told it was a reaction.
    expect(deleted).toEqual(['u2'])
    expect(resolved).toEqual(['r1 reaction'])
    expect(core.log.get('u1')?.acks?.map((ack) => ack.text)).toEqual(['对对对'])
    // Nothing in it counts as heard: 对 was said only in the reaction.
    expect(core.log.byWord('对').map((u) => u.id)).toEqual([])
    live.dispose()
  })

  describe('a short line of its own is held off the feed until decided, then placed once (round 3)', () => {
    const said = (id: string, language: 'zh' | 'en', text: string, timestampMs: number, isFinal = true): LiveEvent => ({
      type: 'transcript',
      event: { utteranceId: id, role: 'source', session: language === 'zh' ? 'en' : 'zh-Hans', language: language === 'zh' ? 'zh-Hans' : 'en', text, isFinal, timestampMs, speechStartMs: timestampMs - 800 },
    })
    const translated = (id: string, language: 'zh' | 'en', text: string, timestampMs: number): LiveEvent => ({
      type: 'transcript',
      event: { utteranceId: id, role: 'translation', session: language === 'zh' ? 'zh-Hans' : 'en', language: language === 'zh' ? 'zh-Hans' : 'en', text, isFinal: true, timestampMs, speechStartMs: timestampMs - 1500 },
    })
    const run = (id: string, language: 'zh' | 'en', text: string, decision: 'pending' | 'reaction' | 'turn'): LiveEvent => ({
      type: 'reaction',
      event: {
        reactionId: `r-${id}`, utteranceId: id, language, text, holderLanguage: language === 'zh' ? 'en' : 'zh', startMs: 3400, endMs: 3700, speechMs: 300, units: 1,
        isShort: true, overlapsHolder: true, holderResumed: decision === 'reaction', afterQuestion: false, decision, voice: 'none', heldMs: 0, timestampMs: 4600,
      },
    })
    const ids = (live: { feed: { getLines(): readonly { id: string }[] } }) => live.feed.getLines().map((line) => line.id)
    const holderLine = '我给房东打了三次电话，他一直没接。'
    /** The short line's voice on the meter, 400 ms from its speech start (round 5: only a line known to be short is held). */
    const spoke = (hear: (isVoice: boolean, atMs: number) => void, pieceAt: number) => {
      for (let at = pieceAt - 760; at < pieceAt - 400 + 250; at += 33) hear(true, at)
      hear(false, pieceAt - 400 + 250)
    }

    test('the owner\'s "yeah" in her pause: never on the feed, never logged, an acknowledgement on her line', () => {
      const timers = manualTimers()
      const { live, emit, core, resolved, deleted, hear } = session({ kind: 'native', meter: true, timers })
      emit(said('u1', 'zh', holderLine, 3000))
      spoke(hear, 3700)
      emit(said('u2', 'en', 'Yeah.', 3700))
      // Held: not on the feed while undecided.
      expect(ids(live)).toEqual(['u1'])
      emit(run('u2', 'en', 'Yeah.', 'pending'))
      timers.advance(600)
      emit(run('u2', 'en', 'Yeah.', 'reaction'))
      emit(translated('u2', 'zh', '是的。', 5000))
      emit(said('u3', 'zh', '后来他说明天来修。', 5200))
      timers.advance(5000)
      expect(ids(live)).toEqual(['u1', 'u3'])
      expect(live.feed.getLines()[0]!.chunks!.flatMap((chunk) => chunk.acks ?? []).map((ack) => ack.text)).toEqual(['Yeah'])
      expect(core.log.get('u2')).toBeUndefined()
      expect(core.log.get('u1')?.acks).toEqual([{ id: 'u2', text: 'Yeah', language: 'en', speaker: OWNER_SPEAKER, chunk: live.feed.getLines()[0]!.chunks!.length - 1 }])
      // Never logged, so no clip to delete; its voice is not heard.
      expect(deleted).toEqual([])
      expect(resolved).toEqual(['r-u2 reaction'])
      live.dispose()
    })

    test('a decision that arrives before the line\'s first text is applied when the text comes', () => {
      const timers = manualTimers()
      const { live, emit, core, hear } = session({ kind: 'native', meter: true, timers })
      emit(said('u1', 'zh', holderLine, 3000))
      emit(run('u2', 'en', 'Yeah.', 'reaction'))
      spoke(hear, 3700)
      emit(said('u2', 'en', 'Yeah.', 3700))
      timers.advance(5000)
      expect(ids(live)).toEqual(['u1'])
      expect(core.log.get('u1')?.acks?.map((ack) => ack.text)).toEqual(['Yeah'])
      live.dispose()
    })

    test('no decision within the cap (a meaning check that never answers): placed as a turn, logged, and a late reaction decision changes nothing', () => {
      resetGeminiAvailability()
      const timers = manualTimers()
      const { live, emit, core, resolved, hear } = session({ kind: 'native', meter: true, timers, fetch: () => new Promise(() => {}) })
      emit(said('u1', 'zh', holderLine, 3000))
      spoke(hear, 3700)
      emit(said('u2', 'en', 'Totally.', 3700))
      emit(run('u2', 'en', 'Totally.', 'pending'))
      timers.advance(1199)
      expect(ids(live)).toEqual(['u1'])
      expect(resolved).toEqual([])
      timers.advance(1)
      expect(ids(live)).toEqual(['u1', 'u2'])
      // Placed as a turn: its held voice plays now.
      expect(resolved).toEqual(['r-u2 turn'])
      expect(core.log.get('u2')?.text).toBe('Totally.')
      live.feed.markPresented('u2')
      emit(run('u2', 'en', 'Totally.', 'reaction'))
      expect(ids(live)).toEqual(['u1', 'u2'])
      expect(core.log.get('u2')?.text).toBe('Totally.')
      expect(resolved).toEqual(['r-u2 turn'])
      live.dispose()
    })

    test('the engine says turn (the holder stopped): placed at once', () => {
      const timers = manualTimers()
      const { live, emit, hear } = session({ kind: 'native', meter: true, timers })
      emit(said('u1', 'zh', holderLine, 3000))
      spoke(hear, 3700)
      emit(said('u2', 'en', 'Oh no.', 3700))
      expect(ids(live)).toEqual(['u1'])
      emit(run('u2', 'en', 'Oh no.', 'turn'))
      expect(ids(live)).toEqual(['u1', 'u2'])
      live.dispose()
    })

    test('a reaction event the core would keep as a turn is kept as a turn (S7: unsure by form, no meaning check)', () => {
      const timers = manualTimers()
      const { live, emit, core, resolved, hear } = session({ kind: 'native', meter: true, timers })
      emit(said('u1', 'zh', holderLine, 3000))
      spoke(hear, 3700)
      emit(said('u2', 'en', 'Her phone died.', 3700))
      expect(ids(live)).toEqual(['u1'])
      emit(run('u2', 'en', 'Her phone died.', 'reaction'))
      expect(ids(live)).toEqual(['u1', 'u2'])
      // A turn: the engine plays the voice it held, at once.
      expect(resolved).toEqual(['r-u2 turn'])
      expect(core.log.get('u2')?.text).toBe('Her phone died.')
      expect(core.log.get('u1')?.acks).toBeUndefined()
      live.dispose()
    })

    test('lines whose form already makes them turns are not held: a question, or an answer to one', () => {
      const timers = manualTimers()
      const { live, emit, hear } = session({ kind: 'native', meter: true, timers })
      emit(said('u1', 'zh', holderLine, 3000))
      spoke(hear, 3700)
      emit(said('u2', 'en', 'What time?', 3700))
      expect(ids(live)).toEqual(['u1', 'u2'])
      emit(said('u3', 'zh', '你明天在家吗？', 6000))
      emit(said('u4', 'en', 'No.', 6600))
      expect(ids(live)).toEqual(['u1', 'u2', 'u3', 'u4'])
      live.dispose()
    })

    test('with a meaning check: the line waits for its answer, and is placed once by it', async () => {
      resetGeminiAvailability()
      const answers: ((verdict: 'react' | 'content') => void)[] = []
      // Only the meaning check answers; other calls (reply suggestions) never do in this test.
      const fetch: FetchLike = (_url, init) =>
        new Promise((resolve) => {
          if (!init.body.includes('person B says')) return
          answers.push((verdict) => resolve({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: `{"verdict":"${verdict}","confidence":0.9}` }] } }] }) }))
        })
      const settle = async () => {
        for (let i = 0; i < 10; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0))
      }
      for (const verdict of ['react', 'content'] as const) {
        const timers = manualTimers()
        const { live, emit, core, resolved, hear } = session({ kind: 'native', meter: true, timers, fetch })
        emit(said('u1', 'zh', holderLine, 3000))
        spoke(hear, 3700)
        emit(said('u2', 'en', 'Makes sense.', 3700))
        emit(run('u2', 'en', 'Makes sense.', 'reaction'))
        timers.advance(400)
        // The engine called it a reaction; the check has not answered: still held, text and voice.
        expect(ids(live)).toEqual(['u1'])
        expect(resolved).toEqual([])
        expect(answers.length).toBe(1)
        answers.shift()!(verdict)
        await settle()
        expect(resolved).toEqual([`r-u2 ${verdict === 'react' ? 'reaction' : 'turn'}`])
        timers.advance(2000)
        if (verdict === 'react') {
          expect(ids(live)).toEqual(['u1'])
          expect(core.log.get('u1')?.acks?.map((ack) => ack.text)).toEqual(['Makes sense'])
        } else {
          expect(ids(live)).toEqual(['u1', 'u2'])
          expect(core.log.get('u2')?.text).toBe('Makes sense.')
        }
        live.dispose()
      }
    })

    test('a reaction that grows into a turn opens as the newest turn; its acknowledgement, already shown, stays as it is', () => {
      const timers = manualTimers()
      const { live, emit, core, resolved, hear } = session({ kind: 'native', meter: true, timers })
      emit(said('u1', 'zh', holderLine, 3000, false))
      spoke(hear, 3700)
      emit(said('u2', 'en', 'Yeah,', 3700, false))
      emit(run('u2', 'en', 'Yeah,', 'reaction'))
      expect(ids(live)).toEqual(['u1'])
      emit(said('u2', 'en', 'Yeah, but I think we should call him again.', 4800))
      expect(ids(live)).toEqual(['u1', 'u2'])
      emit(said('u1', 'zh', holderLine, 5000))
      expect(core.log.get('u2')?.text).toBe('Yeah, but I think we should call him again.')
      expect(core.log.get('u1')?.acks).toBeUndefined()
      // Her chunk had closed, so "Yeah" was placed after it: it stays exactly as it is, and the turn opens under it
      // (calm transcript 11.11, "When "yeah" becomes a real reply").
      expect(live.feed.getLines()[0]!.chunks!.flatMap((chunk) => chunk.acks ?? []).map((ack) => ack.text)).toEqual(['Yeah'])
      // The engine was told reaction for "Yeah," and then turn once it grew: the rest of its voice is heard.
      expect(resolved).toEqual(['r-u2 reaction', 'r-u2 turn'])
      live.dispose()
    })

    test('with no meaning check, a line that is no reaction by its form is a turn at the engine\'s first report (S7)', () => {
      const timers = manualTimers()
      const { live, emit, resolved, hear } = session({ kind: 'native', meter: true, timers })
      emit(said('u1', 'zh', holderLine, 3000))
      spoke(hear, 3700)
      emit(said('u2', 'en', 'Her phone died.', 3700))
      expect(ids(live)).toEqual(['u1'])
      emit(run('u2', 'en', 'Her phone died.', 'pending'))
      expect(ids(live)).toEqual(['u1', 'u2'])
      expect(resolved).toEqual(['r-u2 turn'])
      live.dispose()
    })
  })

  describe('only a line short in speech is held (round 4): the voice activity of the engine\'s meter decides', () => {
    // The engine's clock: the holder's statement ends, a reply or a reaction begins at 4000; its first piece arrives
    // about a second into it (tools/live-probe runs: 1.0–1.7 s), as the recorded runs show.
    const piece = (id: string, language: 'zh' | 'en', text: string, timestampMs: number, speechStartMs: number): LiveEvent => ({
      type: 'transcript',
      event: { utteranceId: id, role: 'source', session: language === 'zh' ? 'en' : 'zh-Hans', language: language === 'zh' ? 'zh-Hans' : 'en', text, isFinal: false, timestampMs, speechStartMs },
    })
    const ids = (live: { feed: { getLines(): readonly { id: string }[] } }) => live.feed.getLines().map((line) => line.id)
    const run = (id: string, language: 'zh' | 'en', text: string, decision: 'pending' | 'reaction' | 'turn'): LiveEvent => ({
      type: 'reaction',
      event: {
        reactionId: `r-${id}`, utteranceId: id, language, text, holderLanguage: language === 'zh' ? 'en' : 'zh', startMs: 4000, endMs: 4450, speechMs: 450, units: 1,
        isShort: true, overlapsHolder: true, holderResumed: decision === 'reaction', afterQuestion: false, decision, voice: 'none', heldMs: 0, timestampMs: 5150,
      },
    })
    const holderSaid: LiveEvent = {
      type: 'transcript',
      event: { utteranceId: 'u1', role: 'source', session: 'en', language: 'zh-Hans', text: '我今天下班以后去超市买了很多菜。', isFinal: true, timestampMs: 3500, speechStartMs: 500 },
    }
    /** Voice readings every 33 ms over [from, to), then the reading without voice 250 ms after the last voiced moment. */
    const voiced = (hear: (isVoice: boolean, atMs: number) => void, from: number, to: number, until = Number.POSITIVE_INFINITY) => {
      for (let at = from + 40; at < Math.min(to + 250, until); at += 33) hear(true, at)
      if (to + 250 <= until) hear(false, to + 250)
    }

    test('a reply still being said when its first piece arrives, past a reaction\'s length: placed with that piece', () => {
      const timers = manualTimers()
      const { live, emit, hear } = session({ kind: 'native', timers, meter: true })
      emit(holderSaid)
      voiced(hear, 4000, 6200, 5300)
      emit(piece('u2', 'en', 'So I think', 5300, 4000))
      expect(ids(live)).toEqual(['u1', 'u2'])
      live.dispose()
    })

    test('a reply whose first piece comes early: held only until its voice passes a reaction\'s length', () => {
      const timers = manualTimers()
      const { live, emit, hear } = session({ kind: 'native', timers, meter: true })
      emit(holderSaid)
      voiced(hear, 4000, 6200, 5000)
      emit(piece('u2', 'en', 'So I think', 5000, 4000))
      expect(ids(live)).toEqual(['u1'])
      // Still speaking: the first reading past 1200 ms of voice places it (5207 ms here), long before the next piece.
      for (let at = 5007; at <= 5250; at += 33) hear(true, at)
      expect(ids(live)).toEqual(['u1', 'u2'])
      live.dispose()
    })

    test('a reaction over by its first piece is held until decided, and its voice never reaches the limit', () => {
      const timers = manualTimers()
      const { live, emit, hear } = session({ kind: 'native', timers, meter: true })
      emit(holderSaid)
      voiced(hear, 4000, 4450)
      emit(piece('u2', 'en', 'Yeah,', 5150, 4000))
      emit(run('u2', 'en', 'Yeah,', 'pending'))
      // The holder goes on 600 ms after it: a new utterance, so its voice is not the reaction's.
      voiced(hear, 5050, 7000, 5600)
      timers.advance(400)
      expect(ids(live)).toEqual(['u1'])
      emit(run('u2', 'en', 'Yeah,', 'reaction'))
      timers.advance(2000)
      expect(ids(live)).toEqual(['u1'])
      expect(live.feed.getLines()[0]!.chunks!.flatMap((chunk) => chunk.acks ?? []).map((ack) => ack.text)).toEqual(['Yeah'])
      live.dispose()
    })

    // Round 5: in the default mode the engine mutes its meter while the phone itself speaks from the loudspeaker
    // (`isPhoneSpeaking`), so a line said then has no voice activity. It cannot be known to be short: not held.
    const phone = (hear: (isVoice: boolean, atMs: number, isPhoneSpeaking?: boolean) => void, from: number, to: number) => {
      for (let at = from; at < to; at += 33) hear(false, at, true)
    }

    test('a line begun while the phone speaks with no sentence end yet is still being said: placed with its first piece, never held', () => {
      const timers = manualTimers()
      const { live, emit, hear } = session({ kind: 'native', timers, meter: true })
      emit(holderSaid)
      phone(hear, 3000, 5600)
      emit(piece('u2', 'en', 'So I think', 5000, 4000))
      expect(ids(live)).toEqual(['u1', 'u2'])
      live.dispose()
    })

    test('a held line whose voice the phone then mutes is placed at that reading', () => {
      const timers = manualTimers()
      const { live, emit, hear } = session({ kind: 'native', timers, meter: true })
      emit(holderSaid)
      voiced(hear, 4000, 6200, 4800)
      emit(piece('u2', 'en', 'So I think', 4800, 4000))
      expect(ids(live)).toEqual(['u1'])
      // The phone starts speaking 900 ms into the line, while it is still being said: its length is now unknown.
      hear(false, 4900, true)
      expect(ids(live)).toEqual(['u1', 'u2'])
      live.dispose()
    })

    // Round 6: with no voice activity, the transcript's shape. (No key here: a line that is no reaction by its form, 没错
    // or 可以, is a turn at the engine's first report by S7 whatever its shape, so these use reactions by form.) The owner's English statement; its Chinese plays from the
    // phone over [3000, 7000); the roommate's line begins at 4000 under it.
    const ownerSaid: LiveEvent = {
      type: 'transcript',
      event: { utteranceId: 'u1', role: 'source', session: 'zh-Hans', language: 'en', text: 'I went to the supermarket after work and bought a lot of vegetables.', isFinal: true, timestampMs: 3500, speechStartMs: 500 },
    }
    const ownerGoesOn = (at: number): LiveEvent => ({
      type: 'transcript',
      event: { utteranceId: 'u3', role: 'source', session: 'zh-Hans', language: 'en', text: 'And then I cooked dinner for everyone.', isFinal: false, timestampMs: at, speechStartMs: at - 1100 },
    })

    test('a short line under the phone that already ends its sentence is known to be short: held until decided, never a turn on screen', () => {
      const timers = manualTimers()
      const { live, emit, hear, resolved } = session({ kind: 'native', timers, meter: true })
      emit(ownerSaid)
      phone(hear, 3000, 7000)
      emit(piece('u2', 'zh', '对对对。', 5100, 4000))
      emit(run('u2', 'zh', '对对对', 'pending'))
      expect(ids(live)).toEqual(['u1'])
      // The owner goes on: the engine reports S4, and the line is the acknowledgement under the owner's chunk.
      emit(ownerGoesOn(5900))
      emit(run('u2', 'zh', '对对对', 'reaction'))
      timers.advance(2000)
      expect(ids(live)).toEqual(['u1', 'u3'])
      expect(live.feed.getLines()[0]!.chunks!.flatMap((chunk) => chunk.acks ?? []).map((ack) => ack.text)).toEqual(['对对对'])
      expect(resolved).toEqual(['r-u2 reaction'])
      // The next lines of the conversation: the owner's turn goes on as its own line, nothing re-placed.
      emit({ type: 'transcript', event: { ...(ownerGoesOn(6900).event as TranscriptEvent), text: 'And then I cooked dinner for everyone. It was a lot.' } })
      expect(ids(live)).toEqual(['u1', 'u3'])
      live.dispose()
    })

    test('a marked short line that goes on is placed at the piece that opens it again, as a turn, with its voice', () => {
      const timers = manualTimers()
      const { live, emit, hear, resolved } = session({ kind: 'native', timers, meter: true })
      emit(ownerSaid)
      phone(hear, 3000, 7000)
      // Gemini closed it, then reopened it 17 ms later (as it did with the recorded 可以。 → 可以，).
      emit(piece('u2', 'zh', '好。', 5065, 4000))
      emit(run('u2', 'zh', '好', 'pending'))
      expect(ids(live)).toEqual(['u1'])
      emit(piece('u2', 'zh', '好，', 5082, 4000))
      expect(ids(live)).toEqual(['u1', 'u2'])
      expect(resolved).toEqual(['r-u2 turn'])
      live.dispose()
    })

    test('a marked short line that grows into a sentence is placed at that piece', () => {
      const timers = manualTimers()
      const { live, emit, hear } = session({ kind: 'native', timers, meter: true })
      emit(ownerSaid)
      phone(hear, 3000, 7000)
      emit(piece('u2', 'zh', '好。', 5000, 4000))
      emit(run('u2', 'zh', '好', 'pending'))
      expect(ids(live)).toEqual(['u1'])
      timers.advance(900)
      emit(piece('u2', 'zh', '好。我明天去买。', 5900, 4000))
      expect(ids(live)).toEqual(['u1', 'u2'])
      live.dispose()
    })

    test('a short line under the phone that ends on a comma is still being said: placed at once', () => {
      const timers = manualTimers()
      const { live, emit, hear } = session({ kind: 'native', timers, meter: true })
      emit(ownerSaid)
      phone(hear, 3000, 7000)
      emit(piece('u2', 'zh', '好啊，', 5200, 4000))
      expect(ids(live)).toEqual(['u1', 'u2'])
      live.dispose()
    })

    test('a line heard past a reaction\'s length before the phone cut it is long, whatever its mark', () => {
      const timers = manualTimers()
      const { live, emit, hear } = session({ kind: 'native', timers, meter: true })
      emit(ownerSaid)
      voiced(hear, 4000, 6000, 5300)
      phone(hear, 5300, 7000)
      emit(piece('u2', 'zh', '没错。', 5500, 4000))
      expect(ids(live)).toEqual(['u1', 'u2'])
      live.dispose()
    })

    test('a marked line cut by the phone while still short is held: its shape decides', () => {
      const timers = manualTimers()
      const { live, emit, hear } = session({ kind: 'native', timers, meter: true })
      emit(ownerSaid)
      voiced(hear, 4000, 6000, 4500)
      phone(hear, 4500, 7000)
      emit(piece('u2', 'zh', '对对对。', 5100, 4000))
      emit(run('u2', 'zh', '对对对', 'pending'))
      expect(ids(live)).toEqual(['u1'])
      // Undecided at the hold's end: a turn.
      timers.advance(1300)
      expect(ids(live)).toEqual(['u1', 'u2'])
      live.dispose()
    })

    test('a short line that ended before the phone spoke is still known to be short, and held', () => {
      const timers = manualTimers()
      const { live, emit, hear } = session({ kind: 'native', timers, meter: true })
      emit(holderSaid)
      voiced(hear, 4000, 4450)
      phone(hear, 4800, 6000)
      emit(piece('u2', 'en', 'Yeah,', 5150, 4000))
      emit(run('u2', 'en', 'Yeah,', 'pending'))
      expect(ids(live)).toEqual(['u1'])
      live.dispose()
    })
  })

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
