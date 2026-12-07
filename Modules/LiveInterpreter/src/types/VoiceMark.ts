/**
 * When a piece of translated voice actually reaches the ear, against the translation text it carries.
 * One per voiced audio chunk (about every 250 ms while a voice speaks), on `addOnVoiceListener`.
 *
 * The service sends no word timing, so text and voice are lined up by arrival: a text piece arrives a
 * median 220 ms before the audio that speaks it (probe, 324 voice onsets; p10 22 ms, p90 1.1 s). The
 * words of the utterance's translation between the previous mark's `textLength` and this one's are
 * spoken from about this mark's `playAtMs`. Exact at the start of each run of voice; inside running
 * speech, within about one chunk (250 ms).
 * @see docs/live-engine.md §4h
 */
export interface VoiceMark {
  utteranceId: string
  /** The language the voice speaks: the translation's target (`en` or `zh-Hans`). */
  language: string
  /**
   * Length of the utterance's translation `text` (as in `TranscriptEvent.text`, UTF-16 code units like a
   * JS string's `length`) that had arrived when this audio arrived.
   */
  textLength: number
  /** Monotonic ms (the `TranscriptEvent` clock) when this chunk's first voiced sample reaches the ear. */
  playAtMs: number
  /** When its last voiced sample does. */
  endMs: number
  /** The voice is held (an output switch or a turn) and the times are an estimate. */
  isEstimate: boolean
}
