import { LiveInterpreter } from 'app-liveinterpreter'
import { LiveListeners } from './listeners'
import type { AudioRouteInfo, LatencySummary, LiveConfig, LiveEngine, LiveEvent, OutputMode } from './types'

/** The real engine: audio, sockets and playback run natively; this only forwards events. */
export class NativeLiveEngine implements LiveEngine {
  readonly kind = 'native' as const
  private readonly native = new LiveInterpreter()
  private readonly listeners = new LiveListeners()

  constructor() {
    const emit = (event: LiveEvent) => this.listeners.emit(event)
    this.native.addOnStateListener((event) => emit({ type: 'state', event }))
    this.native.addOnTranscriptListener((event) => emit({ type: 'transcript', event }))
    this.native.addOnLevelListener((event) => emit({ type: 'level', event }))
    this.native.addOnTimingListener((event) => emit({ type: 'timing', event }))
    this.native.addOnRouteListener((event) => emit({ type: 'route', event }))
    this.native.addOnReactionListener((event) => emit({ type: 'reaction', event }))
  }

  start(config: LiveConfig): Promise<void> {
    return this.native.start(config)
  }

  /** Runs the same pipeline from a 16-bit PCM WAV file instead of the microphone. */
  startFromFile(path: string, config: LiveConfig): Promise<void> {
    return this.native.startFromFile(path, config)
  }

  stop(): Promise<void> {
    return this.native.stop()
  }

  setOutputMode(mode: OutputMode): void {
    this.native.setOutputMode(mode)
  }

  subscribe(listener: (event: LiveEvent) => void): () => void {
    return this.listeners.add(listener)
  }

  saveClip(utteranceId: string): Promise<string> {
    return this.native.saveClip(utteranceId)
  }

  getLatencySummary(): LatencySummary {
    return this.native.getLatencySummary()
  }

  getRoute(): AudioRouteInfo {
    return this.native.getRoute()
  }

  requestMicrophonePermission(): Promise<boolean> {
    return this.native.requestMicrophonePermission()
  }
}
