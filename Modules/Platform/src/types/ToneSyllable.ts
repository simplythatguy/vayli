import type { ToneVerdict } from './ToneVerdict'

/** The analysis of one expected syllable. Tones are 1–4, 5 neutral; 0 means none. */
export interface ToneSyllable {
  /** The spoken tone asked for (after tone changes). */
  expected: number
  /** The tone to show: `expected` on a match, the tone heard on a mismatch, 0 otherwise. */
  detected: number
  /** The classifier's most likely tone, whatever the verdict; 0 when nothing was heard. */
  best: number
  verdict: ToneVerdict
  /** 0–1. */
  confidence: number
  /** Probability of tones 1–5, in that order. */
  probabilities: number[]
  /** The speaker's pitch over the syllable's voiced part, 0 = their lowest, 1 = their highest. Empty when nothing was heard. */
  contour: number[]
  /** Where the syllable was found, ms from the start of the attempt. */
  startMs: number
  endMs: number
  /** Voiced speech inside it. */
  voicedMs: number
}
