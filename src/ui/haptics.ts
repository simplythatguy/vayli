// Haptics (DESIGN-SYSTEM.md section 11). NitroUI 0.4.0 has no haptics API, so `haptic` is a no-op until a
// native module installs a driver with `setHapticDriver`. Components already call it at the right moments.

import { haptic as hapticTokens } from '../theme/tokens'

export type HapticKind = (typeof hapticTokens)[keyof typeof hapticTokens]

export type HapticDriver = (kind: HapticKind) => void

let driver: HapticDriver | undefined

export function setHapticDriver(next: HapticDriver | undefined): void {
  driver = next
}

/** Plays a system haptic: 'selection', 'success' or 'warning'. Never for routine taps or arriving text. */
export function haptic(kind: HapticKind): void {
  driver?.(kind)
}
