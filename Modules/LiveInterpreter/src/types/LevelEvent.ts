/**
 * Activity snapshot for meters, at most about 15 per second.
 * @see {@linkcode LevelEvent.inputLevel}
 */
export interface LevelEvent {
  /** Microphone level 0…1 over −60…0 dBFS. */
  inputLevel: number
  /** Voice activity detected in the microphone audio. */
  isSpeechDetected: boolean
  /** Translated speech is playing in the owner's ear. */
  isOwnerEarPlaying: boolean
  /** Translated speech is playing in the other ear. */
  isOtherEarPlaying: boolean
  timestampMs: number
}
