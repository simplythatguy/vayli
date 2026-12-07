/**
 * How `earsAndSpeaker` is being delivered, in `AudioRouteInfo.speakerTier`.
 * - `simultaneous`: the earbud and the loudspeaker play at the same time (iOS 26.2 dual route,
 *   or two Android tracks on two devices).
 * - `switching`: one output at a time; the output follows whichever translation is playing
 *   (owner's language → earbud, other language → loudspeaker). Audio waits across each switch.
 * - `unavailable`: only one output can be used; `speakerTierDetail` says why. The other
 *   language is captions only.
 * - `off`: another output mode was requested.
 */
export type SpeakerTier = 'simultaneous' | 'switching' | 'unavailable' | 'off'
