// Replays DEMO_SCRIPT with the timing measured against the live service (tools/live-probe):
// source captions start about 1.3 s after the speaker, translations about 1.6 s, translated
// voice is heard about 2.2 s in, captions settle 1.5 s and translations 2.5 s after the speaker
// stops. Used when no API key is set, and by the UI team as a stand-in for the native engine.
// The meter follows each line's syllables (demoMeter.ts) and rests between lines; while the phone's
// loudspeaker plays the Chinese for the owner's line it reports the phone speaking, as the native engine
// does, and the roommate replies once it has finished.
import { lineMeter, METER_FRAME_MS, type MeterFrame } from './demoMeter'
import { DEMO_SCRIPT, type DemoLine } from './demoScript'
import { LiveListeners } from './listeners'
import { summarize, type StageSample } from './stats'
import type { AudioRouteInfo, InputSource, LatencySummary, LiveConfig, LiveEngine, LiveEvent, LiveLanguage, MeterEvent, OutputMode, Place } from './types'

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
/** After the phone has spoken a translation aloud, the other person starts this much later. */
const AFTER_PHONE_MS = 400
const STILL_BANDS = [0, 0, 0, 0, 0] as const

export class DemoLiveEngine implements LiveEngine {
  readonly kind = 'demo' as const
  private readonly listeners = new LiveListeners()
  private readonly timeScale: number
  private readonly loop: boolean
  private timers: ReturnType<typeof setTimeout>[] = []
  private levelTimer: ReturnType<typeof setInterval> | undefined
  private meterTimer: ReturnType<typeof setInterval> | undefined
  private readonly meterListeners = new Set<(event: MeterEvent) => void>()
  private track: { start: number; frames: MeterFrame[] } | undefined
  private lastStillPhone: boolean | undefined
  private samples: StageSample[] = []
  private config: LiveConfig | undefined
  private manualMode: OutputMode | undefined
  private places: DemoPlaces = AUTOMATIC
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
    this.manualMode = undefined
    this.places = { english: config.englishPlace ?? 'auto', chinese: config.chinesePlace ?? 'auto', input: config.inputSource ?? 'phone' }
    this.emit({ type: 'state', event: { state: 'connecting', issue: 'none', detail: 'Demo', timestampMs: now() } })
    this.emit({ type: 'route', event: this.getRoute() })
    return new Promise((resolve) => {
      this.after(300, () => {
        this.emit({ type: 'state', event: { state: 'listening', issue: 'none', detail: 'Demo conversation', timestampMs: now() } })
        this.levelTimer = setInterval(() => this.emitLevel(), LEVEL_INTERVAL_MS * this.timeScale)
        this.meterTimer = setInterval(() => this.emitMeter(), METER_FRAME_MS * this.timeScale)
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

  subscribeMeter(listener: (event: MeterEvent) => void): () => void {
    this.meterListeners.add(listener)
    return () => {
      this.meterListeners.delete(listener)
    }
  }

  saveClip(_utteranceId: string): Promise<string> {
    return Promise.reject(new Error('The demo conversation has no recorded audio'))
  }

  getLatencySummary(): LatencySummary {
    return summarize(this.samples)
  }

  /** The demo has AirPods (with their microphone) connected; the places play as the native engine would play them. */
  getRoute(): AudioRouteInfo {
    const chosen = this.manualMode === undefined ? placedMode(this.places) : undefined
    const rejected = this.manualMode === undefined && !isAutomatic(this.places) && chosen === undefined
    const requested = this.manualMode ?? chosen ?? (rejected ? 'auto' : this.config?.outputMode ?? 'auto')
    const guessed = requested === 'auto'
    const activeMode: OutputMode = guessed ? 'earsAndSpeaker' : requested
    const playing = chosen === undefined ? playingFor(activeMode, this.config?.ownerEar ?? 'left') : { english: this.places.english, chinese: this.places.chinese }
    const reason = guessed ? 'AirPods connected; how many are in is unknown, so one is assumed' : 'Chosen by you'
    return {
      output: 'airpods', outputName: 'AirPods (demo)', isStereo: true, isMonoAudioEnabled: false,
      outputLatencyMs: 180, warning: 'none', activeMode, isEchoCancelledInput: false,
      speakerTier: activeMode === 'earsAndSpeaker' ? 'simultaneous' : 'off',
      speakerTierDetail: 'Demo conversation', routeSwitchMs: 0,
      budsInEar: guessed ? 'unknown' : activeMode === 'splitEars' ? 'two' : 'one',
      budsConfidence: guessed ? 0.5 : 1, requestedMode: requested, isModeGuess: guessed,
      modeReason: rejected ? `That combination can't play, so Ting chooses automatically. ${reason}` : reason,
      earbudsConnected: true, airpodsMicAvailable: true, englishPlaying: playing.english, chinesePlaying: playing.chinese,
      inputSource: chosen === undefined ? 'phone' : this.places.input,
    }
  }

  requestMicrophonePermission(): Promise<boolean> {
    return Promise.resolve(true)
  }

  requestHeadMotionAccess(): Promise<boolean> {
    return Promise.resolve(false)
  }

  setOutputMode(mode: OutputMode): void {
    this.manualMode = mode === 'auto' ? undefined : mode
    this.emit({ type: 'route', event: this.getRoute() })
  }

  setPlaces(englishPlace: Place, chinesePlace: Place, inputSource: InputSource): void {
    this.places = { english: englishPlace, chinese: chinesePlace, input: inputSource }
    this.manualMode = undefined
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
      // The other person hears the phone's translation out loud before replying.
      const phoneMs = line.speaker === 'owner' && this.phoneSpeaks() ? HEARD_MS + speechMs + 300 + AFTER_PHONE_MS : 0
      this.playFrom(index + 1, Math.max(speechMs + REPLY_GAP_MS, phoneMs))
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
    this.track = { start, frames: lineMeter(line, speechMs, this.counter) }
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
    // Each translation piece is voiced when the voice is heard (HEARD_MS − TRANSLATION_FIRST_MS after its text).
    line.translation.forEach((_, index) =>
      this.after(HEARD_MS + index * PIECE_MS, () => {
        const playAtMs = now()
        this.emit({
          type: 'voice',
          event: {
            utteranceId: id, language: translationLanguage, textLength: text(line.translation, index + 1).length,
            playAtMs, endMs: playAtMs + PIECE_MS * this.timeScale, isEstimate: false,
          },
        })
      }),
    )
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

  /** The other-language voice comes out of the phone's loudspeaker in this route. */
  private phoneSpeaks(): boolean {
    return this.getRoute().chinesePlaying === 'phone'
  }

  /** The scripted line's meter frame now, or undefined between lines. */
  private frame(time: number): MeterFrame | undefined {
    if (this.track === undefined) return undefined
    return this.track.frames[Math.floor((time - this.track.start) / (METER_FRAME_MS * this.timeScale))]
  }

  private emitMeter() {
    const time = now()
    const phone = this.phoneSpeaks() && time >= this.otherEarFrom && time < this.otherEarUntil
    const frame = phone ? undefined : this.frame(time)
    const event: MeterEvent = {
      bands: frame === undefined ? [...STILL_BANDS] : [...frame.bands], level: frame?.level ?? 0,
      isVoice: frame?.isVoice ?? false, isPhoneSpeaking: phone, timestampMs: time,
    }
    const still = !event.isVoice && event.level === 0 && event.bands.every((band) => band === 0)
    if (still && this.lastStillPhone === phone) return
    this.lastStillPhone = still ? phone : undefined
    for (const listener of this.meterListeners) listener(event)
  }

  private emitLevel() {
    const time = now()
    const speaking = time < this.speakingUntil
    const frame = this.frame(time)
    this.emit({
      type: 'level',
      event: {
        // isSpeechDetected keeps the engine's 600 ms hangover meaning: true through a sentence's pauses.
        inputLevel: frame?.level ?? 0, isSpeechDetected: speaking, timestampMs: time,
        isOwnerEarPlaying: this.getRoute().englishPlaying !== 'none' && time >= this.ownerEarFrom && time < this.ownerEarUntil,
        isOtherEarPlaying: this.getRoute().chinesePlaying !== 'none' && time >= this.otherEarFrom && time < this.otherEarUntil,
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
    if (this.meterTimer !== undefined) clearInterval(this.meterTimer)
    this.meterTimer = undefined
    this.track = undefined
    this.lastStillPhone = undefined
  }

  private emit(event: LiveEvent) {
    this.listeners.emit(event)
  }
}

function now(): number {
  return performance.now()
}

type DemoPlaces = { english: Place; chinese: Place; input: InputSource }
const AUTOMATIC: DemoPlaces = { english: 'auto', chinese: 'auto', input: 'phone' }
const EARS = new Set<Place>(['leftEar', 'rightEar', 'bothEars'])

function isAutomatic(places: DemoPlaces): boolean {
  return places.english === 'auto' && places.chinese === 'auto' && places.input === 'phone'
}

/** The mode a supported pair of places plays as (the native `AudioPlaces` rule), or undefined: automatic. */
function placedMode({ english: a, chinese: b, input }: DemoPlaces): OutputMode | undefined {
  if (a === 'auto' || b === 'auto') return undefined
  if (input === 'airpods') return (a === 'bothEars' || a === 'none') && (b === 'bothEars' || b === 'none') ? 'bothEars' : undefined
  if (a === 'phone' || b === 'phone') {
    if (a === b || a === 'none' || b === 'none') return 'speakerTurns'
    return 'earsAndSpeaker'
  }
  if (EARS.has(a) && EARS.has(b)) {
    if (a === 'bothEars' && b === 'bothEars') return 'bothEars'
    return (a === 'leftEar' && b === 'rightEar') || (a === 'rightEar' && b === 'leftEar') ? 'splitEars' : undefined
  }
  return a === 'leftEar' || a === 'rightEar' || b === 'leftEar' || b === 'rightEar' ? 'splitEars' : 'bothEars'
}

function playingFor(mode: OutputMode, ownerEar: 'left' | 'right'): { english: Place; chinese: Place } {
  switch (mode) {
    case 'speakerTurns': return { english: 'phone', chinese: 'phone' }
    case 'splitEars': return ownerEar === 'left' ? { english: 'leftEar', chinese: 'rightEar' } : { english: 'rightEar', chinese: 'leftEar' }
    case 'bothEars': return { english: 'bothEars', chinese: 'bothEars' }
    default: return { english: 'bothEars', chinese: 'phone' }
  }
}
