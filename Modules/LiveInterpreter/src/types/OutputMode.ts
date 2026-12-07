/**
 * Where the two translations play. Requested in `LiveConfig.outputMode`; the mode actually
 * playing is reported in `AudioRouteInfo.activeMode`.
 * - `splitEars`: owner's language in the owner's bud, the other language in the other bud.
 * - `bothEars`: both languages in both ears (no split).
 * - `earsAndSpeaker`: owner's language in both earbuds, the other language from the phone's
 *   built-in loudspeaker, at the same time. Needs iOS 26.2 (dual-route audio) or an Android
 *   device that routes two streams to two outputs; otherwise see `AudioRouteInfo.speakerTier`.
 * - `speakerTurns`: no earbuds. Both translations come from the phone's loudspeaker, each one
 *   held until its speaker finishes (nobody is talked over). Captions stay live.
 * - `auto`: chosen from what is connected, and followed while listening: no earbuds →
 *   `speakerTurns`, earbuds → `earsAndSpeaker` (iOS cannot report whether one or two buds are in,
 *   so this is a guess; see `AudioRouteInfo.budsInEar` and `LiveInterpreter.setOutputMode`).
 */
export type OutputMode = 'splitEars' | 'bothEars' | 'earsAndSpeaker' | 'speakerTurns' | 'auto'
