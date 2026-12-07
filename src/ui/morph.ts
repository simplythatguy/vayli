// Animate a view between two looks that React already applied. React commits the final values; this
// hook, in the same layout pass (before the frame is drawn), puts the previous values back and animates
// to the new ones. Used for the save pill (13.2), the listen control (13.5) and the switch track.

import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { ViewSpec } from 'nitro-ui-renderer'
import { animateEffect, animateSpatial, type SpringToken } from './motion'

export interface Look {
  readonly radius: number
  /** 0xRRGGBBAA; use alpha 0 for "no fill". */
  readonly fill: number
}

export function useMorph(view: RefObject<ViewSpec | null>, look: Look, shape: SpringToken, effect: SpringToken): void {
  const previous = useRef<Look | null>(null)
  useLayoutEffect(() => {
    const v = view.current
    const before = previous.current
    previous.current = look
    if (v === null || before === null) return
    if (before.radius !== look.radius) {
      v.cornerRadius = before.radius
      animateSpatial(v, shape, () => {
        v.cornerRadius = look.radius
      })
    }
    if (before.fill !== look.fill) {
      v.setBackgroundColor(before.fill)
      animateEffect(v, effect, () => v.setBackgroundColor(look.fill))
    }
  }, [view, look.radius, look.fill, shape, effect])
}
