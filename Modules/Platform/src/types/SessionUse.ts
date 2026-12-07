/**
 * Who owns the audio session while a sound plays.
 *
 * - `own`: nothing else in the app is using audio. The player sets the session up for playback
 *   (iOS `.playback`, ducking other apps; Android transient audio focus) and releases it after.
 * - `shared`: the live interpreter has the session running. The player plays through it as it is
 *   and never changes its category, route or activation.
 */
export type SessionUse = 'own' | 'shared'
