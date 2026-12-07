// Spinner (13.18), redrawn for Ting's motion language (docs/MOTION.md, "Waiting"): nothing spins. Three
// dots in the spinner's box carry a wave of light, the same signal the listen control shows while it
// connects. It appears only after 200 ms of waiting; its space is reserved from the start so nothing
// shifts when it shows. The props are unchanged: `size` is the box, `stroke` the dot diameter.

import { memo, useEffect, useState } from 'react'
import { View } from 'nitro-ui-renderer'
import { useColors } from '../theme/scheme'
import { a11yProps, type A11y } from './a11y'
import { WaveDots } from './motion/WaveDots'

export interface SpinnerProps {
  readonly color?: number
  /** Box size, pt. Default 20. */
  readonly size?: number
  /** Dot diameter, pt. Default 2.5 (drawn at 4: the smallest dot that reads on the page). */
  readonly stroke?: number
  /** Wait before showing, ms. Default 200 (CB wait-time ladder). */
  readonly delayMs?: number
  readonly a11y?: A11y
}

export const Spinner = memo(function Spinner({ color: colorProp, size = 20, stroke = 2.5, delayMs = 200, a11y }: SpinnerProps) {
  const c = useColors()
  const color = colorProp ?? c.ink
  const [shown, setShown] = useState(delayMs <= 0)

  useEffect(() => {
    if (shown) return
    const id = setTimeout(() => setShown(true), delayMs)
    return () => clearTimeout(id)
  }, [shown, delayMs])

  const dot = Math.max(4, stroke)
  return (
    <View
      layout={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
      style={{ opacity: shown ? 1 : 0 }}
      {...a11yProps(a11y ?? { role: 'progress', label: 'Loading', state: { busy: true } })}
    >
      {shown ? <WaveDots color={color} count={3} dot={dot} gap={Math.max(2, (size - 3 * dot) / 2)} /> : null}
    </View>
  )
})
