// The active appearance (docs/design/light-appearance.md). Ting follows the phone's Light / Dark / Automatic setting
// and never forces one.
//
// One JavaScript value, fed by one native listener (`followSystemAppearance`, called once by App.tsx). Components
// read colours through `useColors()`: its snapshot is a plain variable read (no native call per render), and it
// changes only when the appearance does, so in normal use it never re-renders anything. On a flip every subscribed
// component re-renders once, memoised ones included (a store subscription bypasses `memo`), and takes the new
// scheme's numbers. Nothing colour-dependent is computed at module load: layout code speaks in roles
// (`ColorRole`) and components resolve them with the colours they were rendered with.
//
// This file imports nothing native, so unit tests drive it with `setScheme`.

import { useSyncExternalStore } from 'react'
import { colors, material, type ColorRole, type Colors, type MaterialTokens, type Scheme } from './tokens'

export type { ColorRole, Colors, MaterialTokens, Scheme }

let current: Scheme = 'dark'
const listeners = new Set<() => void>()

/** The appearance the app is drawn in now. */
export function currentScheme(): Scheme {
  return current
}

/** The roles of an appearance (for code outside React that is handed a scheme). */
export function colorsOf(scheme: Scheme): Colors {
  return colors[scheme]
}

/** Sets the appearance: the native listener calls this, and tests do. */
export function setScheme(scheme: Scheme): void {
  if (scheme === current) return
  current = scheme
  for (const listener of [...listeners]) listener()
}

export function subscribeScheme(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The active appearance; re-renders the caller only when it changes. */
export function useScheme(): Scheme {
  return useSyncExternalStore(subscribeScheme, currentScheme, currentScheme)
}

/** The active appearance's colour roles. The object's identity changes only on a flip. */
export function useColors(): Colors {
  return colors[useScheme()]
}

/** The active appearance's material (tints, alphas, blur, edge). */
export function useMaterial(): MaterialTokens {
  return material[useScheme()]
}

export interface AppearanceSource {
  getColorScheme(): 'light' | 'dark'
  addOnColorSchemeChangedListener(listener: (scheme: 'light' | 'dark') => void): { remove(): void }
}

/** How long a reported appearance must hold before the app follows it (ms). */
export const APPEARANCE_SETTLE_MS = 250

/**
 * Follows the system appearance: reads it now (when the first window exists) and on every change. `beforeChange`
 * runs synchronously before any component re-renders, which is where the window cross-fade snapshots the old
 * colours. Returns `read`, to call again once the first window exists if it did not yet.
 *
 * A reported change is followed only if it still holds `APPEARANCE_SETTLE_MS` later: at launch the system can report
 * light for a moment and then dark (and it flips traits while it snapshots the app for the app switcher), and following
 * that drew a white cross-fade and a cut back to black before Live appeared (`after3-launch-dark` before this rule).
 */
export function followSystemAppearance(
  source: AppearanceSource,
  beforeChange?: (next: Scheme) => void,
  clock: { later(fn: () => void, ms: number): () => void } = { later: (fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t) } },
): { read(): void; stop(): void } {
  const read = () => {
    try {
      setScheme(source.getColorScheme())
    } catch {
      // iOS: before the first window exists. App calls `read` again in its first layout effect, before any paint.
    }
  }
  read()
  let cancel: (() => void) | undefined
  const subscription = source.addOnColorSchemeChangedListener(() => {
    cancel?.()
    cancel = clock.later(() => {
      cancel = undefined
      let next: Scheme
      try {
        next = source.getColorScheme()
      } catch {
        return
      }
      if (next === current) return
      beforeChange?.(next)
      setScheme(next)
    }, APPEARANCE_SETTLE_MS)
  })
  return {
    read,
    stop: () => {
      cancel?.()
      subscription.remove()
    },
  }
}
