// One live engine object for the whole app. It wraps the real engine when an API key is set and
// the demo conversation when not, and swaps between them when the key changes, so screens can
// hold `engine` once and never re-subscribe.
import { LiveListeners } from '../live/listeners'
import type { AudioRouteInfo, LatencySummary, LiveConfig, LiveEngine, LiveEngineKind, LiveEvent, OutputMode } from '../live/types'

export class SwitchingLiveEngine implements LiveEngine {
  private current: LiveEngine
  private currentKey: string
  private readonly listeners = new LiveListeners()
  private detach: () => void
  private running: LiveConfig | undefined
  private readonly create: (apiKey: string) => LiveEngine
  private readonly swapListeners = new Set<() => void>()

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
    this.currentKey = apiKey
    this.current = this.create(apiKey)
    this.detach = this.attach(this.current)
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
    return this.current.start(config)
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
    if (this.running !== undefined) this.running = { ...this.running, outputMode: mode }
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

  private attach(engine: LiveEngine): () => void {
    return engine.subscribe((event) => this.listeners.emit(event))
  }
}
