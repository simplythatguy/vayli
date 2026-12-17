// The one interface the UI uses for live translation. Both the native engine and the demo
// engine implement it, so screens never know which one is running.
import type {
  AudioRouteInfo, InputSource, LatencySummary, LevelEvent, LiveConfig, MeterEvent, OutputMode, Place, ReactionEvent, ReactionOutcome, SpeakerEvent, StateEvent, TranscriptEvent, UtteranceTiming, VoiceMark,
} from 'app-liveinterpreter'

export type {
  AudioRouteInfo, LatencySummary, LevelEvent, LiveConfig, MeterEvent, ReactionEvent, SpeakerEvent, StateEvent, TranscriptEvent, UtteranceTiming, VoiceMark,
} from 'app-liveinterpreter'
export type { BudsInEar, Ear, InputSource, LiveIssue, LiveLanguage, LiveState, OutputMode, Place, PlaybackStats, RouteWarning, SpeakerTier, TranscriptRole } from 'app-liveinterpreter'
export type { ReactionConfig, ReactionDecision, ReactionOutcome, ReactionVoice, TranscriptSegment } from 'app-liveinterpreter'

export type LiveEvent =
  | { type: 'state'; event: StateEvent }
  | { type: 'transcript'; event: TranscriptEvent }
  | { type: 'level'; event: LevelEvent }
  | { type: 'timing'; event: UtteranceTiming }
  | { type: 'route'; event: AudioRouteInfo }
  /** A short run said by the side not holding the turn: its behaviour signals and what happened to its voice. */
  | { type: 'reaction'; event: ReactionEvent }
  /** When a piece of translated voice reaches the ear, against the translation text it carries (§4h). */
  | { type: 'voice'; event: VoiceMark }

export type LiveEngineKind = 'native' | 'demo'

export interface LiveEngine {
  /** `demo` replays a scripted conversation; it is used when no API key is set. */
  readonly kind: LiveEngineKind
  start(config: LiveConfig): Promise<void>
  stop(): Promise<void>
  /** Receives every event; returns the unsubscribe function. */
  subscribe(listener: (event: LiveEvent) => void): () => void
  saveClip(utteranceId: string): Promise<string>
  /**
   * Deletes the clip `saveClip` wrote for an utterance whose logged line was removed; runs after any `saveClip` called
   * before it. Resolves when no clip is left. The native engine only (the demo saves none).
   */
  deleteClip?(utteranceId: string): Promise<void>
  /**
   * The app's decision about a short run the engine reported (`ReactionEvent`): `reaction` drops its translated voice,
   * `turn` plays it now. The engine holds the voice of a run it cannot decide itself until this, at most 1.2 s from
   * the voice's arrival (docs/live-engine.md §4d). The first decision stands, except that `turn` after
   * `reaction` upgrades it (the line grew into a turn): the run's audio from then on plays; audio already dropped stays
   * dropped. `reaction` after `turn` changes nothing. The native engine only.
   */
  resolveReaction?(reactionId: string, outcome: ReactionOutcome): void
  getLatencySummary(): LatencySummary
  getRoute(): AudioRouteInfo
  requestMicrophonePermission(): Promise<boolean>
  /**
   * Changes the output mode while listening (no session restart, no dropped speech). A manual mode
   * overrides `auto` until earbuds connect or disconnect; `auto` hands the choice back.
   */
  setOutputMode?(mode: OutputMode): void
  /**
   * Where each language plays and which microphone listens, while listening (`LiveConfig.englishPlace`,
   * `chinesePlace`, `inputSource` at start). Both places `auto` with `phone` hands the choice back; an unsupported pair
   * plays automatically. The route event says what really plays (`englishPlaying`, `chinesePlaying`, `inputSource`,
   * `modeReason`). Both engines implement it.
   */
  setPlaces?(englishPlace: Place, chinesePlace: Place, inputSource: InputSource): void
  /**
   * The listen control's bars: about 30 `MeterEvent`s a second while listening (docs/live-engine.md §4g),
   * on their own channel so they never pass through `subscribe`'s listeners. A still reading (nobody
   * speaking) is sent once, not repeated. Returns the unsubscribe function. Both engines implement it.
   */
  subscribeMeter?(listener: (event: MeterEvent) => void): () => void
  /**
   * Asks for Motion access, used only to confirm a worn AirPod and its ear (iOS). Resolves with whether it is
   * granted; false on Android and in the demo. Call it at a calm moment; the engine never prompts by itself.
   */
  requestHeadMotionAccess?(): Promise<boolean>
  /**
   * Who spoke each utterance (iOS speaker identity, docs/live-engine.md §4i): the early and final
   * decision per utterance, and `mutedVoice` when a translation is not voiced back to its speaker. On
   * its own channel so existing `subscribe` listeners are unchanged. Never fires on Android or in the
   * demo. Returns the unsubscribe function.
   */
  subscribeSpeakers?(listener: (event: SpeakerEvent) => void): () => void
  /**
   * Lends the microphone to another recorder in the app (tone practice) for a few seconds: `true` stops hearing and
   * speaking and keeps both translation sessions open (state `paused`, issue `none`); `false` listens again with no
   * reconnect. Resolves with whether anything changed (false when not listening). iOS; Android resolves false.
   */
  holdMicrophone?(hold: boolean): Promise<boolean>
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
  englishPlace: 'auto',
  chinesePlace: 'auto',
  inputSource: 'phone',
  enableClipSaving: true,
  chunkMs: 40,
}
