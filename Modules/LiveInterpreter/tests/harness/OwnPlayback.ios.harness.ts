// A word or phrase Ting itself plays aloud during live translation must not come back as speech.
// The replayed "microphone" (clips/platform-echo.wav) is silence with two phrases in it, and the
// Platform player plays the same phrases from the speaker at the moment the microphone hears them.
// The engine gates every session for the player's announced window, so nothing should be
// transcribed or translated. Control: `defaults write com.simplythatguy.vayli TingDisableEchoGate -bool YES`.
// Needs tools/live-probe/harness-server.ts with CLIP=platform-echo.
import { describe, expect, it, waitFor } from 'nitro-ui-harness'
import { LiveInterpreter, type LatencySummary, type StateEvent, type TranscriptEvent } from 'app-liveinterpreter'
import { SoundPlayer } from 'app-platform'

const server = 'http://127.0.0.1:9877'
// Where the phrases sit in clips/platform-echo.wav (its .json).
const PHRASES = [{ file: 'platform-zh.wav', atMs: 3000 }, { file: 'platform-en.wav', atMs: 9351 }]
// Ask the player a little early: its start (100–240 ms on a cold engine) then lands inside the gate's lead and tail.
const EARLY_MS = 300

describe('own playback during live translation', () => {
  it('does not transcribe or translate words Ting plays aloud', async () => {
    const { apiKey, clip, clipSeconds, clipsDir } = (await (await fetch(`${server}/config`)).json()) as { apiKey: string; clip: string; clipSeconds: number; clipsDir: string }
    const engine = new LiveInterpreter()
    const player = new SoundPlayer()
    const states: StateEvent[] = []
    const transcripts: TranscriptEvent[] = []
    const played: { file: string; askedAtMs: number; durationMs: number }[] = []
    engine.addOnStateListener((event) => states.push(event))
    engine.addOnTranscriptListener((event) => transcripts.push(event))
    await engine.startFromFile(clip, {
      apiKey, ownerEar: 'left', ownerLanguage: 'en', otherLanguage: 'zh-Hans', ownerGain: 1, otherGain: 1,
      outputMode: 'splitEars', enableClipSaving: false, chunkMs: 40,
    })
    const startedAt = performance.now()
    for (const phrase of PHRASES) {
      setTimeout(() => {
        const start = player.playFile(`${clipsDir}/${phrase.file}`, 1, 'shared')
        played.push({ file: phrase.file, askedAtMs: performance.now() - startedAt, durationMs: start.durationMs })
      }, phrase.atMs - EARLY_MS)
    }
    await waitFor(() => {
      expect(states.at(-1)?.state).not.toBe('error')
      expect(performance.now() - startedAt).toBeGreaterThan(clipSeconds * 1000 + 9000)
    }, { timeout: 120_000, interval: 1000 })
    const summary: LatencySummary = engine.getLatencySummary()
    await engine.stop()
    await fetch(`${server}/result`, {
      method: 'POST',
      body: JSON.stringify({ kind: 'own-playback', states, played, transcripts, platformGatedMs: summary.playback.platformGatedMs }, null, 1),
    })
    expect(played.length).toBe(2)
    expect(transcripts.filter((event) => event.text.trim() !== '')).toEqual([])
    expect(summary.playback.platformGatedMs ?? 0).toBeGreaterThan(4000)
  }, 180_000)
})
