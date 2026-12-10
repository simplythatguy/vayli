// `auto` with no earbuds (the simulator) must choose speakerTurns: both translations from the
// loudspeaker, each held until its speaker finishes. Same echo simulation as EchoGate.ios.harness.ts.
// Echo handling in earsAndSpeaker, measured on the simulator. The replayed input is English only,
// so the EN session (target en) should stay silent. The engine's debug echo simulator
// (defaults TingSimulateEchoGain) mixes the Chinese it plays from the "loudspeaker" back into the
// input; any English translation from the EN session is that echo coming back. Run with the gate
// on and with `defaults write com.simplythatguy.vayli TingDisableEchoGate -bool YES`.
// Needs tools/live-probe/harness-server.ts with CLIP=english.
import { describe, expect, it, waitFor } from 'nitro-ui-harness'
import { LiveInterpreter, type AudioRouteInfo, type StateEvent, type TranscriptEvent } from 'app-liveinterpreter'

const server = 'http://127.0.0.1:9877'

describe('auto on a phone without earbuds', () => {
  it('takes turns on the loudspeaker', async () => {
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
      outputMode: 'auto', enableClipSaving: false, chunkMs: 40,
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
      body: JSON.stringify({ kind: 'turns', states, routes, transcripts, backIntoEnglish, chineseFinals: chinese }, null, 1),
    })
    const route = routes.at(-1)
    expect(route?.activeMode).toBe('speakerTurns')
    expect(route?.budsInEar).toBe('none')
    expect(chinese.length).toBeGreaterThan(0)
  }, 200_000)
})
