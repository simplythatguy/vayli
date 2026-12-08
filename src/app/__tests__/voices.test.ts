// Speaker recognition through the real path (docs/speaker-id.md §8): the engine's speaker events → the live session →
// TurnSpeakers → the feed's turns. A turn's side comes from the voice when the decision is sure when it opens, else
// from the language; it never changes; only its name line may change later, in a room the turn always keeps.
import '../../screens/learn/__tests__/nativeHarness'
import { describe, expect, test } from 'bun:test'
import { createLearningCore, createMemoryStorage, loadDictionary, type LearningCore } from '../../core'
import { DEFAULT_LIVE_CONFIG, type LiveEngine, type LiveEvent, type SpeakerEvent } from '../../live/types'
import type { createLiveSession as CreateLiveSession } from '../liveSession'
import { createVoices, fixtureVoiceBook, type VoicesFixture } from '../voices'

const { createLiveSession } = (await import('../liveSession')) as { createLiveSession: typeof CreateLiveSession }

function setup(stage: VoicesFixture) {
  const listeners = new Set<(event: LiveEvent) => void>()
  const speakerListeners = new Set<(event: SpeakerEvent) => void>()
  const engine: LiveEngine = {
    kind: 'native',
    start: async () => {},
    stop: async () => {},
    subscribe: (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    subscribeSpeakers: (l) => {
      speakerListeners.add(l)
      return () => speakerListeners.delete(l)
    },
    saveClip: async () => '',
    getLatencySummary: () => ({}) as ReturnType<LiveEngine['getLatencySummary']>,
    getRoute: () => ({}) as ReturnType<LiveEngine['getRoute']>,
    requestMicrophonePermission: async () => true,
  }
  const core: LearningCore = createLearningCore({ dictionary: loadDictionary(), storage: createMemoryStorage(), writeScheduler: { schedule: () => {} } })
  const voices = createVoices(fixtureVoiceBook(stage))
  // The feed's timers by hand: "This is me" moves a moment after a turn is shown (`flush`).
  const due: (() => void)[] = []
  const flush = () => due.splice(0).forEach((run) => run())
  const live = createLiveSession({
    schedule: (run, ms) => {
      if (ms > 0) return () => {}
      due.push(run)
      return () => {
        const at = due.indexOf(run)
        if (at >= 0) due.splice(at, 1)
      }
    },
    engine,
    core,
    config: () => ({ ...DEFAULT_LIVE_CONFIG, apiKey: '' }),
    speakerName: () => 'Speaker 1',
    ready: () => true,
    saveClips: () => false,
    requestMicrophonePermission: async () => true,
    voices,
  })
  const emit = (event: LiveEvent) => listeners.forEach((l) => l(event))
  const decide = (utteranceId: string, speakerId: string | undefined, extra: Partial<SpeakerEvent> = {}) =>
    speakerListeners.forEach((l) =>
      l({
        utteranceId,
        ...(speakerId === undefined ? {} : { speakerId }),
        status: speakerId === undefined ? 'unknown' : 'confirmed',
        reason: 'match',
        confidence: 0.86,
        ownerProbability: 0,
        ownerConfidence: 0.93,
        speechSeconds: 1.5,
        isOwner: false,
        isFinal: false,
        revisesEarlier: false,
        startMs: 0,
        endMs: 1500,
        timestampMs: 0,
        ...extra,
      }),
    )
  const say = (id: string, spoken: 'en' | 'zh', said: string, translation: string) => {
    const other = spoken === 'en' ? 'zh-Hans' : 'en'
    emit({ type: 'transcript', event: { utteranceId: id, role: 'source', session: other, language: spoken === 'en' ? 'en' : 'zh-Hans', text: said, isFinal: true, timestampMs: 1000, speechStartMs: 0 } })
    emit({ type: 'transcript', event: { utteranceId: id, role: 'translation', session: other, language: other, text: translation, isFinal: true, timestampMs: 1400, speechStartMs: 0 } })
  }
  const line = (id: string) => live.feed.getLines().find((l) => l.id === id)!
  /** The stager shows these turns. */
  const show = (...ids: string[]) => {
    for (const id of ids) live.feed.markPresented(id)
    flush()
  }
  return { live, core, voices, say, decide, line, show }
}

describe('turns by voice', () => {
  test("with the owner known: Lin's English is her turn, named; the owner's Chinese is the owner's turn", () => {
    const { live, core, say, decide, line } = setup('owner')
    decide('u1', 'v1')
    say('u1', 'zh', '你今天晚上在家吃饭吗？', 'Are you eating at home tonight?')
    decide('u2', 'v1')
    say('u2', 'en', 'Did you see my keys?', '你看到我的钥匙了吗？')
    decide('u3', 'v3', { isOwner: true })
    say('u3', 'zh', '在桌子上。', 'On the table.')

    // Lin's English: her side, English leads (what she said), named because it is not obvious who spoke (11.5).
    expect(line('u2').source).toBe('roommate')
    expect(line('u2').speaker).toBe('Lin')
    expect(line('u2').words.some((w) => w.spotlight === true)).toBe(false)
    // The lead is by side: what Lin said in English leads; the owner's Chinese leads (the kit draws `lead` first).
    expect(line('u2').chunks!.map((c) => c.lead ?? (c.spoken === 'zh' ? 'en' : 'zh'))).toEqual(['en'])
    expect(line('u3').chunks!.map((c) => c.lead ?? (c.spoken === 'zh' ? 'en' : 'zh'))).toEqual(['zh'])
    // Without voices deciding, the translation leads as before.
    expect(line('u1').chunks!.every((c) => c.lead === undefined)).toBe(true)
    // The owner's Chinese: the owner's side, no name, no spotlight (11.6).
    expect(line('u3').source).toBe('owner')
    expect(line('u3').speaker).toBeUndefined()
    expect(line('u3').words.some((w) => w.spotlight === true)).toBe(false)
    // Every turn keeps its name line's room, so a name arriving later moves nothing.
    for (const id of ['u1', 'u2', 'u3']) expect(line(id).speakerSlot).toBe(true)
    // Recorded with the right speaker and the language actually said.
    expect(core.log.get('u3')).toMatchObject({ speaker: 'owner', language: 'zh', text: '在桌子上。' })
    expect(core.log.get('u2')).toMatchObject({ speaker: 'v1', language: 'en', text: 'Did you see my keys?' })
    live.dispose()
  })

  test('no decision yet: the language decides the side; a late name changes only the name line', () => {
    const { live, say, decide, line } = setup('owner')
    say('u1', 'zh', '你今天晚上在家吃饭吗？', 'Are you eating at home tonight?')
    say('u2', 'zh', '我先走了，晚上见。', 'I’m heading out, see you tonight.')
    const before = line('u2')
    expect(before.source).toBe('roommate')
    expect(before.speaker).toBeUndefined()
    decide('u1', 'v1', { isFinal: true })
    decide('u2', 'v2', { isFinal: true })
    const after = line('u2')
    // A change of speaker, now known: Speaker 2 is named in the room kept for it; nothing else about the turn changed.
    expect(after.speaker).toBe('Speaker 2')
    expect(after.source).toBe(before.source)
    expect(after.chunks).toBe(before.chunks)
    expect(after.speakerSlot).toBe(true)
    // The first turn's time line takes the name too.
    expect(line('u1').speaker).toMatch(/^Lin · \d{1,2}:\d{2} (AM|PM)$/)
    live.dispose()
  })

  test('a decision that is not sure (provisional) never sets the side or a name', () => {
    const { live, say, decide, line } = setup('owner')
    decide('u1', 'v1', { status: 'provisional' })
    say('u1', 'en', 'Did you see my keys?', '你看到我的钥匙了吗？')
    expect(line('u1').source).toBe('owner')
    expect(line('u1').speaker).toBeUndefined()
    live.dispose()
  })

  test('while the owner is not known: the language decides, a named turn offers "This is me", and claiming it makes that voice the owner', () => {
    const { live, voices, say, decide, line, show } = setup('confirmed')
    decide('u1', 'v1')
    say('u1', 'zh', '你今天晚上在家吃饭吗？', 'Are you eating at home tonight?')
    decide('u2', 'v3')
    say('u2', 'zh', '在桌子上。', 'On the table.')
    // The owner's Chinese, by language: a roommate turn for now, with its voice's name; the quiet offer once it is shown.
    expect(line('u2').source).toBe('roommate')
    expect(line('u2').speaker).toBe('Speaker 3')
    expect(line('u2').offerIsMe).toBeUndefined()
    show('u1', 'u2')
    expect(line('u2').offerIsMe).toBe(true)
    live.claimTurn('u2')
    expect(voices.speakers().find((s) => s.id === 'v3')?.isOwner).toBe(true)
    // The owner's own turns carry no name; the side of a turn already shown does not change.
    expect(line('u2').speaker).toBeUndefined()
    expect(line('u2').source).toBe('roommate')
    expect(line('u1').offerIsMe).toBeUndefined()
    live.dispose()
  })

  test('the log follows: a voice decided after the line was logged, then "This is me"', () => {
    const { live, core, say, decide } = setup('confirmed')
    // No decision yet when the line is final: logged as the one roommate.
    say('u1', 'zh', '在桌子上。', 'On the table.')
    expect(core.log.get('u1')?.speaker).toBe('S1')
    // The voice is decided late (sure, final): the logged line moves to that voice.
    decide('u1', 'v3', { isFinal: true })
    expect(core.log.get('u1')?.speaker).toBe('v3')
    expect(core.log.bySpeaker('v3').map((u) => u.id)).toEqual(['u1'])
    expect(core.log.bySpeaker('S1')).toEqual([])
    // "This is me" on that turn: the line was the owner's.
    live.claimTurn('u1')
    expect(core.log.get('u1')?.speaker).toBe('owner')
    expect(core.log.bySpeaker('v3')).toEqual([])
    live.dispose()
  })

  // Sol X1: owner known; Lin's English arrives before any decision (the language rule puts it on the owner's side); a
  // final 0.99 decision then names Lin.
  test('a late sure decision, turn already on screen: the log says Lin, the name shows, the text and its lead stay', () => {
    const { live, core, say, decide, line } = setup('owner')
    say('u1', 'en', 'Did you see my keys?', '你看到我的钥匙了吗？')
    live.feed.markPresented('u1')
    const before = line('u1')
    expect(before.source).toBe('owner')
    expect(core.log.get('u1')?.speaker).toBe('owner')
    decide('u1', 'v1', { isFinal: true, confidence: 0.99 })
    const after = line('u1')
    expect(core.log.get('u1')?.speaker).toBe('v1')
    expect(after.speaker).toBe('Lin')
    // Shown text stays where it is: same side, same chunk objects, so the same lead and secondary lines.
    expect(after.source).toBe('owner')
    expect(after.chunks).toBe(before.chunks)
    expect(after.speakerSlot).toBe(true)
    live.dispose()
  })

  test('a late sure decision before the turn is presented: the turn takes the corrected side and lead', () => {
    const { live, core, say, decide, line } = setup('owner')
    say('u1', 'en', 'Did you see my keys?', '你看到我的钥匙了吗？')
    expect(line('u1').source).toBe('owner')
    decide('u1', 'v1', { isFinal: true, confidence: 0.99 })
    expect(line('u1').source).toBe('roommate')
    expect(line('u1').speaker).toMatch(/^Lin · /)
    // Lin's English leads (what she said), as for a turn whose side was known when it opened.
    expect(line('u1').chunks!.map((c) => c.lead ?? (c.spoken === 'zh' ? 'en' : 'zh'))).toEqual(['en'])
    expect(core.log.get('u1')?.speaker).toBe('v1')
    // Presented from now on: a later decision changes only the name.
    live.feed.markPresented('u1')
    decide('u1', 'v3', { isFinal: true, confidence: 0.99, isOwner: true })
    expect(line('u1').source).toBe('roommate')
    expect(line('u1').speaker).toMatch(/^\d{1,2}:\d{2} (AM|PM)$/)
    expect(core.log.get('u1')?.speaker).toBe('owner')
    live.dispose()
  })

  test('"This is me" sits on one turn on screen: the most recent that shows a number, never a name', () => {
    const { live, say, decide, line, show } = setup('confirmed')
    decide('u1', 'v1')
    say('u1', 'zh', '你今天晚上在家吃饭吗？', 'Are you eating at home tonight?')
    show('u1')
    // Lin has a name: never "Lin  This is me".
    expect(line('u1').speaker).toMatch(/^Lin · /)
    expect(line('u1').offerIsMe).toBeUndefined()
    decide('u2', 'v3')
    say('u2', 'zh', '在桌子上。', 'On the table.')
    expect(line('u2').speaker).toBe('Speaker 3')
    // Not on a turn that is not on screen yet.
    expect(line('u2').offerIsMe).toBeUndefined()
    show('u2')
    expect(line('u1').offerIsMe).toBeUndefined()
    expect(line('u2').offerIsMe).toBe(true)
    // The same voice goes on: its name is not repeated, so the offer stays where the name is.
    decide('u3', 'v3')
    say('u3', 'zh', '我先走了。', 'I’m heading out.')
    show('u3')
    expect(line('u3').speaker).toBeUndefined()
    expect(line('u3').offerIsMe).toBeUndefined()
    expect(line('u2').offerIsMe).toBe(true)
    live.dispose()
  })

  test('the first time a voice the module is unsure of speaks Chinese while the owner is unknown, that turn offers "This is me"', () => {
    const { live, voices, say, decide, line, show } = setup('confirmed')
    say('u0', 'zh', '你今天晚上在家吃饭吗？', 'Are you eating at home tonight?')
    decide('u1', 'v3', { status: 'provisional', confidence: 0.4 })
    say('u1', 'zh', '我想吃饺子。', 'I want to eat dumplings.')
    show('u0', 'u1')
    // No name (the voice is not sure), only the quiet offer.
    expect(line('u1').speaker).toBeUndefined()
    expect(line('u1').offerIsMe).toBe(true)
    expect(line('u0').offerIsMe).toBeUndefined()
    live.claimTurn('u1')
    expect(voices.speakers().find((s) => s.id === 'v3')?.isOwner).toBe(true)
    expect(line('u1').offerIsMe).toBeUndefined()
    live.dispose()
  })

  // Since bab54d7 the engine sets `isOwner` on every segment matched to the owner's voice, however sure the match;
  // how sure stays in `confidence`. A weak owner match is unsure: it never moves a turn or its log line.
  test('a late owner match that is not sure leaves the turn and its log as they were; a sure one corrects both', () => {
    const { live, core, say, decide, line } = setup('owner')
    say('u1', 'zh', '在桌子上。', 'On the table.')
    expect(line('u1').source).toBe('roommate')
    decide('u1', 'v3', { isFinal: true, isOwner: true, confidence: 0.5, ownerProbability: 0.5 })
    expect(line('u1').source).toBe('roommate')
    expect(core.log.get('u1')?.speaker).toBe('S1')
    decide('u1', 'v3', { isFinal: true, isOwner: true, confidence: 0.95, ownerProbability: 0.95 })
    expect(line('u1').source).toBe('owner')
    expect(core.log.get('u1')?.speaker).toBe('owner')
    live.dispose()
  })

  test('a rename from the name line reaches the voiceprint and every turn of that voice', () => {
    const { live, voices, say, decide, line } = setup('owner')
    decide('u1', 'v2')
    say('u1', 'zh', '我先走了，晚上见。', 'I’m heading out, see you tonight.')
    expect(line('u1').speaker).toMatch(/^Speaker 2 · /)
    expect(live.renameVoice('u1', 'Wei')).toBe(true)
    expect(voices.speakers().find((s) => s.id === 'v2')?.name).toBe('Wei')
    expect(line('u1').speaker).toMatch(/^Wei · /)
    live.dispose()
  })
})
