// Spinner (13.18): a 20 pt ring, 2.5 stroke, a quarter gap, one turn per 0.8 s, linear. It appears only
// after 200 ms of waiting; its space is reserved from the start so nothing shifts when it shows.
// Drawn as a bordered circle masked by three quadrants (MaskedView), rotated in 120° linear steps because
// a native animation to 360° is a no-op (same angle).

import { memo, useEffect, useRef, useState } from 'react'
import { AnimationCurve, MaskedView, View, type ViewRef } from 'nitro-ui-renderer'
import { color as tokens } from '../theme/tokens'
import { a11yProps, type A11y } from './a11y'

const TURN_S = 0.8
const STEP_DEG = 120
const STEP_S = (TURN_S * STEP_DEG) / 360

export interface SpinnerProps {
  readonly color?: number
  readonly size?: number
  readonly stroke?: number
  /** Wait before showing, ms. Default 200 (CB wait-time ladder). */
  readonly delayMs?: number
  readonly a11y?: A11y
}

export const Spinner = memo(function Spinner({
  color = tokens.ink,
  size = 20,
  stroke = 2.5,
  delayMs = 200,
  a11y,
}: SpinnerProps) {
  const rotor = useRef<ViewRef | null>(null)
  const [shown, setShown] = useState(delayMs <= 0)

  useEffect(() => {
    if (shown) return
    const id = setTimeout(() => setShown(true), delayMs)
    return () => clearTimeout(id)
  }, [shown, delayMs])

  useEffect(() => {
    const view = rotor.current
    if (!shown || view === null) return
    let angle = 0
    const step = () => {
      angle = (angle + STEP_DEG) % 360
      view.animate(STEP_S, AnimationCurve.Linear, () => view.setRotation(angle)).startAnimation()
    }
    step()
    const id = setInterval(step, STEP_S * 1000)
    return () => clearInterval(id)
  }, [shown])

  const half = size / 2
  return (
    <View
      ref={rotor}
      layout={{ width: size, height: size }}
      style={{ opacity: shown ? 1 : 0 }}
      {...a11yProps(a11y ?? { role: 'progress', label: 'Loading', state: { busy: true } })}
    >
      <MaskedView
        layout={{ width: size, height: size }}
        maskElement={
          <View layout={{ width: size, height: size }}>
            <View layout={{ position: 'absolute', left: 0, top: 0, width: half, height: half }} style={{ background: tokens.page }} />
            <View layout={{ position: 'absolute', left: 0, top: half, width: half, height: half }} style={{ background: tokens.page }} />
            <View layout={{ position: 'absolute', left: half, top: half, width: half, height: half }} style={{ background: tokens.page }} />
          </View>
        }
      >
        <View
          layout={{ width: size, height: size, borderWidth: stroke }}
          style={{ borderColor: color, cornerRadius: half }}
        />
      </MaskedView>
    </View>
  )
})
