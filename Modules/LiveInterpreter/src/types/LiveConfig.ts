import type { Ear } from './Ear'
import type { LiveLanguage } from './LiveLanguage'
import type { OutputMode } from './OutputMode'
import type { ReactionConfig } from './ReactionConfig'

/**
 * Settings for one listening run, passed to `LiveInterpreter.start`.
 * Two translation sessions run at once: one targets {@linkcode LiveConfig.ownerLanguage}
 * and plays in {@linkcode LiveConfig.ownerEar}; the other targets
 * {@linkcode LiveConfig.otherLanguage} and plays in the other ear.
 */
export interface LiveConfig {
  /** Gemini API key. Never logged or stored by the engine. */
  apiKey: string
  /** Ear that hears the owner's language in `splitEars` mode. */
  ownerEar: Ear
  /** Language the owner hears, `en` for Ting. */
  ownerLanguage: LiveLanguage
  /** Language the other person hears, `zh-Hans` for Ting. */
  otherLanguage: LiveLanguage
  /** Linear gain 0…2 for the owner's ear. */
  ownerGain: number
  /** Linear gain 0…2 for the other ear. */
  otherGain: number
  /** Where each translation plays (see {@linkcode OutputMode}). */
  outputMode: OutputMode
  /** Keep a rolling buffer of microphone audio so `saveClip` can export utterances. */
  enableClipSaving: boolean
  /** Upload chunk length in milliseconds (20…100). */
  chunkMs: number
  /** Reaction detection and voice holding; the defaults in {@linkcode ReactionConfig} when absent. */
  reaction?: ReactionConfig
}
