/**
 * Lifecycle state of the engine, reported in `StateEvent.state`.
 * - `idle`: stopped.
 * - `connecting`: opening both translation sessions before audio flows.
 * - `listening`: microphone streaming, translations playing.
 * - `reconnecting`: a session dropped; audio is buffered and resent once it is back.
 * - `error`: stopped because of `StateEvent.issue`.
 * - `paused`: another app took the audio (a call, a video); `StateEvent.issue` is `otherAudio`.
 *   The sessions stay open; listening resumes by itself when the other app lets go.
 */
export type LiveState = 'idle' | 'connecting' | 'listening' | 'reconnecting' | 'error' | 'paused'
