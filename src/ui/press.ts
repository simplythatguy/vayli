// Press feedback (DESIGN-SYSTEM.md section 9, docs/MOTION.md "Press"): a 10% state layer on every pressable
// control, applied directly to the native view so a press never re-renders React. It arrives in 90 ms and
// leaves over 280 ms. Nothing scales (owner, 2026-12-07: "weird powerpoint zoom effect"); `scale` is accepted
// for callers and ignored.
//
// Two recognizer setups, because NitroUI 0.4.0 recognizers never run simultaneously and a tap reports
// no touch location:
// - 'hold' (default; bars, sheets, fixed controls): one LongPressGestureRecognizer with
//   minimumPressDuration 0, the pattern from the NitroUI animation guide. Pressed on touch-down, the
//   action runs on release, nothing on cancel. A long press (0.5 s) can run a second action.
// - 'tap' (rows inside a scroll view): a TapGestureRecognizer, so a drag that starts on a row still
//   scrolls. The pressed state shows briefly when the tap lands. A 0.5 s LongPressGestureRecognizer joins it only
//   when there is an `onLongPress`: Android marks any view with a timed long-press recognizer long-clickable, and
//   TalkBack then offers "double-tap and hold to long press" (patches/nitro-ui-renderer: a duration-0 one is a press).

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

const LONG_PRESS_MS = 500

export type PressRecognizer = TapGestureRecognizer | LongPressGestureRecognizer

export interface PressOptions {
  readonly onPress?: () => void
  readonly onLongPress?: () => void
  readonly disabled?: boolean
  /** The view's resting fill, restored on release. Omit for no fill. */
  readonly rest?: number
  /** The resting fill is the primary (or the destructive pill): the layer is `onPrimary` at 10%, not `ink`. */
  readonly lightFill?: boolean
  /** Ignored: presses never scale. Kept so existing callers compile. */
  readonly scale?: boolean
  readonly mode?: 'hold' | 'tap'
  /**
   * The view that shows the pressed layer, when it is not the whole hit area (13.3: a 48 circle in a 56 hit area,
   * a 44 circle on a sound glyph, a 40-tall capsule in a 48 hit area). Defaults to the view with the recognizers.
   */
  readonly layer?: { readonly current: unknown }
}

/** Where the pressed layer goes: the `layer` view when there is one, else the view that was touched. */
function layerOf(options: PressOptions, view: ViewSpec): ViewSpec {
  const layer = options.layer?.current as ViewSpec | null | undefined
  return layer != null && typeof layer.setBackgroundColor === 'function' ? layer : view
}

/** The resting fill. "No fill" is the pressed colour at alpha 0, so the fade never passes through grey. */
function restFill(options: PressOptions): number {
  if (options.rest === undefined || options.rest === transparent) {
    return withAlpha(pressedFill(options.rest, options.lightFill === true), 0)
  }
  return options.rest
}

function settle(view: ViewSpec, duration: number, fill: number): void {
  view
    .animate(duration, AnimationCurve.EaseOut, () => {
      view.setBackgroundColor(fill)
    })
    .startAnimation()
}

export function pressIn(view: ViewSpec, options: PressOptions): void {
  settle(view, pressToken.in.duration, pressedFill(options.rest, options.lightFill === true))
}

export function pressOut(view: ViewSpec, options: PressOptions): void {
  settle(view, pressToken.out.duration, restFill(options))
}

/**
 * Gesture recognizers that give a view press feedback and run `onPress` / `onLongPress`.
 * The recognizers are created once; the latest options are read when a gesture fires.
 */
export function usePress(options: PressOptions): PressRecognizer[] {
  const latest = useRef(options)
  latest.current = options
  const mode = options.mode ?? 'hold'
  const holds = mode === 'tap' && options.onLongPress !== undefined

  const recognizers = useMemo<PressRecognizer[]>(() => {
    if (mode === 'tap') {
      const tap = new TapGestureRecognizer()
      tap.onTap = (_, view) => {
        const o = latest.current
        if (o.disabled === true) return
        pressIn(layerOf(o, view), o)
        setTimeout(() => pressOut(layerOf(latest.current, view), latest.current), pressToken.in.duration * 1000)
        o.onPress?.()
      }
      if (!holds) return [tap]
      const long = new LongPressGestureRecognizer()
      long.minimumPressDuration = LONG_PRESS_MS / 1000
      long.onLongPress = (recognizer, view) => {
        const o = latest.current
        if (o.disabled === true || o.onLongPress === undefined) return
        if (recognizer.state === GestureRecognizerState.Began) {
          pressIn(layerOf(o, view), o)
          o.onLongPress()
        } else if (recognizer.state === GestureRecognizerState.Ended || recognizer.state === GestureRecognizerState.Cancelled) {
          pressOut(layerOf(o, view), o)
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
          pressIn(layerOf(o, view), o)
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
          pressOut(layerOf(o, view), o)
          if (!consumed) o.onPress?.()
          return
        case GestureRecognizerState.Cancelled:
        case GestureRecognizerState.Failed:
          if (timer !== undefined) clearTimeout(timer)
          timer = undefined
          pressOut(layerOf(o, view), o)
          return
        default:
          return
      }
    }
    return [hold]
  }, [mode, holds])

  const disabled = options.disabled === true
  useLayoutEffect(() => {
    for (const r of recognizers) r.isEnabled = !disabled
  }, [recognizers, disabled])

  return recognizers
}

/** Static pressed visuals for the Gallery ("pressed where forceable"). */
export function forcedPressStyle(options: PressOptions): { background: number; scale: number } {
  return { background: pressedFill(options.rest, options.lightFill === true), scale: 1 }
}
