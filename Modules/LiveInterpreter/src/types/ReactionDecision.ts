/**
 * What a run said by the side not holding the turn is, in `ReactionEvent.decision`. Decided by
 * behaviour only (no word lists).
 * - `pending`: not decided yet (at most `ReactionConfig.resumeMs` after its words arrived).
 * - `reaction`: short, inside the other person's speech, and they went on ("yeah", 对对对). The engine is sure
 *   only when the line is a reaction by its own form (interjection, response word, repetition, echo question:
 *   `lineForm` in src/core/ack.ts); then its voice is dropped. Otherwise ("hundred percent", "her phone died",
 *   外卖到了) it is a candidate: the app's core decides it (the meaning check, or a turn when there is none, rule S7)
 *   and answers with `resolveReaction`; its voice is held until then (`voice` `held`), at most 1.2 s from its arrival.
 * - `turn`: a real turn: long, after a question, after a pause, or nobody went on after it.
 * - `embedded`: a word or name inside the speaker's own clause ("明天去Costco"); not the listener's.
 */
export type ReactionDecision = 'pending' | 'reaction' | 'turn' | 'embedded'
