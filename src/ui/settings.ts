// System display settings the kit reads from one place. NitroUI 0.4.0 does not report Reduce Motion
// (DESIGN-SYSTEM.md section 3); a native module will call `setReducedMotion` when it lands.
// Motion helpers read the value at the moment they animate, so no component re-renders when it changes.

import { useSyncExternalStore } from 'react'

let reducedMotion = false
const listeners = new Set<() => void>()

export function isReducedMotion(): boolean {
  return reducedMotion
}

export function setReducedMotion(value: boolean): void {
  if (value === reducedMotion) return
  reducedMotion = value
  for (const listener of listeners) listener()
}

export function subscribeReducedMotion(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** For the few views whose layout differs under Reduce Motion. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, isReducedMotion, isReducedMotion)
}
