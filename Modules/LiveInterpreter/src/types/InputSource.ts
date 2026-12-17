/**
 * The microphone both translation sessions hear, in `LiveConfig.inputSource`.
 * - `phone`: the iPhone's own microphone; the earbuds stay in stereo A2DP.
 * - `airpods`: the AirPods' microphone over Bluetooth hands-free (HFP): it hears the owner best and other people
 *   less, and the AirPods play one mono sound in both ears, so the phone is not a place for either language.
 *   Falls back to `phone` when the AirPods' microphone is not available (`AudioRouteInfo.airpodsMicAvailable`).
 *   Android maps it to the phone's microphone.
 */
export type InputSource = 'phone' | 'airpods'
