// One live engine object for the whole app. It wraps the real engine when an API key is set and
// the demo conversation when not, and swaps between them when the key changes, so screens can
// hold `engine` once and never re-subscribe.
import { LiveListeners } from '../live/listeners'
import { placesOfMode } from './audioRoute'
import type { AudioRouteInfo, InputSource, LatencySummary, LiveConfig, LiveEngine, LiveEngineKind, LiveEvent, MeterEvent, OutputMode, Place, SpeakerEvent } from '../live/types'

/** Development: a recorded clip fed through the real engine in place of the microphone (`startFromFile`). */
export interface Replay {
  readonly path: string
  readonly apiKey: string
}

type FileEngine = LiveEngine & { startFromFile(path: string, config: LiveConfig): Promise<void> }

function canReplay(engine: LiveEngine): engine is FileEngine {
  return typeof (engine as Partial<FileEngine>).startFromFile === 'function'
}

export class SwitchingLiveEngine implements LiveEngine {
  private current: LiveEngine
  private currentKey: string
  private readonly listeners = new LiveListeners()
  private detach: () => void
  private running: LiveConfig | undefined
  private readonly create: (apiKey: string) => LiveEngine
  private readonly swapListeners = new Set<() => void>()
  private readonly meterListeners = new Set<(event: MeterEvent) => void>()
  private detachMeter: (() => void) | undefined
  private readonly speakerListeners = new Set<(event: SpeakerEvent) => void>()
  private detachSpeakers: (() => void) | undefined
  private replay: Replay | undefined

  constructor(apiKey: string, create: (apiKey: string) => LiveEngine) {
    this.create = create
    this.currentKey = apiKey
    this.current = create(apiKey)
    this.detach = this.attach(this.current)
  }

  get kind(): LiveEngineKind {
    return this.current.kind
  }

  /** The engine underneath (for tests and the latency page). */
  get inner(): LiveEngine {
    return this.current
  }

  /**
   * Uses a new API key. Builds a new engine only when the key changes; when one was running it is
   * stopped and the new one starts with the same settings.
   */
  async useKey(apiKey: string): Promise<void> {
    if (apiKey === this.currentKey) return
    const wasRunning = this.running
    if (wasRunning !== undefined) await this.current.stop()
    this.detach()
    this.detachMeter?.()
    this.detachMeter = undefined
    this.detachSpeakers?.()
    this.detachSpeakers = undefined
    this.currentKey = apiKey
    this.current = this.create(apiKey)
    this.detach = this.attach(this.current)
    if (this.meterListeners.size > 0) this.attachMeter()
    if (this.speakerListeners.size > 0) this.attachSpeakers()
    for (const listener of [...this.swapListeners]) listener()
    if (wasRunning !== undefined) await this.start({ ...wasRunning, apiKey })
  }

  /** Called right after the engine underneath is replaced, before the new one starts. */
  onSwap(listener: () => void): () => void {
    this.swapListeners.add(listener)
    return () => {
      this.swapListeners.delete(listener)
    }
  }

  get isRunning(): boolean {
    return this.running !== undefined
  }

  start(config: LiveConfig): Promise<void> {
    this.running = config
    const replay = this.replay
    if (replay !== undefined && canReplay(this.current)) return this.current.startFromFile(replay.path, { ...config, apiKey: replay.apiKey })
    return this.current.start(config)
  }

  /**
   * Development (`RECORD_REPLAY`): from now on, listening plays this clip through the real engine with this key instead
   * of the microphone. The key stays in memory; nothing is stored.
   */
  async useReplay(replay: Replay): Promise<void> {
    this.replay = replay
    await this.useKey(replay.apiKey)
  }

  /** The listen control's meter feed (docs/live-engine.md §4g), carried across engine swaps. */
  subscribeMeter(listener: (event: MeterEvent) => void): () => void {
    this.meterListeners.add(listener)
    if (this.detachMeter === undefined) this.attachMeter()
    return () => {
      this.meterListeners.delete(listener)
      if (this.meterListeners.size > 0) return
      this.detachMeter?.()
      this.detachMeter = undefined
    }
  }

  /** Who spoke each utterance (docs/live-engine.md §4i), carried across engine swaps. */
  subscribeSpeakers(listener: (event: SpeakerEvent) => void): () => void {
    this.speakerListeners.add(listener)
    if (this.detachSpeakers === undefined) this.attachSpeakers()
    return () => {
      this.speakerListeners.delete(listener)
      if (this.speakerListeners.size > 0) return
      this.detachSpeakers?.()
      this.detachSpeakers = undefined
    }
  }

  private attachSpeakers(): void {
    this.detachSpeakers = this.current.subscribeSpeakers?.((event) => {
      for (const each of this.speakerListeners) each(event)
    })
  }

  private attachMeter(): void {
    this.detachMeter = this.current.subscribeMeter?.((event) => {
      for (const each of this.meterListeners) each(event)
    })
  }

  stop(): Promise<void> {
    this.running = undefined
    return this.current.stop()
  }

  /**
   * Changes where the translations play while listening, without restarting the sessions. Returns false
   * when the engine underneath cannot (then restart it with the new config).
   */
  setOutputMode(mode: OutputMode): boolean {
    if (this.current.setOutputMode === undefined) return false
    this.current.setOutputMode(mode)
    if (this.running !== undefined) {
      // The places the mode plays, so a restart after an engine swap plays the same (engine contract 2026-12-16).
      const places = placesOfMode(mode, this.running.ownerEar)
      const audio = { englishPlace: places.english, chinesePlace: places.chinese }
      this.running = { ...this.running, outputMode: mode, ...audio }
    }
    return true
  }

  /**
   * Changes where each language plays and which microphone listens while listening, without restarting the sessions.
   * Returns false when the engine underneath cannot (then restart it with the new config).
   */
  setPlaces(englishPlace: Place, chinesePlace: Place, inputSource: InputSource): boolean {
    if (this.current.setPlaces === undefined) return false
    this.current.setPlaces(englishPlace, chinesePlace, inputSource)
    if (this.running !== undefined) this.running = { ...this.running, englishPlace, chinesePlace, inputSource }
    return true
  }

  subscribe(listener: (event: LiveEvent) => void): () => void {
    return this.listeners.add(listener)
  }

  saveClip(utteranceId: string): Promise<string> {
    return this.current.saveClip(utteranceId)
  }

  getLatencySummary(): LatencySummary {
    return this.current.getLatencySummary()
  }

  getRoute(): AudioRouteInfo {
    return this.current.getRoute()
  }

  requestMicrophonePermission(): Promise<boolean> {
    return this.current.requestMicrophonePermission()
  }

  /** The engine underneath lends the microphone and keeps its sessions open; false when it cannot. */
  holdMicrophone(hold: boolean): Promise<boolean> {
    return this.current.holdMicrophone?.(hold) ?? Promise.resolve(false)
  }

  private attach(engine: LiveEngine): () => void {
    return engine.subscribe((event) => this.listeners.emit(event))
  }
}
