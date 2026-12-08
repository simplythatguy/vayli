/**
 * The app's decision about a short run (`LiveInterpreter.resolveReaction`): its core decided it a `reaction` (its
 * translated voice is dropped) or a `turn` (its voice plays now).
 */
export type ReactionOutcome = 'reaction' | 'turn'
