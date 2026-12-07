// The one interface the UI uses for live translation. Both the native engine and the demo
// engine implement it, so screens never know which one is running.
import type {
  AudioRouteInfo, LatencySummary, LevelEvent, LiveConfig, OutputMode, ReactionEvent, StateEvent, TranscriptEvent, UtteranceTiming,
} from 'app-liveinterpreter'

export type {
  AudioRouteInfo, LatencySummary, LevelEvent, LiveConfig, ReactionEvent, StateEvent, TranscriptEvent, UtteranceTiming,
} from 'app-liveinterpreter'
export type { BudsInEar, Ear, LiveIssue, LiveLanguage, LiveState, OutputMode, PlaybackStats, RouteWarning, SpeakerTier, TranscriptRole } from 'app-liveinterpreter'
export type { ReactionConfig, ReactionDecision, ReactionVoice, TranscriptSegment } from 'app-liveinterpreter'

export type LiveEvent =
  | { type: 'state'; event: StateEvent }
  | { type: 'transcript'; event: TranscriptEvent }
  | { type: 'level'; event: LevelEvent }
  | { type: 'timing'; event: UtteranceTiming }
  | { type: 'route'; event: AudioRouteInfo }
  /** A short run said by the side not holding the turn: its behaviour signals and what happened to its voice. */
  | { type: 'reaction'; event: ReactionEvent }

export type LiveEngineKind = 'native' | 'demo'

export interface LiveEngine {
  /** `demo` replays a scripted conversation; it is used when no API key is set. */
  readonly kind: LiveEngineKind
  start(config: LiveConfig): Promise<void>
  stop(): Promise<void>
  /** Receives every event; returns the unsubscribe function. */
  subscribe(listener: (event: LiveEvent) => void): () => void
  saveClip(utteranceId: string): Promise<string>
  getLatencySummary(): LatencySummary
  getRoute(): AudioRouteInfo
  requestMicrophonePermission(): Promise<boolean>
  /**
   * Changes the output mode while listening (no session restart, no dropped speech). A manual mode
   * overrides `auto` until earbuds connect or disconnect; `auto` hands the choice back.
   */
  setOutputMode?(mode: OutputMode): void
}

/**
 * Settings Ting uses unless the owner changes them. `auto` picks the output from what is in the
 * owner's ears (none → speakerTurns, earbuds → earsAndSpeaker); chunk size from tools/live-probe.
 */
export const DEFAULT_LIVE_CONFIG: Omit<LiveConfig, 'apiKey'> = {
  ownerEar: 'left',
  ownerLanguage: 'en',
  otherLanguage: 'zh-Hans',
  ownerGain: 1,
  otherGain: 1,
  outputMode: 'auto',
  enableClipSaving: true,
  chunkMs: 40,
}
