// Switch (13.12): track 52 × 32, fully round, 2 outline. Off: transparent track, `outline` edge, a 16
// `outline` handle on the left. On: `primary` track, a 24 `onPrimary` handle on the right. Pressed: handle 28.
// Hit area 52 × 48. The row's title is its name. Handle moves and grows with `fastSpatial`.
// The handle is one 28 pt circle scaled to 16 / 24 / 28, so it stays round while it grows.

import { memo, useLayoutEffect, useMemo, useRef } from 'react'
import { GestureRecognizerState, LongPressGestureRecognizer, View, type ViewRef } from 'nitro-ui-renderer'
import { motion, size } from '../theme/tokens'
import { colorsOf, currentScheme, useColors } from '../theme/scheme'
import { a11yProps } from './a11y'
import { transparent } from './color'
import { haptic } from './haptics'
import { switchHandle } from './math'
import { useMorph } from './morph'
import { animateSpatial } from './motion'

export interface SwitchProps {
  readonly value: boolean
  readonly onChange: (value: boolean) => void
  /** Spoken name; normally the row's title. */
  readonly label: string
  readonly disabled?: boolean
  readonly forcePressed?: boolean
}

const BASE = size.switchHandle.pressed
const { width: TRACK_W, height: TRACK_H, outline: EDGE } = size.switchTrack

function handleTransform(on: boolean, pressed: boolean): { x: number; scale: number } {
  const h = switchHandle(on, pressed, colorsOf(currentScheme()))
  // The handle view sits inside the border box; translate its centre to the track position.
  return { x: h.centerX - EDGE - BASE / 2, scale: h.diameter / BASE }
}

export const Switch = memo(function Switch({ value, onChange, label, disabled = false, forcePressed = false }: SwitchProps) {
  const c = useColors()
  const track = useRef<ViewRef | null>(null)
  const handle = useRef<ViewRef | null>(null)
  const latest = useRef({ value, onChange, disabled })
  latest.current = { value, onChange, disabled }

  useMorph(track, { radius: TRACK_H / 2, fill: value ? c.primary : transparent }, motion.fastSpatial, motion.fastEffects)

  const previous = useRef(value)
  useLayoutEffect(() => {
    const h = handle.current
    if (h === null || previous.current === value) return
    const from = handleTransform(previous.current, false)
    const to = handleTransform(value, false)
    previous.current = value
    h.setTranslation(from.x, 0, 0)
    h.setScale(from.scale, from.scale, 1)
    animateSpatial(h, motion.fastSpatial, () => {
      h.setTranslation(to.x, 0, 0)
      h.setScale(to.scale, to.scale, 1)
    })
  }, [value])

  const press = useMemo(() => {
    const r = new LongPressGestureRecognizer()
    r.minimumPressDuration = 0
    r.onLongPress = (recognizer) => {
      const h = handle.current
      const { value: on, onChange: change, disabled: off } = latest.current
      if (off || h === null) return
      if (recognizer.state === GestureRecognizerState.Began) {
        const t = handleTransform(on, true)
        animateSpatial(h, motion.fastSpatial, () => h.setScale(t.scale, t.scale, 1))
      } else if (recognizer.state === GestureRecognizerState.Ended) {
        haptic('selection')
        change(!on)
      } else if (recognizer.state === GestureRecognizerState.Cancelled || recognizer.state === GestureRecognizerState.Failed) {
        const t = handleTransform(on, false)
        animateSpatial(h, motion.fastSpatial, () => h.setScale(t.scale, t.scale, 1))
      }
    }
    return r
  }, [])

  const t = handleTransform(value, forcePressed)
  const h = switchHandle(value, forcePressed, c)
  return (
    <View
      gestureRecognizers={[press]}
      layout={{ width: TRACK_W, height: size.minTarget, justifyContent: 'center' }}
      {...a11yProps({ label, role: 'switch', state: { checked: value, disabled } })}
    >
      <View
        ref={track}
        layout={{ width: TRACK_W, height: TRACK_H, borderWidth: EDGE, justifyContent: 'center' }}
        style={{
          background: value ? c.primary : transparent,
          borderColor: disabled ? c.track : value ? c.primary : c.outline,
          cornerRadius: TRACK_H / 2,
          opacity: disabled ? 0.38 : 1,
        }}
      >
        <View
          ref={handle}
          layout={{ position: 'absolute', left: 0, top: (TRACK_H - 2 * EDGE - BASE) / 2, width: BASE, height: BASE }}
          style={{ background: h.fill, cornerRadius: BASE / 2, translateX: t.x, scale: t.scale }}
        />
      </View>
    </View>
  )
})
