// Hooks that run motion when a value changes after the first render. They act in a layout effect: after
// React has committed the new value and before the frame is drawn, so a cross-fade captures the old look.

import { useLayoutEffect, useRef, useState } from 'react'
import type { Label } from 'nitro-ui-renderer/hybrids'
import { isReducedMotion } from '../settings'
import { countAt, stepOf, type StepRef } from './timing'

/** Runs `effect(previous)` when `value` changes, never on the first render. */
export function useChange<T>(value: T, effect: (previous: T) => void): void {
  const previous = useRef(value)
  const latest = useRef(effect)
  latest.current = effect
  useLayoutEffect(() => {
    if (Object.is(previous.current, value)) return
    const before = previous.current
    previous.current = value
    latest.current(before)
  }, [value])
}

/** True once the component has rendered before (for "animate only changes, never the first look"). */
export function useMounted(): { readonly current: boolean } {
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
  }, [])
  return mounted
}

/**
 * Keeps something mounted while it leaves. Returns whether to render it. `leaveMs` is how long the exit
 * runs; the caller starts the exit in its own layout effect when `visible` turns false.
 */
export function usePresence(visible: boolean, leaveMs: number): boolean {
  const [mounted, setMounted] = useState(visible)
  if (visible && !mounted) setMounted(true)
  useLayoutEffect(() => {
    if (visible || !mounted) return
    const id = setTimeout(() => setMounted(false), leaveMs)
    return () => clearTimeout(id)
  }, [visible, mounted, leaveMs])
  return mounted
}

/**
 * Counts a number up on a `Text` (whose ref is the native label) from `from` to `value` on the step's
 * curve, writing the label's text directly each frame: React renders once, with the final value.
 * Under Reduce Motion the final value shows at once.
 */
export function useCountUp(
  label: { readonly current: Label | null },
  value: number,
  options: { readonly from?: number; readonly step?: StepRef; readonly delayMs?: number; readonly format?: (n: number) => string } = {},
): void {
  const { from = 0, step = 'count', delayMs = 0, format = String } = options
  const formatRef = useRef(format)
  formatRef.current = format
  useLayoutEffect(() => {
    const view = label.current
    if (view === null || isReducedMotion() || value === from) return
    const s = stepOf(step)
    const total = s.duration * 1000
    view.text = formatRef.current(from)
    let frame = 0
    let start = 0
    const tick = (now: number) => {
      if (start === 0) start = now + delayMs
      const x = Math.max(0, now - start) / total
      view.text = formatRef.current(countAt(from, value, Math.min(1, x), s.ease))
      if (x < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      view.text = formatRef.current(value)
    }
  }, [label, value, from, step, delayMs])
}
