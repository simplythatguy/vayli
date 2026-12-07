// Press feedback (DESIGN-SYSTEM.md section 9, docs/MOTION.md "Press"): two cues on every pressable
// control, a scale to 0.97 and a 10% state layer, applied directly to the native view so a press never
// re-renders React. Both arrive in 90 ms and leave over 280 ms: the control answers the finger at once
// and settles back without hurry. Under Reduce Motion the state layer still fades; the scale is dropped.
//
// Two recognizer setups, because NitroUI 0.4.0 recognizers never run simultaneously and a tap reports
// no touch location:
// - 'hold' (default; bars, sheets, fixed controls): one LongPressGestureRecognizer with
//   minimumPressDuration 0, the pattern from the NitroUI animation guide. Pressed on touch-down, the
//   action runs on release, nothing on cancel. A long press (0.5 s) can run a second action.
// - 'tap' (rows inside a scroll view): a TapGestureRecognizer, so a drag that starts on a row still
//   scrolls. The pressed state shows briefly when the tap lands.

import { useLayoutEffect, useMemo, useRef } from 'react'
import {
  AnimationCurve,
  GestureRecognizerState,
  LongPressGestureRecognizer,
  TapGestureRecognizer,
  type ViewSpec,
} from 'nitro-ui-renderer'
import { press as pressToken } from '../theme/tokens'
import { transparent, withAlpha } from './color'
import { pressedFill } from './math'
import { isReducedMotion } from './settings'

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

/** The resting fill. "No fill" is the pressed colour at alpha 0, so the fade never passes through grey. */
function restFill(options: PressOptions): number {
  if (options.rest === undefined || options.rest === transparent) {
    return withAlpha(pressedFill(options.rest, options.lightFill === true), 0)
  }
  return options.rest
}

function settle(view: ViewSpec, duration: number, fill: number, scale: number | undefined): void {
  view
    .animate(duration, AnimationCurve.EaseOut, () => {
      view.setBackgroundColor(fill)
      if (scale !== undefined) view.setScale(scale, scale, 1)
    })
    .startAnimation()
}

export function pressIn(view: ViewSpec, options: PressOptions): void {
  const scale = options.scale !== false && !isReducedMotion() ? pressToken.scale : undefined
  settle(view, pressToken.in.duration, pressedFill(options.rest, options.lightFill === true), scale)
}

export function pressOut(view: ViewSpec, options: PressOptions): void {
  const scale = options.scale !== false && !isReducedMotion() ? 1 : undefined
  settle(view, pressToken.out.duration, restFill(options), scale)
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
        setTimeout(() => pressOut(view, latest.current), pressToken.in.duration * 1000)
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
    scale: options.scale === false ? 1 : pressToken.scale,
  }
}
