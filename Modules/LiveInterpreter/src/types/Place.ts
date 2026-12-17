/**
 * Where one language's translated voice plays: `LiveConfig.englishPlace` / `chinesePlace`, and the place it is
 * really playing in `AudioRouteInfo.englishPlaying` / `chinesePlaying`.
 * - `auto`: both languages `auto` is the automatic behaviour of `LiveConfig.outputMode` (never reported as playing).
 * - `leftEar` / `rightEar` / `bothEars`: the earbuds (one side, or both).
 * - `phone`: the phone's loudspeaker.
 * - `none`: no sound; the language keeps its transcription, translation text and learning.
 *
 * Supported pairs (the engine plays any other pair automatically and says so in `AudioRouteInfo.modeReason`): one
 * language in the ears and the other on the phone, either way round; left and right, either way round; both in both
 * ears; both on the phone, taking turns; either language `none` with the other anywhere it can be. With
 * `inputSource: 'airpods'` the phone is not a place: each language is `bothEars` or `none`.
 */
export type Place = 'auto' | 'leftEar' | 'rightEar' | 'bothEars' | 'phone' | 'none'
