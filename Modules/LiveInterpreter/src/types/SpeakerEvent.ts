/**
 * Who spoke an utterance, as the speaker-identity module (`app-speakerid`) decided it, passed through
 * by the engine on `addOnSpeakerListener`. One per decision: an early one on the utterance's first
 * 1.5 s while the person is still talking, then a final one for the whole utterance (it may revise
 * the early one). The same speaker fields are copied onto the utterance's later `TranscriptEvent`s
 * and `ReactionEvent`s. Never emitted on Android (identity is not available there).
 * @see docs/live-engine.md §4i, docs/speaker-id.md
 */
export interface SpeakerEvent {
  /** The engine's utterance id (as on `TranscriptEvent`). */
  utteranceId: string
  /** The voice, when matched: `confirmed` or `provisional` (absent when `status` is `unknown`). */
  speakerId?: string
  /** A strong but unconfirmable resemblance. For diagnostics only; never show it as the speaker. */
  likelySpeakerId?: string
  /** The voice currently believed to be the owner, when there is one. */
  ownerId?: string
  /** `confirmed`, `provisional` or `unknown`. */
  status: string
  /** Why: `matched`, `newVoice`, `tooShort`, `overlap`, `mixed`, `ambiguous`, … (app-speakerid's reasons). */
  reason: string
  /** Similarity of the match, 0…1. */
  confidence: number
  /** Probability that this voice is the owner, 0…1. */
  ownerProbability: number
  /** How sure the module is about `ownerId`, 0…1. */
  ownerConfidence: number
  /** Seconds of speech the decision rests on. */
  speechSeconds: number
  /** The owner said it (owner confidence ≥ 0.8 and a match ≥ 0.7). */
  isOwner: boolean
  /** False for the early decision. */
  isFinal: boolean
  /** A final decision that changed the early one. */
  revisesEarlier: boolean
  /** The segment's monotonic ms range. */
  startMs: number
  endMs: number
  /**
   * The translated voice the engine is not playing for this utterance because it would go back to
   * the person who said it (`en`: the owner spoke Chinese; `zh-Hans`: someone else spoke English).
   * Absent when both play. Only a sure decision mutes (confirmed, confidence ≥ 0.8, owner confidence ≥ 0.8).
   */
  mutedVoice?: string
  /** Monotonic ms when the engine received the decision. */
  timestampMs: number
}
