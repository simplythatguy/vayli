/**
 * Why the left/right language split cannot work on the current output, in
 * `AudioRouteInfo.warning`.
 * - `none`: stereo headphones, split works.
 * - `monoAudio`: the system Mono Audio accessibility setting merges both ears.
 * - `bluetoothHandsFree`: Bluetooth is in hands-free (HFP/SCO) mode, which is mono.
 * - `notHeadphones`: the phone speaker or receiver is playing.
 * - `monoOutput`: the output reports a single channel.
 * - `dualOutputUnavailable`: `earsAndSpeaker` was requested but this phone did not open the
 *   earbuds and the loudspeaker together; playing `splitEars` instead.
 */
export type RouteWarning = 'none' | 'monoAudio' | 'bluetoothHandsFree' | 'notHeadphones' | 'monoOutput' | 'dualOutputUnavailable'
