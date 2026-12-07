// Runs inside the app on the iOS simulator: the real Platform module. Results that need analysis on the
// Mac (the recorded output of slow playback) are written to the app's TingAudioCache folder as
// harness-*.wav and harness-results.json; tests/tools/analyze-playback.ts reads them.
import { describe, expect, it, waitFor } from 'nitro-ui-harness'
import { AppEvents, AppFiles, HapticFeedback, Pasteboard, SecretStore, SoundPlayer, type PlaybackEnd, type PlaybackProgress } from 'app-platform'
import { decodeBase64 } from '../../../../src/core/speech'
import { createPlatformSecureStore, isSecureStorageAvailable } from '../../../../src/platform/secureStore'
import { MANDARIN_SENTENCE_WAV } from './mandarinFixture'

const SENTENCE_MS = 3471
const SLOW = 0.65
const results: Record<string, unknown> = {}

const utf8 = (text: string) => {
  const out: number[] = []
  for (const char of text) {
    const code = char.codePointAt(0)!
    if (code < 0x80) out.push(code)
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 63))
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63))
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63))
  }
  return new Uint8Array(out).buffer
}

async function fixture(): Promise<{ path: string; dir: string }> {
  const path = await AppFiles.writeCachedClip('harness-mandarin.wav', decodeBase64(MANDARIN_SENTENCE_WAV).slice().buffer)
  return { path, dir: path.slice(0, path.lastIndexOf('/')) }
}

function collect(player: SoundPlayer) {
  const ends: PlaybackEnd[] = []
  const progress: PlaybackProgress[] = []
  player.addOnFinishedListener((event) => ends.push(event))
  player.addOnProgressListener((event) => progress.push(event))
  const endOf = async (id: number, timeout: number) => {
    await waitFor(() => expect(ends.some((end) => end.id === id)).toBe(true), { timeout, interval: 20 })
    return ends.find((end) => end.id === id)!
  }
  return { ends, progress, endOf }
}

describe('SoundPlayer', () => {
  it('plays a Mandarin sentence at 1.0 and 0.65: exact lengths, finish events, recorded output', async () => {
    const { path, dir } = await fixture()
    const player = new SoundPlayer()
    const { progress, endOf } = collect(player)
    const runs: unknown[] = []
    for (const rate of [1, SLOW]) {
      player.recordOutput(`${dir}/harness-file-${rate}.wav`)
      const startedAt = performance.now()
      const start = player.playFile(path, rate, 'own')
      expect(start.estimated).toBe(false)
      expect(Math.abs(start.durationMs - SENTENCE_MS / rate)).toBeLessThan(5)
      const end = await endOf(start.id, 12_000)
      const wallMs = performance.now() - startedAt
      player.recordOutput()
      expect(end.completed).toBe(true)
      expect(wallMs).toBeGreaterThan(start.durationMs * 0.97)
      expect(wallMs).toBeLessThan(start.durationMs + 700)
      const ticks = progress.filter((p) => p.id === start.id)
      expect(ticks.length).toBeGreaterThan(start.durationMs / 100 / 2)
      runs.push({ rate, durationMs: start.durationMs, wallMs, progressEvents: ticks.length, lastPositionMs: ticks.at(-1)?.positionMs })
    }
    results.file = runs
  }, 20_000)

  it('stop ends the sound with completed false; a newer play replaces the older one', async () => {
    const { path } = await fixture()
    const player = new SoundPlayer()
    const { endOf } = collect(player)
    const first = player.playFile(path, 1, 'own')
    await new Promise((resolve) => setTimeout(resolve, 400))
    const mid = player.getProgress()
    expect(mid.id).toBe(first.id)
    expect(mid.positionMs).toBeGreaterThan(100)
    const second = player.playFile(path, SLOW, 'own')
    expect((await endOf(first.id, 2000)).completed).toBe(false)
    player.stop()
    expect((await endOf(second.id, 2000)).completed).toBe(false)
    expect(player.getProgress().id).toBe(0)
  })

  it('throws for a file that does not exist', () => {
    expect(() => new SoundPlayer().playFile('/nonexistent/x.wav', 1, 'own')).toThrow()
  })

  it('speaks Mandarin with a zh-CN voice (never Cantonese) and English with an en-US voice', async () => {
    const { dir } = await fixture()
    const player = new SoundPlayer()
    const zh = player.voiceFor('zh-CN')
    const en = player.voiceFor('en-US')
    expect(zh?.language).toBe('zh-CN')
    expect(en?.language).toBe('en-US')
    const { progress, endOf } = collect(player)
    const runs: unknown[] = []
    for (const [language, text] of [['zh-CN', '冰箱里还有饺子，你饿了就自己煮。'], ['en-US', 'There are dumplings in the fridge.']] as const) {
      for (const rate of [1, SLOW]) {
        player.recordOutput(`${dir}/harness-voice-${language}-${rate}.wav`)
        const startedAt = performance.now()
        const start = player.speak(text, language, rate, 'own')
        expect(start.estimated).toBe(true)
        const end = await endOf(start.id, 15_000)
        const wallMs = performance.now() - startedAt
        player.recordOutput()
        expect(end.completed).toBe(true)
        const ticks = progress.filter((p) => p.id === start.id)
        runs.push({ language, rate, estimatedMs: start.durationMs, renderedMs: ticks.at(-1)?.durationMs, wallMs })
      }
    }
    results.voice = { zh, en, runs }
    // Slow is the same rendering time-stretched: exactly 1 / 0.65 as long.
    const rendered = runs as { language: string; rate: number; renderedMs: number }[]
    for (const language of ['zh-CN', 'en-US']) {
      const normal = rendered.find((run) => run.language === language && run.rate === 1)!.renderedMs
      const slow = rendered.find((run) => run.language === language && run.rate === SLOW)!.renderedMs
      expect(Math.abs(slow / normal - 1 / SLOW)).toBeLessThan(0.02)
    }
  }, 60_000)
})

