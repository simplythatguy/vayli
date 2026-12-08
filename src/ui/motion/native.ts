// The one place the kit touches the MotionKit native module. Importing it wires the system Reduce
// Motion setting into src/ui/settings.ts, so every motion helper reads the real value, and gives every host view its
// screen-reader props (src/ui/a11y.ts).

import { installAccessibility, MotionBackdropHost, MotionKit, MotionRevealHost, MotionTextHost, MotionViewHost, type MotionBackdrop, type MotionReveal, type MotionText, type MotionView } from 'app-motionkit'
import { setReducedMotion, setReducedTransparency } from '../settings'

export { MotionBackdropHost, MotionRevealHost, MotionTextHost, MotionViewHost }
export { focusModal, restoreFocus } from 'app-motionkit'
export type { MotionBackdrop, MotionReveal, MotionText, MotionView }
export type { FrameStats } from 'app-motionkit'

installAccessibility()

/** System motion settings and the motion lab's tools. */
export const motionKit = new MotionKit()

setReducedMotion(motionKit.isReduceMotionEnabled())
motionKit.setReduceMotionListener((enabled) => setReducedMotion(enabled))

// Reduce Transparency (iOS): the material goes solid. Guarded for a binary built before MotionKit reported it.
if (typeof (motionKit as Partial<MotionKit>).isReduceTransparencyEnabled === 'function') {
  setReducedTransparency(motionKit.isReduceTransparencyEnabled())
  motionKit.setReduceTransparencyListener((enabled) => setReducedTransparency(enabled))
}
