// "The phone lies flat and still" (MotionKit, Core Motion's gravity vector), for the transcript's table size
// (DESIGN-SYSTEM section 2). One native listener for the app, started while any screen subscribes.

import { useSyncExternalStore } from 'react'
import { motionKit } from './native'

const listeners = new Set<() => void>()
let flat = false

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) {
    flat = motionKit.isLyingFlat()
    motionKit.setLyingFlatListener((value) => {
      flat = value
      for (const l of [...listeners]) l()
    })
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) motionKit.setLyingFlatListener(undefined)
  }
}

/** True while the phone lies flat, face up and still (with hysteresis; always false on the simulator). */
export function useLyingFlat(): boolean {
  return useSyncExternalStore(subscribe, () => flat)
}
