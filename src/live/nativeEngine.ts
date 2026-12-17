import { LiveInterpreter } from 'app-liveinterpreter'
import { LiveListeners } from './listeners'
import type { AudioRouteInfo, InputSource, LatencySummary, LiveConfig, LiveEngine, LiveEvent, MeterEvent, OutputMode, Place, ReactionOutcome, SpeakerEvent } from './types'

/** The real engine: audio, sockets and playback run natively; this only forwards events. */
export class NativeLiveEngine implements LiveEngine {
  readonly kind = 'native' as const
  private readonly native = new LiveInterpreter()
  private readonly listeners = new LiveListeners()
  private readonly meterListeners = new Set<(event: MeterEvent) => void>()
  private meterSubscription: { remove: () => void } | undefined

  constructor() {
    const emit = (event: LiveEvent) => this.listeners.emit(event)
    this.native.addOnStateListener((event) => emit({ type: 'state', event }))
    this.native.addOnTranscriptListener((event) => emit({ type: 'transcript', event }))
    this.native.addOnLevelListener((event) => emit({ type: 'level', event }))
    this.native.addOnTimingListener((event) => emit({ type: 'timing', event }))
    this.native.addOnRouteListener((event) => emit({ type: 'route', event }))
    this.native.addOnReactionListener((event) => emit({ type: 'reaction', event }))
    this.native.addOnVoiceListener((event) => emit({ type: 'voice', event }))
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

  setPlaces(englishPlace: Place, chinesePlace: Place, inputSource: InputSource): void {
    this.native.setPlaces(englishPlace, chinesePlace, inputSource)
  }

  subscribe(listener: (event: LiveEvent) => void): () => void {
    return this.listeners.add(listener)
  }

  /** Subscribes natively only while someone listens, so the meter costs nothing when no bars are shown. */
  subscribeMeter(listener: (event: MeterEvent) => void): () => void {
    this.meterListeners.add(listener)
    this.meterSubscription ??= this.native.addOnMeterListener((event) => {
      for (const each of this.meterListeners) each(event)
    })
    return () => {
      this.meterListeners.delete(listener)
      if (this.meterListeners.size > 0) return
      this.meterSubscription?.remove()
      this.meterSubscription = undefined
    }
  }

  /** Speaker decisions, forwarded from the native listener (one native subscription per listener). */
  subscribeSpeakers(listener: (event: SpeakerEvent) => void): () => void {
    const subscription = this.native.addOnSpeakerListener(listener)
    return () => subscription.remove()
  }

  saveClip(utteranceId: string): Promise<string> {
    return this.native.saveClip(utteranceId)
  }

  deleteClip(utteranceId: string): Promise<void> {
    return this.native.deleteClip(utteranceId)
  }

  resolveReaction(reactionId: string, outcome: ReactionOutcome): void {
    this.native.resolveReaction(reactionId, outcome)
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

  requestHeadMotionAccess(): Promise<boolean> {
    return this.native.requestHeadMotionAccess()
  }

  holdMicrophone(hold: boolean): Promise<boolean> {
    return this.native.holdMicrophone(hold)
  }
}
