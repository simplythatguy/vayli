/** Sent once per play, when it ends on its own (`completed`) or is stopped or replaced. */
export interface PlaybackEnd {
  id: number
  completed: boolean
}
