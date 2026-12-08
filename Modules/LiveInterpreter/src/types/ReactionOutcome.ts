/**
 * The app's decision about a short run (`LiveInterpreter.resolveReaction`): its core decided it a `reaction` (its
 * translated voice is dropped) or a `turn` (its voice plays now). `turn` after `reaction` is an upgrade: the run's
 * audio from then on plays.
 */
export type ReactionOutcome = 'reaction' | 'turn'
