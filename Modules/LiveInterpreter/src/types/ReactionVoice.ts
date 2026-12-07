/**
 * What happened to the translated voice of a run, in `ReactionEvent.voice`.
 * - `none`: nothing was held or dropped (no translation arrived, or it played normally).
 * - `held`: its translation is waiting for the decision.
 * - `dropped`: it was a reaction; its translation was not played.
 * - `released`: it was a turn; the waiting translation played (late by `heldMs`).
 */
export type ReactionVoice = 'none' | 'held' | 'dropped' | 'released'
