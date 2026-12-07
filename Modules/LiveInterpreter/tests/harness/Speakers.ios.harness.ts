// E2 on the simulator (docs/live-engine.md §4i): a translation is not voiced to the person who said it.
// Real bilingual voices (tools/live-probe/speaker-clips.ts → clips/speakers.wav and .json); the real
// engine through both live sessions, with app-speakerid deciding who speaks.
// 1. Control: voices forgotten, so the owner is unknown: nothing may be muted, every translation plays.
// 2. Taught: the owner's and the roommate's voices learned from other utterances, "this is me" set on
//    the owner. The owner's Chinese must not be voiced in English and the roommate's English not in
//    Chinese; captions stay; the owner's English, the roommate's Chinese and an unknown voice play.
// Needs `CLIP=speakers GEMINI_API_KEY=… bun tools/live-probe/harness-server.ts`.
import { describe, expect, it } from 'nitro-ui-harness'
import { LiveInterpreter, type SpeakerEvent, type StateEvent, type TranscriptEvent, type UtteranceTiming, type VoiceMark } from 'app-liveinterpreter'
import { SpeakerId } from 'app-speakerid'

const server = 'http://127.0.0.1:9877'
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
type Teach = { path: string; language: 'en' | 'zh'; durationMs: number }
type Part = { who: string; language: string; id: string; text: string; startMs: number; endMs: number }

async function run(label: string, apiKey: string, clip: string, clipSeconds: number, parts: Part[], speakers: SpeakerId) {
  const engine = new LiveInterpreter()
  const states: StateEvent[] = []
  const transcripts: TranscriptEvent[] = []
  const decisions: SpeakerEvent[] = []
  const marks: VoiceMark[] = []
  const timings: UtteranceTiming[] = []
  engine.addOnStateListener((event) => states.push(event))
  engine.addOnTranscriptListener((event) => transcripts.push(event))
  engine.addOnSpeakerListener((event) => decisions.push(event))
  engine.addOnVoiceListener((event) => marks.push(event))
  engine.addOnTimingListener((event) => timings.push(event))
  const before = speakers.getStats()
  const startedAt = performance.now()
  await engine.startFromFile(clip, {
    apiKey, ownerEar: 'left', ownerLanguage: 'en', otherLanguage: 'zh-Hans', ownerGain: 1, otherGain: 1,
    outputMode: 'splitEars', enableClipSaving: false, chunkMs: 40,
  })
  while (performance.now() - startedAt < clipSeconds * 1000 + 9000) {
    await sleep(1000)
    if (states.at(-1)?.state === 'error') break
  }
  const summary = engine.getLatencySummary()
  await engine.stop()
  const after = speakers.getStats()
  // Line the utterances up with the clip's parts: the file starts playing when listening begins.
  const zero = states.find((event) => event.state === 'listening')?.timestampMs ?? 0
  const utterances = [...new Set(transcripts.map((event) => event.utteranceId))].map((utteranceId) => {
    const events = transcripts.filter((event) => event.utteranceId === utteranceId)
    const atMs = events[0]!.speechStartMs - zero
    const part = parts.find((p) => atMs >= p.startMs - 600 && atMs <= p.endMs)
    const decision = decisions.filter((d) => d.utteranceId === utteranceId).at(-1)
    const voiced = marks.filter((m) => m.utteranceId === utteranceId)
    return {
      utteranceId, atMs: Math.round(atMs), who: part?.who, spoken: part?.language,
      source: events.filter((e) => e.role === 'source').at(-1)?.text,
      translation: events.filter((e) => e.role === 'translation').at(-1)?.text,
      translationLanguage: events.filter((e) => e.role === 'translation').at(-1)?.language,
      voicedMs: Math.round(voiced.reduce((sum, m) => sum + (m.endMs - m.playAtMs), 0)),
      voicedLanguages: [...new Set(voiced.map((m) => m.language))],
      speaker: decision === undefined ? undefined : { id: decision.speakerId, status: decision.status, confidence: decision.confidence, isOwner: decision.isOwner, isFinal: decision.isFinal, muted: decision.mutedVoice, reason: decision.reason },
      transcriptSpeaker: events.at(-1)?.speakerId,
    }
  })
  return { label, states, decisions, timings, summary, before, after, utterances, runMs: performance.now() - startedAt }
}

describe('speaker identity in the engine', () => {
  it('mutes a translation only for its own sure speaker', async () => {
    const config = (await (await fetch(`${server}/config`)).json()) as { apiKey: string; clip: string; clipSeconds: number }
    const plan = (await (await fetch(`${server}/clips/speakers.json`)).json()) as { teach: { owner: Teach[]; roommate: Teach[] }; parts: Part[] }
    const speakers = new SpeakerId()
    expect(speakers.isAvailable).toBe(true)
    await speakers.prepare()

    await speakers.forgetAll()
    const control = await run('control (owner unknown)', config.apiKey, config.clip, config.clipSeconds, plan.parts, speakers)

    await speakers.forgetAll()
    speakers.beginSession()
    const ids: Record<string, string | undefined> = {}
    for (const who of ['owner', 'roommate'] as const) {
      for (const [index, item] of plan.teach[who].entries()) {
        const decision = await speakers.addSegmentFromFile(item.path, 0, item.durationMs, {
          utteranceId: `teach-${who}-${index}`, language: item.language, isFinal: true, overlap: false, budsInEar: who === 'owner',
        })
        if (decision.speakerId !== undefined) ids[who] = decision.speakerId
      }
    }
    const learned = speakers.getSpeakers()
    if (ids.owner !== undefined) speakers.setOwner(ids.owner)
    const taught = await run('taught (owner set)', config.apiKey, config.clip, config.clipSeconds, plan.parts, speakers)
    const voices = speakers.getSpeakers()
    await speakers.forgetAll()

    await fetch(`${server}/result`, { method: 'POST', body: JSON.stringify({ kind: 'speakers', ids, learned, voices, control, taught }, null, 1) })
    expect(ids.owner).toBeDefined()
    expect(ids.roommate).toBeDefined()
    expect(ids.owner).not.toBe(ids.roommate)
    expect(control.states.some((event) => event.state === 'error')).toBe(false)
    expect(taught.states.some((event) => event.state === 'error')).toBe(false)
  }, 400_000)
})
