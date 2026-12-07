// Runs inside the app on the iOS simulator: the real native pipeline (WebSockets to Gemini,
// utterance tracking, AVAudioEngine playback) fed from a WAV file instead of the microphone.
// Needs tools/live-probe/harness-server.ts running with GEMINI_API_KEY set.
import { describe, expect, it, waitFor } from 'nitro-ui-harness'
import { LiveInterpreter, type AudioRouteInfo, type StateEvent, type TranscriptEvent, type UtteranceTiming } from 'app-liveinterpreter'

const server = 'http://127.0.0.1:9877'

describe('LiveInterpreter on the simulator', () => {
  it('loads the native module and reports idle', () => {
    const engine = new LiveInterpreter()
    expect(engine.state).toBe('idle')
    expect(engine.getLatencySummary().samples).toBe(0)
  })

  it('rejects an empty key with a noKey error state', async () => {
    const engine = new LiveInterpreter()
    const states: StateEvent[] = []
    engine.addOnStateListener((event) => states.push(event))
    await engine.startFromFile('/nonexistent.wav', {
      apiKey: '', ownerEar: 'left', ownerLanguage: 'en', otherLanguage: 'zh-Hans', ownerGain: 1, otherGain: 1,
      outputMode: 'splitEars', enableClipSaving: false, chunkMs: 40,
    })
    await waitFor(() => expect(states.at(-1)?.issue).toBe('noKey'))
    expect(engine.state).toBe('error')
  })

  it('translates a replayed conversation through both live sessions', async () => {
    const { apiKey, clip, clipSeconds } = (await (await fetch(`${server}/config`)).json()) as { apiKey: string; clip: string; clipSeconds: number }
    const engine = new LiveInterpreter()
    const states: StateEvent[] = []
    const transcripts: TranscriptEvent[] = []
    const timings: UtteranceTiming[] = []
    const routes: AudioRouteInfo[] = []
    let levels = 0
    engine.addOnStateListener((event) => states.push(event))
    engine.addOnTranscriptListener((event) => transcripts.push(event))
    engine.addOnTimingListener((event) => timings.push(event))
    engine.addOnRouteListener((event) => routes.push(event))
    engine.addOnLevelListener(() => { levels += 1 })
    const startedAt = performance.now()
    await engine.startFromFile(clip, {
      apiKey, ownerEar: 'left', ownerLanguage: 'en', otherLanguage: 'zh-Hans', ownerGain: 1, otherGain: 1,
      outputMode: 'splitEars', enableClipSaving: true, chunkMs: 40,
    })
    const ready = performance.now() - startedAt
    expect(engine.state).toBe('listening')
    // Let the whole clip play out so playback health covers all of it.
    await waitFor(() => {
      expect(states.at(-1)?.state).not.toBe('error')
      expect(performance.now() - startedAt).toBeGreaterThan(clipSeconds * 1000 + 9000)
    }, { timeout: 150_000, interval: 1000 })
    const finalTranslations = transcripts.filter((event) => event.isFinal && event.role === 'translation')
    expect(finalTranslations.length).toBeGreaterThanOrEqual(4)
    const firstSource = transcripts.find((event) => event.role === 'source' && event.isFinal)
    const clipPath = firstSource === undefined ? '' : await engine.saveClip(firstSource.utteranceId)
    const summary = engine.getLatencySummary()
    await engine.stop()
    await fetch(`${server}/result`, {
      method: 'POST',
      body: JSON.stringify({
        startResolvedMs: ready, states, routes, levelEvents: levels, timings, summary, clipPath,
        finals: transcripts.filter((event) => event.isFinal),
        transcripts,
        partialCount: transcripts.filter((event) => !event.isFinal).length,
      }, null, 1),
    })
    expect(timings.length).toBeGreaterThanOrEqual(3)
    expect(clipPath).toContain('.wav')
    expect(levels).toBeGreaterThan(50)
  }, 200_000)
})
