// Depth: what sits behind a sheet or menu recedes. It defocuses (blur) and fades toward the page colour (black in
// dark, white in light) instead of disappearing under a flat scrim, so the owner still sees where they are, further
// away, and a white page never turns into grey fog.
// iOS blurs the backdrop; Android and Reduce Motion dim only.

import { memo, useLayoutEffect, useRef } from 'react'
import type { ViewProps } from 'nitro-ui-renderer'
import { useColors } from '../../theme/scheme'
import { a11yProps } from '../a11y'
import { isReducedMotion } from '../settings'
import { setDepth } from './animate'
import { MotionBackdropHost, type MotionBackdrop } from './native'
import { stepOf, timingOf, type StepRef } from './timing'

export interface DepthProps {
  /** Receded (true) or at rest (false). Mount it with `deep` true to recede from rest. */
  readonly deep: boolean
  /** `depth` (sheet) or `menuDepth`. Its look gives blur and dim (the look's opacity is the dim). */
  readonly step?: StepRef
  /** Step used when returning to rest. Default: the same step. */
  readonly leaveStep?: StepRef
  readonly gestureRecognizers?: ViewProps['gestureRecognizers']
}

const FILL = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 } as const

export const Depth = memo(function Depth({ deep, step = 'depth', leaveStep, gestureRecognizers }: DepthProps) {
  const ref = useRef<MotionBackdrop | null>(null)
  const c = useColors()
  useLayoutEffect(() => {
    const s = stepOf(deep ? step : (leaveStep ?? step))
    const reduced = isReducedMotion()
    const blur = deep && !reduced ? (stepOf(step).look.blur ?? 0) : 0
    const dim = deep ? (stepOf(step).look.opacity ?? 0) : 0
    const timing = timingOf(reduced ? { ...s, duration: Math.min(s.duration, 0.2), ease: 'settle' } : s)
    setDepth(ref.current, blur, dim, timing)
  }, [deep, step, leaveStep])
  return <MotionBackdropHost ref={ref} dimColor={c.page} layout={FILL} gestureRecognizers={gestureRecognizers} {...a11yProps({ hidden: true })} />
})
