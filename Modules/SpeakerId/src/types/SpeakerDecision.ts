/** `confirmed`: a known speaker, confidently. `provisional`: a voice still being learned. `unknown`: no identity. */
export type SpeakerDecisionStatus = 'confirmed' | 'provisional' | 'unknown'

/**
 * Why: `match` a known voice; `newVoice` unlike everyone (a provisional speaker on a final segment);
 * `tooShort` under 0.6 s of speech; `overlap` two voices flagged by the engine; `noisy` too little
 * signal over the room; `ambiguous` between voices or below the bar; `mixed` two voices inside one long segment.
 */
export type SpeakerDecisionReason = 'match' | 'newVoice' | 'tooShort' | 'overlap' | 'noisy' | 'ambiguous' | 'mixed'

/** Who said one segment. Decisions arrive after the audio (see docs/speaker-id.md, "Timing"). */
export interface SpeakerDecision {
  segmentId: number
  utteranceId?: string
  /** The segment's range on the engine's monotonic clock. */
  startMs: number
  endMs: number
  /** Absent when unknown. */
  speakerId?: string
  /** When unknown: the speaker it most resembles, if strongly. Never show it as an identity. */
  likelySpeakerId?: string
  status: SpeakerDecisionStatus
  reason: SpeakerDecisionReason
  /** 0…1 that `speakerId` is right. */
  confidence: number
  /** The owner, said surely: the owner is known (confidence ≥ 0.8) and this match is sure (≥ 0.7). */
  isOwner: boolean
  /** 0…1 that the owner said this segment. */
  ownerProbability: number
  /** Seconds of speech in the segment. */
  speechSeconds: number
  isFinal: boolean
  /** An earlier decision for the same utterance said something else. */
  revisesEarlier: boolean
  /** When the decision was made, on the engine's monotonic clock. */
  decidedAtMs: number
}
