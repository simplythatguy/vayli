/** What `SoundPlayer.playFile` and `speak` return: the play's id and how long it will take. */
export interface PlaybackStart {
  /** New for every play; finish and progress events carry it. */
  id: number
  /** Wall-clock length at the requested rate, in ms. */
  durationMs: number
  /** True for the device voice, whose length is estimated until it finishes. */
  estimated: boolean
}
