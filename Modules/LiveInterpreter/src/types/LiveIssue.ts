/**
 * Why the engine stopped (state `error`) or is degraded (state `listening`), in
 * `StateEvent.issue`.
 * - `none`: nothing to report.
 * - `noKey`: no API key was given.
 * - `microphonePermission`: microphone access is denied.
 * - `network`: the translation service cannot be reached.
 * - `keyRejected`: the service rejected the API key.
 * - `audioRoute`: the output cannot keep the two languages apart (mono audio, hands-free
 *   Bluetooth, phone speaker); `AudioRouteInfo.warning` says which.
 * - `audioDevice`: the microphone or audio output failed to start.
 * - `server`: the service closed the session for another reason.
 * - `otherAudio`: another app is playing or recording (state `paused`), so Ting is not listening.
 */
export type LiveIssue =
  | 'none'
  | 'noKey'
  | 'microphonePermission'
  | 'network'
  | 'keyRejected'
  | 'audioRoute'
  | 'audioDevice'
  | 'server'
  | 'otherAudio'
