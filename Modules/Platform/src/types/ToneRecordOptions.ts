export interface ToneRecordOptions {
  /** Stop on trailing silence (default behaviour of the speaking card). */
  autoStop: boolean
  /**
   * Testing input: a WAV fed through the same path in real time instead of the microphone (no
   * audio session, no permission), followed by silence until the attempt stops.
   */
  sourceFile?: string
}
