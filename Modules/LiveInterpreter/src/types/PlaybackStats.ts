/**
 * Playback health since `start`, both voices together. An underrun is the player running out
 * of audio between two chunks of the same utterance (heard as a hole); holes under 400 ms are
 * transport jitter, longer ones are the interpreter pausing for more source words.
 * @see {@linkcode PlaybackStats.underrunsPerMinute}
 */
export interface PlaybackStats {
  /** Minutes of playback measured. */
  minutes: number
  underruns: number
  underrunsPerMinute: number
  /** Underruns with a hole under 400 ms (what a cushion can absorb). */
  jitterUnderruns: number
  /** Total length of all holes, ms. */
  gapMsTotal: number
  /** Chunks that arrived more than 50 ms after the previous one finished arriving on schedule. */
  lateChunks: number
  /** Silent chunks dropped to drain a backlog. */
  droppedSilentChunks: number
  /** Chunks played faster than 1× to drain a backlog. */
  stretchedChunks: number
  /** Current jitter cushion, ms (largest of the two voices). */
  cushionMs: number
  /** Worst lateness of the engine's 100 ms timer, ms: a sign the CPU was starved. */
  schedulerLateMaxMs: number
  /** Output switches between earbud and loudspeaker (`switching` tier). Always set by the engines. */
  routeSwitches?: number
  /** Slowest switch, ms: from asking for the new output until it was confirmed. */
  routeSwitchMsMax?: number
  /**
   * Audio in flight when the output engine restarted (route or format change), ms. It is played
   * again from the start of its chunk rather than lost, so up to this much may be heard twice.
   */
  requeuedOnRestartMs?: number
  /** Translated speech not played because it translated a reaction, ms. */
  reactionDroppedMs?: number
  /** Translated speech not played because it read the speaker's own words back, ms. */
  repeatDroppedMs?: number
  /** Microphone audio replaced by silence while Ting itself played a word aloud from the speaker, ms. */
  platformGatedMs?: number
  /** Time spent paused because another app had the audio, ms. */
  pausedMs?: number
  /** Connection rotations (the server replaces each connection about every 10 minutes), both sessions. */
  rotations?: number
  /**
   * Held translation dropped because more than 10 minutes of it was waiting (a voice held that long),
   * ms. Held audio past 20 s waits in a file, not in memory.
   */
  heldDroppedMs?: number
  /** Translated speech not played because it would have gone back to the person who said it (E2), ms. */
  speakerMutedMs?: number
  /** Longest wait of a translation for its speaker decision before it played or was dropped (E2), ms. */
  speakerHoldMsMax?: number
}
