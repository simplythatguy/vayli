/**
 * A run of the source text in the script actually spoken, in `TranscriptEvent.segments`. The
 * segments' texts joined equal `TranscriptEvent.text`, in order.
 */
export interface TranscriptSegment {
  text: string
  /** `zh` (Han characters, including digits next to them) or `en` (Latin letters, other digits). */
  language: string
  /** Han characters for `zh`, words for `en`. */
  units: number
  /** Monotonic ms when the segment's first words arrived (about 1 s after they were said). */
  startMs: number
  /** Monotonic ms when its last words arrived. */
  endMs: number
}
