import type { ToneStopReason } from './ToneStopReason'
import type { ToneSyllable } from './ToneSyllable'

/** One analysed attempt: tone shape only, never full pronunciation. */
export interface ToneAttempt {
  /** One entry per expected syllable, in order. */
  syllables: ToneSyllable[]
  /** 0–1: mean probability of the expected tones (tone shape only). */
  score: number
  /** Syllable-like peaks heard. */
  syllablesHeard: number
  /** Far more or fewer syllables were heard than the phrase has, so nothing was judged. */
  countMismatch: boolean
  /** No voiced speech at all. */
  nothingHeard: boolean
  /** From the first to the last speech, ms. */
  speechMs: number
  /** Audio recorded, ms. */
  recordedMs: number
  /** From the stop (tap or automatic) to the result, ms, measured natively. */
  analysisMs: number
  /** Why recording ended. */
  stopReason: ToneStopReason
}
