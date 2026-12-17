/** Sent once per play, when it ends on its own (`completed`) or is stopped or replaced. */
export interface PlaybackEnd {
  id: number
  completed: boolean
  /**
   * It made no sound because no voice could speak it, found only after the play began (Android: the speech
   * engine was still starting, or its voice data is missing). Never set for a play that was stopped or replaced.
   */
  unplayable: boolean
}
