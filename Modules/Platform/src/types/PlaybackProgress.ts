/** Where the current sound is. `id` 0 means nothing is playing. */
export interface PlaybackProgress {
  id: number
  /** Wall-clock ms played so far. */
  positionMs: number
  /** Wall-clock length in ms; for the device voice, refined as words are spoken. */
  durationMs: number
}
