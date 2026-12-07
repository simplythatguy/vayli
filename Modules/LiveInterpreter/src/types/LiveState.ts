/**
 * Lifecycle state of the engine, reported in `StateEvent.state`.
 * - `idle`: stopped.
 * - `connecting`: opening both translation sessions before audio flows.
 * - `listening`: microphone streaming, translations playing.
 * - `reconnecting`: a session dropped; audio is buffered and resent once it is back.
 * - `error`: stopped because of `StateEvent.issue`.
 */
export type LiveState = 'idle' | 'connecting' | 'listening' | 'reconnecting' | 'error'
