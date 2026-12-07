// The one place the kit touches the MotionKit native module. Importing it wires the system Reduce
// Motion setting into src/ui/settings.ts, so every motion helper reads the real value.

import { MotionBackdropHost, MotionKit, MotionViewHost, type MotionBackdrop, type MotionView } from 'app-motionkit'
import { setReducedMotion } from '../settings'

export { MotionBackdropHost, MotionViewHost }
export type { MotionBackdrop, MotionView }
export type { FrameStats } from 'app-motionkit'

/** System motion settings and the motion lab's tools. */
export const motionKit = new MotionKit()

setReducedMotion(motionKit.isReduceMotionEnabled())
motionKit.setReduceMotionListener((enabled) => setReducedMotion(enabled))
