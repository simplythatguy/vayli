// Replays DEMO_SCRIPT with the timing measured against the live service (tools/live-probe):
// source captions start about 1.3 s after the speaker, translations about 1.6 s, translated
// voice is heard about 2.2 s in, captions settle 1.5 s and translations 2.5 s after the speaker
// stops. Used when no API key is set, and by the UI team as a stand-in for the native engine.
import { DEMO_SCRIPT, type DemoLine } from './demoScript'
import { LiveListeners } from './listeners'
import { summarize, type StageSample } from './stats'
import type { AudioRouteInfo, LatencySummary, LiveConfig, LiveEngine, LiveEvent, LiveLanguage, OutputMode } from './types'

export type DemoOptions = {
  /** Multiplies every delay; tests use a small value to run the script quickly. */
  timeScale?: number
  /** Start the script again after the last line. Defaults to true. */
  loop?: boolean
}

const PIECE_MS = 1000
const SOURCE_FIRST_MS = 1300
const TRANSLATION_FIRST_MS = 1600
const HEARD_MS = 2200
const SOURCE_SETTLE_MS = 1500
const TRANSLATION_SETTLE_MS = 2500
const REPLY_GAP_MS = 1800
const LEVEL_INTERVAL_MS = 66

export class DemoLiveEngine implements LiveEngine {
  readonly kind = 'demo' as const
  private readonly listeners = new LiveListeners()
  private readonly timeScale: number
  private readonly loop: boolean
  private timers: ReturnType<typeof setTimeout>[] = []
  private levelTimer: ReturnType<typeof setInterval> | undefined
  private samples: StageSample[] = []
  private config: LiveConfig | undefined
  private manualMode: OutputMode | undefined
  private counter = 0
  private speakingUntil = 0
  private ownerEarUntil = 0
  private otherEarUntil = 0
  private ownerEarFrom = 0
  private otherEarFrom = 0

  constructor(options: DemoOptions = {}) {
    this.timeScale = options.timeScale ?? 1
    this.loop = options.loop ?? true
  }

  start(config: LiveConfig): Promise<void> {
    this.clear()
    this.config = config
    this.emit({ type: 'state', event: { state: 'connecting', issue: 'none', detail: 'Demo', timestampMs: now() } })
    this.emit({ type: 'route', event: this.getRoute() })
    return new Promise((resolve) => {
      this.after(300, () => {
        this.emit({ type: 'state', event: { state: 'listening', issue: 'none', detail: 'Demo conversation', timestampMs: now() } })
        this.levelTimer = setInterval(() => this.emitLevel(), LEVEL_INTERVAL_MS * this.timeScale)
        this.playFrom(0, 400)
        resolve()
      })
    })
  }

  stop(): Promise<void> {
    this.clear()
    this.emit({ type: 'state', event: { state: 'idle', issue: 'none', detail: 'Stopped', timestampMs: now() } })
    return Promise.resolve()
  }

  subscribe(listener: (event: LiveEvent) => void): () => void {
    return this.listeners.add(listener)
  }

  saveClip(_utteranceId: string): Promise<string> {
    return Promise.reject(new Error('The demo conversation has no recorded audio'))
  }

  getLatencySummary(): LatencySummary {
    return summarize(this.samples)
  }

  getRoute(): AudioRouteInfo {
    const requested = this.manualMode ?? this.config?.outputMode ?? 'auto'
    const guessed = requested === 'auto'
    const activeMode: OutputMode = guessed ? 'earsAndSpeaker' : requested
    return {
      output: 'airpods', outputName: 'AirPods (demo)', isStereo: true, isMonoAudioEnabled: false,
      outputLatencyMs: 180, warning: 'none', activeMode, isEchoCancelledInput: false,
      speakerTier: activeMode === 'earsAndSpeaker' ? 'simultaneous' : 'off',
      speakerTierDetail: 'Demo conversation', routeSwitchMs: 0,
      budsInEar: guessed ? 'unknown' : activeMode === 'splitEars' ? 'two' : 'one',
      budsConfidence: guessed ? 0.5 : 1, requestedMode: requested, isModeGuess: guessed,
      modeReason: guessed ? 'AirPods connected; how many are in is unknown, so one is assumed' : 'Chosen by you',
    }
  }

  requestMicrophonePermission(): Promise<boolean> {
    return Promise.resolve(true)
  }

