import type { SpeakerLanguage } from './SpeakerLanguage'

/** What the caller knows about a segment besides its audio. */
export interface SegmentHints {
  /** The engine's utterance id; repeated calls for one utterance refine one decision. */
  utteranceId?: string
  /** The spoken language, once the transcript shows it. */
  language?: SpeakerLanguage
  /**
   * The last call for this utterance. Only final segments teach the voiceprints; an early call (the
   * first 1.5 s while the person is still talking) only reads them.
   */
  isFinal: boolean
  /** A second voice is known to be in this range (a reaction said over the speaker). Never learned from. */
  overlap: boolean
  /** The owner is wearing AirPods: English said now counts more toward "this is the owner". */
  budsInEar: boolean
}
