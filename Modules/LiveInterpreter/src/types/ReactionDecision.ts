/**
 * What a run said by the side not holding the turn is, in `ReactionEvent.decision`. Decided by
 * behaviour only (no word lists).
 * - `pending`: not decided yet (at most `ReactionConfig.resumeMs` after its words arrived).
 * - `reaction`: short, inside the other person's speech, and they went on ("yeah", 对对对).
 * - `turn`: a real turn: long, after a question, after a pause, or nobody went on after it.
 * - `embedded`: a word or name inside the speaker's own clause ("明天去Costco"); not the listener's.
 */
export type ReactionDecision = 'pending' | 'reaction' | 'turn' | 'embedded'
