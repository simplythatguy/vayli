// Another app taking the audio pauses listening with a reason, and listening comes back after.
// While this runs (about 70 s), a driver opens http://127.0.0.1:9877/clips/zh-paragraph.wav in
// Safari, plays it, and returns to the app. Needs tools/live-probe/harness-server.ts (CLIP=long).
import { describe, expect, it, waitFor } from 'nitro-ui-harness'
import { LiveInterpreter, type StateEvent } from 'app-liveinterpreter'

const server = 'http://127.0.0.1:9877'

describe('another app takes the audio', () => {
  it('pauses with otherAudio and resumes', async () => {
    const { apiKey, clip } = (await (await fetch(`${server}/config`)).json()) as { apiKey: string; clip: string }
    const engine = new LiveInterpreter()
    const states: (StateEvent & { atMs: number })[] = []
    const startedAt = performance.now()
    engine.addOnStateListener((event) => states.push({ ...event, atMs: performance.now() - startedAt }))
    await engine.startFromFile(clip, {
      apiKey, ownerEar: 'left', ownerLanguage: 'en', otherLanguage: 'zh-Hans', ownerGain: 1, otherGain: 1,
      outputMode: 'splitEars', enableClipSaving: false, chunkMs: 40,
    })
    await waitFor(() => expect(performance.now() - startedAt).toBeGreaterThan(70_000), { timeout: 90_000, interval: 1000 })
    const summary = engine.getLatencySummary()
    await engine.stop()
    await fetch(`${server}/result`, { method: 'POST', body: JSON.stringify({ kind: 'interruption', states, pausedMs: summary.playback.pausedMs }, null, 1) })
    expect(states.some((event) => event.state === 'paused' && event.issue === 'otherAudio')).toBe(true)
    expect(states.at(-2)?.state).toBe('listening')
  }, 120_000)
})
