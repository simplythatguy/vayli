/**
 * Stage timestamps for one translated utterance, all on the monotonic millisecond clock.
 * Emitted once the first translated audio of the utterance has been scheduled to play.
 * @see {@linkcode UtteranceTiming.lagMs}
 */
export interface UtteranceTiming {
  utteranceId: string
  /** BCP-47 language the speaker used, or empty when not yet known. */
  sourceLanguage: string
  /** When the speaker started, from microphone voice activity. */
  speechStartMs: number
  /** When the chunk holding the speech start was sent to both sessions. */
  firstAudioSentMs: number
  /** When the first voiced translated audio arrived. */
  firstTranslationReceivedMs: number
  /** When that audio reaches the ear (scheduled start plus output latency). */
  firstTranslationPlayedMs: number
  /** How far the translation runs behind the speaker: played minus speech start. */
  lagMs: number
}
