// Talk-over in earsAndSpeaker on the simulator (docs/live-engine.md §4, "Talk-over"). The replayed input is
// clips/conversation.wav: English, then Chinese 1.5 s later, then English, then Chinese. The engine's debug echo
// simulator (defaults TingSimulateEchoGain) mixes the Chinese the phone plays from its "loudspeaker" back into
// the input, so each Chinese line starts while the phone is still speaking the previous translation.
// Before R6 the EN session heard silence until the phone stopped (the reply's first words were lost, and its
// Chinese captions within 3.3 s of playback were dropped). Run once as is and once with
// `defaults write com.simplythatguy.vayli TingDisableTalkOver -bool YES` for the old gate, at gains 0.25, 0.5 and 1.
// Needs a key: GEMINI_API_KEY=… CLIP=conversation bun tools/live-probe/harness-server.ts
import { describe, expect, it, waitFor } from 'nitro-ui-harness'
import { LiveInterpreter, type StateEvent, type TranscriptEvent } from 'app-liveinterpreter'

const server = 'http://127.0.0.1:9877'

describe('earsAndSpeaker talk-over', () => {
  it('replays a conversation whose replies start while the phone speaks', async () => {
    const { apiKey, clip, clipSeconds } = (await (await fetch(`${server}/config`)).json()) as { apiKey: string; clip: string; clipSeconds: number }
    const engine = new LiveInterpreter()
    const states: StateEvent[] = []
    const transcripts: TranscriptEvent[] = []
    engine.addOnStateListener((event) => states.push(event))
    engine.addOnTranscriptListener((event) => transcripts.push(event))
    const startedAt = performance.now()
    await engine.startFromFile(clip, {
      apiKey, ownerEar: 'left', ownerLanguage: 'en', otherLanguage: 'zh-Hans', ownerGain: 1, otherGain: 1,
      outputMode: 'earsAndSpeaker', enableClipSaving: false, chunkMs: 40,
    })
    await waitFor(() => {
      expect(states.at(-1)?.state).not.toBe('error')
      expect(performance.now() - startedAt).toBeGreaterThan(clipSeconds * 1000 + 9000)
    }, { timeout: 150_000, interval: 1000 })
    const summary = engine.getLatencySummary()
    await engine.stop()
    const finals = (role: string, session: string) => transcripts.filter((event) => event.role === role && event.session === session && event.isFinal).map((event) => event.text)
    await fetch(`${server}/result`, {
      method: 'POST',
      body: JSON.stringify({
        kind: 'talk-over', states, transcripts, playback: summary.playback,
        chineseSources: transcripts.filter((event) => event.role === 'source' && event.language.startsWith('zh') && event.isFinal).map((event) => event.text),
        englishTranslations: finals('translation', 'en'), chineseTranslations: finals('translation', 'zh-Hans'),
      }, null, 1),
    })
    expect(finals('translation', 'en').length).toBeGreaterThan(0)
  }, 200_000)
})
