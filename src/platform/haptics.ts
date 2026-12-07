// The kit's haptic driver (`setHapticDriver`, src/ui/haptics.ts) on system haptics, which follow the
// phone's own haptics setting.

import { HapticFeedback } from 'app-platform'
import type { HapticDriver } from '../ui/haptics'

export type NativeHaptics = Pick<typeof HapticFeedback, 'play'>

export function createHapticDriver(native: NativeHaptics = HapticFeedback): HapticDriver {
  return (kind) => {
    try {
      native.play(kind)
    } catch {
      // A haptic that cannot play is not worth interrupting the action that asked for it.
    }
  }
}
