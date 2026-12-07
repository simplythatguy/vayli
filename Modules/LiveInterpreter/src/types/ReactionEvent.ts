import type { ReactionDecision } from './ReactionDecision'
import type { ReactionVoice } from './ReactionVoice'

/**
 * The behaviour signals of one run of speech said by the side not holding the turn (S1–S5 in
 * docs/design/calm-transcript.md 11.11), sent when it appears and each time it changes.
 *
 * The phone has one microphone, so a reaction said over someone is inside the same utterance as
 * their speech; the run (consecutive transcript text in one script) is the unit. Times are when
 * the text arrived from the service, about 1 s after the words.
 */
export interface ReactionEvent {
  /** Stable while the run grows and is decided. */
  reactionId: string
  /** The utterance whose source text contains the run. */
  utteranceId: string
  /** S1: the run's language (`en` or `zh`), from its script; it differs from `holderLanguage`. */
  language: string
  text: string
  /** The language of whoever holds the turn. */
  holderLanguage: string
  startMs: number
  endMs: number
  /** S2: estimated speaking time, ms. */
  speechMs: number
  /** S2: Han characters (`zh`) or words (`en`). */
  units: number
  /** S2: within `ReactionConfig.maxSpeechMs` and `maxZh` / `maxEn`. */
  isShort: boolean
  /** S3: it began within `ReactionConfig.gapMs` of the turn-holder's last words. */
  overlapsHolder: boolean
  /** S4: the turn-holder went on within `ReactionConfig.resumeMs`. */
  holderResumed: boolean
  /** S5: the turn-holder's words before it ended in a question. */
  afterQuestion: boolean
  decision: ReactionDecision
  /** What happened to its translated voice. */
  voice: ReactionVoice
  /** How long its translation waited before it was dropped or released, ms. */
  heldMs: number
  timestampMs: number
}
