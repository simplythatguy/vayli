/**
 * Thresholds for telling a reaction from a turn, in `LiveConfig.reaction`. Times are on the clock
 * of transcript arrival (transcripts arrive about once a second), so `gapMs` and `resumeMs`
 * include that cadence. Defaults: 1200, 4, 4, 2500, 1500, 700, true, true.
 */
export interface ReactionConfig {
  /** S2: longest speaking time of a reaction, ms. */
  maxSpeechMs: number
  /** S2: most Han characters of a Chinese reaction. */
  maxZh: number
  /** S2: most words of an English reaction. */
  maxEn: number
  /** S3: a reaction begins at most this long after the turn-holder's last words arrived. */
  gapMs: number
  /** S4: the turn-holder's next words arrive at most this long after the reaction's. */
  resumeMs: number
  /** A turn sooner: the microphone was silent this long after the run (nobody went on), ms. */
  silenceMs: number
  /** Hold the translation of a possible reaction until it is decided, then drop or play it. */
  holdVoice: boolean
  /**
   * Drop a session's voice while it reads the speaker's own words back in the same language
   * (measured after a language switch; docs/live-engine.md).
   */
  dropRepeats: boolean
}
