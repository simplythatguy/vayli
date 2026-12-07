/**
 * How many earbuds the owner is wearing, in `AudioRouteInfo.budsInEar`.
 * - `none`: no earbuds on the audio route (with Automatic Ear Detection, buds out of the ears
 *   leave the route too).
 * - `one` / `two`: known (only when the owner chose it with `setOutputMode`).
 * - `unknown`: earbuds are connected, but the platform does not say how many are in the ears.
 */
export type BudsInEar = 'none' | 'one' | 'two' | 'unknown'
