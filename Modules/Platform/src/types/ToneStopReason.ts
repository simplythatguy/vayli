/**
 * Why an attempt stopped recording.
 *
 * - `finish`: the app called `finish()`; as an event: recording failed or was interrupted (`finish()` rejects with why).
 * - `silence`: speech was followed by enough silence.
 * - `noSpeech`: nothing was said for 6 s.
 * - `maxLength`: the attempt ran past its length limit.
 */
export type ToneStopReason = 'finish' | 'silence' | 'noSpeech' | 'maxLength'
