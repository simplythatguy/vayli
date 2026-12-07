/** A syllable's pitch, sent while recording as soon as the syllable is finished. */
export interface ToneTrace {
  index: number
  /** 0 = the speaker's lowest, 1 = highest. */
  contour: number[]
}