describe('AppFiles', () => {
  it('writes, finds, sizes and removes cached clips', async () => {
    const bytes = new Uint8Array(1234).fill(7)
    const path = await AppFiles.writeCachedClip('harness-cache.bin', bytes.buffer)
    expect(AppFiles.cachedClipPath('harness-cache.bin')).toBe(path)
    expect(path).toContain('/Library/Application Support/TingAudioCache/')
    expect(await AppFiles.sizeOfFiles([path, '/nonexistent'])).toBe(1234)
    expect(await AppFiles.cachedClipsSize()).toBeGreaterThanOrEqual(1234)
    expect(await AppFiles.removeCachedClip('harness-cache.bin')).toBe(true)
    expect(AppFiles.cachedClipPath('harness-cache.bin')).toBeUndefined()
    expect(AppFiles.cachedClipPath('../escape')).toBeUndefined()
    await expect(AppFiles.writeCachedClip('a/b', bytes.buffer)).rejects.toBeDefined()
  })

  it('removes app files and refuses paths outside the app', async () => {
    const path = await AppFiles.writeCachedClip('harness-delete.bin', new Uint8Array(10).buffer)
    expect(await AppFiles.removeFiles([path, path, '/etc/hosts', `${path}/../../../../../../../../etc/hosts`])).toBe(1)
    expect(AppFiles.cachedClipPath('harness-delete.bin')).toBeUndefined()
    expect(await AppFiles.recordedClipsSize()).toBeGreaterThanOrEqual(0)
  })
})

describe('SecretStore', () => {
  // The CLI's simulator builds are unsigned (CODE_SIGNING_ALLOWED=NO), so they have no Keychain
  // entitlement and every call fails with -34018. A signed build (any device) runs the round trip.
  const keychainWorks = isSecureStorageAvailable(SecretStore)

  it('round-trips, overwrites and removes a Keychain item (signed builds)', () => {
    if (!keychainWorks) {
      expect(() => SecretStore.get('harness-secret')).toThrow('-34018')
      results.keychain = 'unavailable: missing entitlement (-34018) in this unsigned build'
      return
    }
    const key = 'harness-secret'
    SecretStore.remove(key)
    expect(SecretStore.get(key)).toBeUndefined()
    SecretStore.set(key, 'AIza-first')
    expect(SecretStore.get(key)).toBe('AIza-first')
    SecretStore.set(key, 'AIza-second 钥匙')
    expect(SecretStore.get(key)).toBe('AIza-second 钥匙')
    SecretStore.remove(key)
    expect(SecretStore.get(key)).toBeUndefined()
    SecretStore.remove(key)
    results.keychain = 'round trip passed'
  })

  it('the app store keeps the key either way: moved into the Keychain, or kept in the interim store', () => {
    const plain = new Map<string, string>([['geminiApiKey', 'AIza-interim']])
    const legacy = {
      getAllKeys: () => [...plain.keys()],
      getString: (key: string) => plain.get(key),
      set: (key: string, value: string) => void plain.set(key, value),
      remove: (key: string) => plain.delete(key),
      clearAll: () => plain.clear(),
      trim: () => {},
    }
    const store = createPlatformSecureStore({ legacy, onError: () => {} })
    expect(store.get('geminiApiKey')).toBe('AIza-interim')
    expect(plain.has('geminiApiKey')).toBe(!keychainWorks)
    if (keychainWorks) store.remove('geminiApiKey')
  })
})

describe('System', () => {
  it('plays every haptic without throwing', () => {
    for (const kind of ['selection', 'success', 'warning'] as const) HapticFeedback.play(kind)
  })

  it('reads the clipboard as text or nothing', async () => {
    const text = await Pasteboard.readText()
    expect(text === undefined || typeof text === 'string').toBe(true)
  })

  it('reports the app active and the text scale', () => {
    const events = new AppEvents()
    expect(events.isActive).toBe(true)
    const scale = events.getTextScale()
    expect(scale).toBeGreaterThan(0.7)
    expect(scale).toBeLessThan(3.5)
    events.addOnLifecycleListener(() => {}).remove()
    results.textScale = scale
  })

  it('saves the results for the Mac-side analysis', async () => {
    await AppFiles.writeCachedClip('harness-results.json', utf8(JSON.stringify(results, null, 1)))
  })
})
