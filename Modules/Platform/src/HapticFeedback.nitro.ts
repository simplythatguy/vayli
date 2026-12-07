import { Android, iOS, type HybridObject } from 'nitro-core'
import type { HapticKind } from './types/HapticKind'

export * from '#nitro/HapticFeedback'

/**
 * System haptics. They follow the phone's own setting: iOS System Haptics, Android Touch feedback.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridHapticFeedback' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridHapticFeedback' } })
export declare class HapticFeedback extends HybridObject {
  static play(kind: HapticKind): void
}
