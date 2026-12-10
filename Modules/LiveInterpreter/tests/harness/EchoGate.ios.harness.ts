// Echo handling in earsAndSpeaker, measured on the simulator. The replayed input is English only,
// so the EN session (target en) should stay silent. The engine's debug echo simulator
// (defaults TingSimulateEchoGain) mixes the Chinese it plays from the "loudspeaker" back into the
// input; any English translation from the EN session is that echo coming back. Run with the gate
// on and with `defaults write com.simplythatguy.vayli TingDisableEchoGate -bool YES`.
// Needs tools/live-probe/harness-server.ts with CLIP=english.
import { describe, expect, it, waitFor } from 'nitro-ui-harness'
import { LiveInterpreter, type AudioRouteInfo, type StateEvent, type TranscriptEvent } from 'app-liveinterpreter'

const server = 'http://127.0.0.1:9877'

describe('earsAndSpeaker echo', () => {
  it('replays English with simulated room echo of the speaker', async () => {
    const { apiKey, clip, clipSeconds } = (await (await fetch(`${server}/config`)).json()) as { apiKey: string; clip: string; clipSeconds: number }
    const engine = new LiveInterpreter()
    const states: StateEvent[] = []
    const transcripts: TranscriptEvent[] = []
    const routes: AudioRouteInfo[] = []
    engine.addOnStateListener((event) => states.push(event))
    engine.addOnTranscriptListener((event) => transcripts.push(event))
    engine.addOnRouteListener((event) => routes.push(event))
    const startedAt = performance.now()
    await engine.startFromFile(clip, {
      apiKey, ownerEar: 'left', ownerLanguage: 'en', otherLanguage: 'zh-Hans', ownerGain: 1, otherGain: 1,
      outputMode: 'earsAndSpeaker', enableClipSaving: false, chunkMs: 40,
    })
    await waitFor(() => {
      expect(states.at(-1)?.state).not.toBe('error')
      expect(performance.now() - startedAt).toBeGreaterThan(clipSeconds * 1000 + 9000)
    }, { timeout: 150_000, interval: 1000 })
    await engine.stop()
    const backIntoEnglish = transcripts.filter((event) => event.role === 'translation' && event.session === 'en')
    const chinese = transcripts.filter((event) => event.role === 'translation' && event.session === 'zh-Hans' && event.isFinal)
    await fetch(`${server}/result`, {
      method: 'POST',
      body: JSON.stringify({ kind: 'echo', states, routes, transcripts, backIntoEnglish, chineseFinals: chinese }, null, 1),
    })
    expect(chinese.length).toBeGreaterThan(0)
  }, 200_000)
})