  setOutputMode(mode: OutputMode): void {
    this.manualMode = mode === 'auto' ? undefined : mode
    this.emit({ type: 'route', event: this.getRoute() })
  }

  private playFrom(index: number, delayMs: number) {
    const line = DEMO_SCRIPT[index]
    if (line === undefined) {
      if (this.loop) this.playFrom(0, delayMs)
      return
    }
    this.after(delayMs, () => {
      const speechMs = this.speak(line)
      this.playFrom(index + 1, speechMs + REPLY_GAP_MS)
    })
  }

  /** Emits one utterance's events on the measured timeline; returns its speech duration. */
  private speak(line: DemoLine): number {
    this.counter += 1
    const id = `demo-${this.counter}`
    const start = now()
    const speechMs = Math.max(line.source.length, 2) * PIECE_MS
    const scaledSpeech = speechMs * this.timeScale
    const listenerIsOwner = line.speaker === 'roommate'
    const translationLanguage: LiveLanguage = line.language === 'en' ? 'zh-Hans' : 'en'
    this.speakingUntil = start + scaledSpeech
    const text = (pieces: string[], count: number) => pieces.slice(0, count).join('').trim()
    const transcript = (role: 'source' | 'translation', pieces: string[], count: number, isFinal: boolean) => {
      const said = text(pieces, count)
      const family = line.language === 'en' ? 'en' : 'zh'
      const units = family === 'zh' ? [...said].filter((c) => /\p{Script=Han}/u.test(c)).length : said.split(/\s+/).filter(Boolean).length
      this.emit({
        type: 'transcript',
        event: {
          utteranceId: id, role, isFinal, text: said, timestampMs: now(), speechStartMs: start,
          session: role === 'source' ? line.language : translationLanguage,
          language: role === 'source' ? line.language : translationLanguage,
          ...(role === 'source' ? { segments: [{ text: said, language: family, units, startMs: start, endMs: now() }] } : {}),
        },
      })
    }
    line.source.forEach((_, index) => this.after(SOURCE_FIRST_MS + index * PIECE_MS, () => transcript('source', line.source, index + 1, false)))
    line.translation.forEach((_, index) => this.after(TRANSLATION_FIRST_MS + index * PIECE_MS, () => transcript('translation', line.translation, index + 1, false)))
    this.after(speechMs + SOURCE_SETTLE_MS, () => transcript('source', line.source, line.source.length, true))
    this.after(speechMs + TRANSLATION_SETTLE_MS, () => transcript('translation', line.translation, line.translation.length, true))
    this.after(HEARD_MS, () => {
      const heard = now()
      const earEnd = heard + (speechMs + 300) * this.timeScale
      if (listenerIsOwner) {
        this.ownerEarFrom = heard
        this.ownerEarUntil = earEnd
      } else {
        this.otherEarFrom = heard
        this.otherEarUntil = earEnd
      }
      const sent = start + 40 * this.timeScale
      const received = heard - 250 * this.timeScale
      this.samples.push({ capture: sent - start, model: received - sent, playout: heard - received, lag: heard - start })
      this.emit({
        type: 'timing',
        event: {
          utteranceId: id, sourceLanguage: line.language, speechStartMs: start, firstAudioSentMs: sent,
          firstTranslationReceivedMs: received, firstTranslationPlayedMs: heard, lagMs: heard - start,
        },
      })
    })
    return speechMs
  }

  private emitLevel() {
    const time = now()
    const speaking = time < this.speakingUntil
    const inputLevel = speaking ? 0.55 + 0.25 * Math.abs(Math.sin(time / 90)) : 0.08
    this.emit({
      type: 'level',
      event: {
        inputLevel, isSpeechDetected: speaking, timestampMs: time,
        isOwnerEarPlaying: time >= this.ownerEarFrom && time < this.ownerEarUntil,
        isOtherEarPlaying: time >= this.otherEarFrom && time < this.otherEarUntil,
      },
    })
  }

  private after(ms: number, run: () => void) {
    this.timers.push(setTimeout(run, ms * this.timeScale))
  }

  private clear() {
    for (const timer of this.timers) clearTimeout(timer)
    this.timers = []
    if (this.levelTimer !== undefined) clearInterval(this.levelTimer)
    this.levelTimer = undefined
  }

  private emit(event: LiveEvent) {
    this.listeners.emit(event)
  }
}

function now(): number {
  return performance.now()
}
