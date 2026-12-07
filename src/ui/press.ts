// Press feedback (DESIGN-SYSTEM.md section 9): two cues on every pressable control, scale to 0.96 and a
// 10% state layer, applied directly to the native view so a press never re-renders React.
//
// Two recognizer setups, because NitroUI 0.4.0 recognizers never run simultaneously and a tap reports
// no touch location:
// - 'hold' (default; bars, sheets, fixed controls): one LongPressGestureRecognizer with
//   minimumPressDuration 0, the pattern from the NitroUI animation guide. Pressed on touch-down, the
//   action runs on release, nothing on cancel. A long press (0.5 s) can run a second action.
// - 'tap' (rows inside a scroll view): a TapGestureRecognizer, so a drag that starts on a row still
//   scrolls. The pressed state flashes for the press duration when the tap lands.

import { useLayoutEffect, useMemo, useRef } from 'react'
import {
  GestureRecognizerState,
  LongPressGestureRecognizer,
  TapGestureRecognizer,
  type ViewSpec,
} from 'nitro-ui-renderer'
import { motion } from '../theme/tokens'
import { transparent } from './color'
import { pressedFill } from './math'
import { animateCurve } from './motion'

const LONG_PRESS_MS = 500

export type PressRecognizer = TapGestureRecognizer | LongPressGestureRecognizer

export interface PressOptions {
  readonly onPress?: () => void
  readonly onLongPress?: () => void
  readonly disabled?: boolean
  /** The view's resting fill, restored on release. Omit for no fill. */
  readonly rest?: number
  /** The resting fill is light (white primary, destructive pill): darken with black instead of white. */
  readonly lightFill?: boolean
  /** Scale to 0.96 while pressed. Default true. The state layer always shows. */
  readonly scale?: boolean
  readonly mode?: 'hold' | 'tap'
}

export function pressIn(view: ViewSpec, options: PressOptions): void {
  view.setBackgroundColor(pressedFill(options.rest, options.lightFill === true))
  if (options.scale !== false) {
    animateCurve(view, motion.press, () => view.setScale(motion.pressScale, motion.pressScale, 1))
  }
}

export function pressOut(view: ViewSpec, options: PressOptions): void {
  view.setBackgroundColor(options.rest === undefined || options.rest === transparent ? undefined : options.rest)
  if (options.scale !== false) {
    animateCurve(view, motion.press, () => view.setScale(1, 1, 1))
  }
}

/**
 * Gesture recognizers that give a view press feedback and run `onPress` / `onLongPress`.
 * The recognizers are created once; the latest options are read when a gesture fires.
 */
export function usePress(options: PressOptions): PressRecognizer[] {
  const latest = useRef(options)
  latest.current = options
  const mode = options.mode ?? 'hold'

  const recognizers = useMemo<PressRecognizer[]>(() => {
    if (mode === 'tap') {
      const tap = new TapGestureRecognizer()
      tap.onTap = (_, view) => {
        const o = latest.current
        if (o.disabled === true) return
        pressIn(view, o)
        setTimeout(() => pressOut(view, latest.current), motion.press.duration * 1000)
        o.onPress?.()
      }
      const long = new LongPressGestureRecognizer()
      long.minimumPressDuration = LONG_PRESS_MS / 1000
      long.onLongPress = (recognizer, view) => {
        const o = latest.current
        if (o.disabled === true || o.onLongPress === undefined) return
        if (recognizer.state === GestureRecognizerState.Began) {
          pressIn(view, o)
          o.onLongPress()
        } else if (recognizer.state === GestureRecognizerState.Ended || recognizer.state === GestureRecognizerState.Cancelled) {
          pressOut(view, o)
        }
      }
      return [tap, long]
    }

    const hold = new LongPressGestureRecognizer()
    hold.minimumPressDuration = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let consumed = false
    hold.onLongPress = (recognizer, view) => {
      const o = latest.current
      switch (recognizer.state) {
        case GestureRecognizerState.Began:
          if (o.disabled === true) return
          consumed = false
          pressIn(view, o)
          if (o.onLongPress !== undefined) {
            timer = setTimeout(() => {
              timer = undefined
              consumed = true
              latest.current.onLongPress?.()
            }, LONG_PRESS_MS)
          }
          return
        case GestureRecognizerState.Ended:
          if (timer !== undefined) clearTimeout(timer)
          timer = undefined
          if (o.disabled === true) return
          pressOut(view, o)
          if (!consumed) o.onPress?.()
          return
        case GestureRecognizerState.Cancelled:
        case GestureRecognizerState.Failed:
          if (timer !== undefined) clearTimeout(timer)
          timer = undefined
          pressOut(view, o)
          return
        default:
          return
      }
    }
    return [hold]
  }, [mode])

  const disabled = options.disabled === true
  useLayoutEffect(() => {
    for (const r of recognizers) r.isEnabled = !disabled
  }, [recognizers, disabled])

  return recognizers
}

/** Static pressed visuals for the Gallery ("pressed where forceable"). */
export function forcedPressStyle(options: PressOptions): { background: number; scale: number } {
  return {
    background: pressedFill(options.rest, options.lightFill === true),
    scale: options.scale === false ? 1 : motion.pressScale,
  }
}
