// Places on the simulator (no earbuds, no AirPods microphone; docs/live-engine.md §4 "Places"). English placed `none`
// and Chinese on the phone: the English translations keep coming as text, but no English voice is scheduled (no voice
// marks) and the Chinese takes turns on the loudspeaker. Then, while listening, places that need what the simulator
// does not have fall back to automatic and say why, and both `auto` hands back.
// Needs tools/live-probe/harness-server.ts with CLIP=turns and a key.
import { describe, expect, it, waitFor } from 'nitro-ui-harness'
import { LiveInterpreter, type AudioRouteInfo, type StateEvent, type TranscriptEvent, type VoiceMark } from 'app-liveinterpreter'

const server = 'http://127.0.0.1:9877'

describe('places', () => {
  it('silences one language, keeps its text, and reports every fallback', async () => {
    const { apiKey, clip, clipSeconds } = (await (await fetch(`${server}/config`)).json()) as { apiKey: string; clip: string; clipSeconds: number }
    const engine = new LiveInterpreter()
    const states: StateEvent[] = []
    const transcripts: TranscriptEvent[] = []
    const routes: AudioRouteInfo[] = []
    const voices: VoiceMark[] = []
    engine.addOnStateListener((event) => states.push(event))
    engine.addOnTranscriptListener((event) => transcripts.push(event))
    engine.addOnRouteListener((event) => routes.push(event))
    engine.addOnVoiceListener((event) => voices.push(event))
    const startedAt = performance.now()
    await engine.startFromFile(clip, {
      apiKey, ownerEar: 'left', ownerLanguage: 'en', otherLanguage: 'zh-Hans', ownerGain: 1, otherGain: 1,
      outputMode: 'auto', englishPlace: 'none', chinesePlace: 'phone', inputSource: 'phone', enableClipSaving: false, chunkMs: 40,
    })
    const placed = routes.at(-1)
    await waitFor(() => {
      expect(states.at(-1)?.state).not.toBe('error')
      expect(performance.now() - startedAt).toBeGreaterThan(clipSeconds * 1000 + 9000)
    }, { timeout: 150_000, interval: 1000 })
    const englishText = transcripts.filter((event) => event.role === 'translation' && event.session === 'en' && event.isFinal)
    const englishVoice = voices.filter((mark) => mark.language === 'en')
    const chineseVoice = voices.filter((mark) => mark.language === 'zh-Hans')
    const after: Record<string, AudioRouteInfo | undefined> = {}
    for (const [name, english, chinese, input] of [
      ['ears without earbuds', 'leftEar', 'rightEar', 'phone'],
      ['AirPods microphone without AirPods', 'bothEars', 'none', 'airpods'],
      ['unsupported pair', 'leftEar', 'leftEar', 'phone'],
      ['automatic', 'auto', 'auto', 'phone'],
    ] as const) {
      const count = routes.length
      engine.setPlaces(english, chinese, input)
      await waitFor(() => expect(routes.length).toBeGreaterThan(count), { timeout: 5000, interval: 50 })
      after[name] = routes.at(-1)
    }
    await engine.stop()
    await fetch(`${server}/result`, {
      method: 'POST',
      body: JSON.stringify({ kind: 'places', placed, after, states, routes, englishText, englishVoice: englishVoice.length, chineseVoice: chineseVoice.length }, null, 1),
    })
    expect([placed?.activeMode, placed?.englishPlaying, placed?.chinesePlaying, placed?.inputSource, placed?.modeReason])
      .toEqual(['speakerTurns', 'none', 'phone', 'phone', 'Chosen by you'])
    expect(placed?.earbudsConnected).toBe(false)
    expect(englishText.length).toBeGreaterThan(0)
    expect(englishVoice.length).toBe(0)
    expect(chineseVoice.length).toBeGreaterThan(0)
    expect(after['ears without earbuds']?.modeReason).toContain("AirPods aren't connected")
    expect(after['ears without earbuds']?.activeMode).toBe('speakerTurns')
    expect(after['AirPods microphone without AirPods']?.modeReason).toContain('phone listens')
    expect(after['AirPods microphone without AirPods']?.inputSource).toBe('phone')
    expect(after['unsupported pair']?.modeReason).toContain("can't play")
    const auto = after.automatic
    expect([auto?.activeMode, auto?.englishPlaying, auto?.chinesePlaying, auto?.requestedMode]).toEqual(['speakerTurns', 'phone', 'phone', 'auto'])
  }, 200_000)
})
