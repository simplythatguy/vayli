// Reactions inside someone's speech must not be voiced over them; short real turns must be.
// Replays a scripted clip (CLIP=ack-zh-spaced, ack-en-spaced, ack-short, ack-turns …) through the
// real engine and posts every reaction event, transcript and timing to the harness server.
// GUARD_OFF=1 on the harness server runs the control (no hold, no repeat drop).
// Needs tools/live-probe/harness-server.ts.
import { describe, expect, it, waitFor } from 'nitro-ui-harness'
import { LiveInterpreter, type ReactionEvent, type StateEvent, type TranscriptEvent, type UtteranceTiming } from 'app-liveinterpreter'

const server = 'http://127.0.0.1:9877'

describe('reactions', () => {
  it('holds, drops or releases the voice of short runs from the other side', async () => {
    const { apiKey, clip, clipSeconds, guardOff } = (await (await fetch(`${server}/config`)).json()) as { apiKey: string; clip: string; clipSeconds: number; guardOff?: boolean }
    const engine = new LiveInterpreter()
    const states: StateEvent[] = []
    const transcripts: TranscriptEvent[] = []
    const reactions: ReactionEvent[] = []
    const timings: UtteranceTiming[] = []
    engine.addOnStateListener((event) => states.push(event))
    engine.addOnTranscriptListener((event) => transcripts.push(event))
    engine.addOnReactionListener((event) => reactions.push(event))
    engine.addOnTimingListener((event) => timings.push(event))
    const startedAt = performance.now()
    await engine.startFromFile(clip, {
      apiKey, ownerEar: 'left', ownerLanguage: 'en', otherLanguage: 'zh-Hans', ownerGain: 1, otherGain: 1,
      outputMode: 'splitEars', enableClipSaving: false, chunkMs: 40,
      reaction: { maxSpeechMs: 1200, maxZh: 4, maxEn: 4, gapMs: 2500, resumeMs: 1500, silenceMs: 700, holdVoice: guardOff !== true, dropRepeats: guardOff !== true },
    })
    const listeningAt = performance.now()
    await waitFor(() => {
      expect(states.at(-1)?.state).not.toBe('error')
      expect(performance.now() - startedAt).toBeGreaterThan(clipSeconds * 1000 + 9000)
    }, { timeout: 150_000, interval: 1000 })
    const summary = engine.getLatencySummary()
    await engine.stop()
    // The last event of each reaction is its outcome.
    const outcomes = [...new Map(reactions.map((event) => [event.reactionId, event])).values()]
    await fetch(`${server}/result`, {
      method: 'POST',
      body: JSON.stringify({ kind: 'reactions', clip, guardOff: guardOff === true, listeningAfterMs: listeningAt - startedAt, states, outcomes, reactions, timings, summary, transcripts }, null, 1),
    })
    expect(states.some((event) => event.state === 'error')).toBe(false)
    expect(transcripts.some((event) => event.role === 'source' && (event.segments?.length ?? 0) > 0)).toBe(true)
  }, 200_000)
})
