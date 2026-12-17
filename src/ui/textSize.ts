// The system text size for everything outside the transcript (docs/ui-kit.md, "Text size"). The transcript has its own
// rule and cap (`TRANSCRIPT_SCALE`, src/ui/transcript/layout.ts); every other label follows the phone's setting up to
// `UI_TEXT_SCALE.max`, the largest size at which no screen clips or overlaps on an iPhone 14 (rows grow, text wraps).
//
// One value, set by App from the platform's listener. The kit's `Text` reads it through `useUiTextScale`, a store
// subscription, so a change re-renders every label in place, memoised ones included: the React Compiler cannot see a
// module value read inside a component, but it does see a hook's result. Inside `TranscriptScope` the kit's `Text`
// leaves sizes alone (the transcript passes sizes it already scaled).

import { createContext, useSyncExternalStore } from 'react'

export const UI_TEXT_SCALE = { min: 0.82, max: 1.7 } as const

let scale = 1
const listeners = new Set<() => void>()

/** Sets the scale from the system's (Dynamic Type on iOS, font scale on Android), within `UI_TEXT_SCALE`. */
export function setUiTextScale(system: number): void {
  const next = Math.min(UI_TEXT_SCALE.max, Math.max(UI_TEXT_SCALE.min, Number.isFinite(system) ? system : 1))
  if (next === scale) return
  scale = next
  for (const listener of [...listeners]) listener()
}

export function uiTextScale(): number {
  return scale
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The text scale for labels outside the transcript; re-renders the caller when it changes. */
export function useUiTextScale(): number {
  return useSyncExternalStore(subscribe, uiTextScale, uiTextScale)
}

/** A length that holds text (a fixed value width, a row's floor) at the current scale. */
export function scaled(points: number, by: number): number {
  return by === 1 ? points : Math.round(points * by)
}

/** True inside a transcript turn: its sizes are already scaled by the transcript's own rule. */
export const TranscriptScope = createContext(false)
