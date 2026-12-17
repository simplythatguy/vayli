import { Android, iOS, type HybridObject } from 'nitro-core'
import type { AudioRouteInfo } from './types/AudioRouteInfo'
import type { InputSource } from './types/InputSource'
import type { LatencySummary } from './types/LatencySummary'
import type { LevelEvent } from './types/LevelEvent'
import type { ListenerSubscription } from './types/ListenerSubscription'
import type { LiveConfig } from './types/LiveConfig'
import type { LiveState } from './types/LiveState'
import type { MeterEvent } from './types/MeterEvent'
import type { OutputMode } from './types/OutputMode'
import type { Place } from './types/Place'
import type { ReactionEvent } from './types/ReactionEvent'
import type { ReactionOutcome } from './types/ReactionOutcome'
import type { SpeakerEvent } from './types/SpeakerEvent'
import type { StateEvent } from './types/StateEvent'
import type { TranscriptEvent } from './types/TranscriptEvent'
import type { UtteranceTiming } from './types/UtteranceTiming'
import type { VoiceMark } from './types/VoiceMark'

export * from '#nitro/LiveInterpreter'

/**
 * Native live interpreter: captures the microphone, streams it to two Gemini Live Translate
 * sessions (owner's language and the other language), and plays each translation in its own
 * ear. Audio never passes through JavaScript; JS receives small events only.
 *
 * Configure with {@linkcode LiveConfig}; observe with the `addOn…Listener` methods.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridLiveInterpreter' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridLiveInterpreter' } })
export declare class LiveInterpreter extends HybridObject {
  public constructor()

  /** Current {@linkcode LiveState}. Cheap to read. */
  readonly state: LiveState

  /**
   * Opens both sessions, then starts the microphone. Resolves once listening or once an
   * error state was emitted; never rejects for runtime conditions (see state events).
   */
  start(config: LiveConfig): Promise<void>

  /**
   * Same pipeline, but feeds a 16-bit PCM WAV file in real time instead of the microphone.
   * For testing without people talking.
   */
  startFromFile(path: string, config: LiveConfig): Promise<void>

  /**
   * Changes the output mode while listening, without restarting the translation sessions or
   * dropping queued speech. A manual mode overrides `auto` until earbuds are connected or
   * disconnected; pass `auto` to hand the choice back.
   */
  setOutputMode(mode: OutputMode): void

  /**
   * Changes where each language plays and which microphone listens, while listening, as
   * {@linkcode LiveConfig.englishPlace}, `chinesePlace` and `inputSource` do at start; both places `auto` (with
   * `phone`) hands the choice back. The translation sessions keep running. Ends a `setOutputMode` choice. What is
   * really playing is in the route event (`englishPlaying`, `chinesePlaying`, `inputSource`, `modeReason`).
   */
  setPlaces(englishPlace: Place, chinesePlace: Place, inputSource: InputSource): void

  /** Stops audio and closes both sessions. */
  stop(): Promise<void>

  /**
   * Another recorder in the app (tone practice) needs the microphone for a few seconds. `true` stops
   * hearing and speaking at once and keeps both translation sessions open (state `paused`, issue
   * `none`; `TingLiveSessionActive` false with `held`); `false` takes the audio back and listens again
   * with no reconnect. Resolves with whether anything changed (false when not listening). iOS only;
   * Android resolves false.
   */
  holdMicrophone(hold: boolean): Promise<boolean>

  /**
   * Asks for Motion access (iOS), used only to confirm that an AirPod is worn and in which ear.
   * Resolves with whether it is granted; always false on Android. Call it at a calm moment; the
   * engine never prompts by itself.
   */
  requestHeadMotionAccess(): Promise<boolean>

  /** Asks for microphone access when it has not been decided. Resolves with whether it is granted. */
  requestMicrophonePermission(): Promise<boolean>

  /**
   * Writes the microphone audio of an utterance (16 kHz mono WAV) and resolves with its path.
   * Needs {@linkcode LiveConfig.enableClipSaving}; recent audio only (about two minutes).
   */
  saveClip(utteranceId: string): Promise<string>

  /**
   * Deletes the clip `saveClip` wrote for an utterance (an utterance whose logged line was removed, such as a line
   * decided a reaction). Runs after any `saveClip` called before it. Resolves when no clip is left; never rejects for a
   * clip that does not exist.
   */
  deleteClip(utteranceId: string): Promise<void>

  /**
   * The app's decision about a run the engine sent as `reaction` that it cannot finalise itself (its voice `held`
   * while it waits): `reaction` drops its translated voice, `turn` plays it now. The first decision stands, except that `turn` after `reaction` upgrades it (the line grew into a turn):
   * the run's audio from then on plays; audio already dropped stays dropped. `reaction` after `turn` changes nothing.
   * With no decision the voice plays 1.2 s after it arrived. Any run id may be passed; one the engine is not holding
   * is remembered for its late voice.
   */
  resolveReaction(reactionId: string, decision: ReactionOutcome): void

  /** Rolling p50/p95 of each latency stage. */
  getLatencySummary(): LatencySummary

  /** Current output and whether the ear split can work. */
  getRoute(): AudioRouteInfo

  addOnStateListener(listener: (event: StateEvent) => void): ListenerSubscription
  addOnTranscriptListener(listener: (event: TranscriptEvent) => void): ListenerSubscription
  /** About 15 events per second while running. */
  addOnLevelListener(listener: (event: LevelEvent) => void): ListenerSubscription
  /** About 30 events per second while listening: five speech bands, level and voice, for the listen control's bars. */
  addOnMeterListener(listener: (event: MeterEvent) => void): ListenerSubscription
  addOnTimingListener(listener: (event: UtteranceTiming) => void): ListenerSubscription
  /** When each voiced piece of translated audio reaches the ear, against the translation text it carries. */
  addOnVoiceListener(listener: (event: VoiceMark) => void): ListenerSubscription
  addOnRouteListener(listener: (event: AudioRouteInfo) => void): ListenerSubscription
  /** Short runs said by the side not holding the turn, with their signals and what happened to their voice. */
  addOnReactionListener(listener: (event: ReactionEvent) => void): ListenerSubscription
  /** Who spoke each utterance (iOS speaker identity), passed through; never on Android. */
  addOnSpeakerListener(listener: (event: SpeakerEvent) => void): ListenerSubscription
}
