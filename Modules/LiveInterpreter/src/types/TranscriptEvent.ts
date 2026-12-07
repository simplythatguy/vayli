import type { LiveLanguage } from './LiveLanguage'
import type { TranscriptRole } from './TranscriptRole'
import type { TranscriptSegment } from './TranscriptSegment'

/**
 * Text for one utterance, sent each time it grows. `text` is the whole text so far, so the UI
 * replaces rather than appends. The last event of an utterance and role has `isFinal` true.
 */
export interface TranscriptEvent {
  /** Stable id of the utterance, shared by its source and translation events. */
  utteranceId: string
  role: TranscriptRole
  /** Target language of the session that produced the text (see {@linkcode LiveLanguage}). */
  session: LiveLanguage
  /** BCP-47 language of `text` as reported by the service, e.g. `en`, `zh-Hans`. */
  language: string
  text: string
  isFinal: boolean
  /** Monotonic milliseconds when the text arrived. */
  timestampMs: number
  /** Monotonic milliseconds when the speaker started this utterance. */
  speechStartMs: number
  /**
   * Source events only: `text` split by the script actually spoken (a mixed sentence, a switch
   * part-way, a reaction inside someone's speech). Absent on translations.
   */
  segments?: TranscriptSegment[]
  /**
   * Who said the utterance, from its latest speaker decision when one has arrived (see
   * {@linkcode SpeakerEvent}; the decision often arrives after the first events of an utterance, so
   * join later events by `utteranceId`). Absent before any decision and on Android.
   */
  speakerId?: string
  /** The latest decision's status: `confirmed`, `provisional` or `unknown`. */
  speakerStatus?: string
  /** The latest decision's match similarity, 0…1. */
  speakerConfidence?: number
  /** The latest decision says the owner said it. */
  isOwner?: boolean
}
