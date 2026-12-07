// App lifecycle and the system text size (Modules/Platform AppEvents).

import { useSyncExternalStore } from 'react'
import { AppEvents, type LifecycleEvent } from 'app-platform'

export type NativeAppEvents = Pick<AppEvents, 'isActive' | 'addOnLifecycleListener' | 'getTextScale' | 'addOnTextScaleListener'>

/** The moments to write pending data: focus lost, gone to the background, or being ended. */
export const LEAVING_EVENTS: readonly LifecycleEvent[] = ['willResignActive', 'didEnterBackground', 'willTerminate']

export interface PlatformAppEvents {
  isActive(): boolean
  /** Every lifecycle event, on the main thread. On iOS the listener runs before the app can be suspended. */
  onLifecycle(listener: (event: LifecycleEvent) => void): () => void
  /** Calls `flush` whenever the app is leaving the foreground; `onReturn` when it is back. Returns unsubscribe. */
  flushWhenLeaving(flush: () => void, onReturn?: () => void): () => void
  /** Dynamic Type (iOS) or font scale (Android) as a multiplier; 1 is the default size. */
  textScale(): number
  onTextScale(listener: (scale: number) => void): () => void
}

export function createPlatformAppEvents(native: NativeAppEvents = new AppEvents()): PlatformAppEvents {
  let scale = native.getTextScale()
  const scaleListeners = new Set<(scale: number) => void>()
  native.addOnTextScaleListener((next) => {
    if (next === scale) return
    scale = next
    for (const listener of [...scaleListeners]) listener(next)
  })

  const onLifecycle = (listener: (event: LifecycleEvent) => void) => {
    const subscription = native.addOnLifecycleListener(listener)
    return () => subscription.remove()
  }

  return {
    isActive: () => native.isActive,
    onLifecycle,
    flushWhenLeaving: (flush, onReturn) =>
      onLifecycle((event) => {
        if (LEAVING_EVENTS.includes(event)) flush()
        else if (event === 'didBecomeActive') onReturn?.()
      }),
    textScale: () => scale,
    onTextScale: (listener) => {
      scaleListeners.add(listener)
      return () => {
        scaleListeners.delete(listener)
      }
    },
  }
}

/** The system text size multiplier; re-renders when the owner changes it in Settings. */
export function useTextScale(events: PlatformAppEvents): number {
  return useSyncExternalStore(events.onTextScale, events.textScale)
}
