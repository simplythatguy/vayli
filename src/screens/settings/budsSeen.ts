// Whether two AirPods have ever been in use with Ting (DESIGN-SYSTEM 14.8): "Your ear" and the output
// choice have nothing to decide with one AirPod or none, so Settings shows them only once two have been
// seen. Learned from the engine's route events and kept on the phone. Pure apart from its storage.

import type { AudioRouteInfo, OutputMode } from '../../live/types'

/** Plain synchronous string storage (nitro-mmkv, or a Map in tests). */
export interface FlagStorage {
  getString(key: string): string | undefined
  set(key: string, value: string): void
}

export interface BudsSeen {
  /** Two AirPods have been in use at least once. */
  twoSeen(): boolean
  /** Looks at a route the engine reported; remembers when it shows two buds in use. */
  note(route: AudioRouteInfo): void
}

const KEY = 'twoBudsSeen'

/** True when a route can only be two AirPods in the ears. */
export function showsTwoBuds(route: AudioRouteInfo): boolean {
  if (route.budsInEar === 'two') return true
  // The split plays one language per bud: only possible with both in.
  return route.activeMode === 'splitEars' && route.output === 'airpods' && route.warning === 'none'
}

/** The ear settings matter once two buds were seen, or while the owner has chosen a mode by hand. */
export function earSettingsShown(seen: boolean, outputMode: OutputMode): boolean {
  return seen || outputMode !== 'auto'
}

export function createBudsSeen(storage: FlagStorage): BudsSeen {
  let seen = storage.getString(KEY) === '1'
  return {
    twoSeen: () => seen,
    note: (route) => {
      if (seen || !showsTwoBuds(route)) return
      seen = true
      storage.set(KEY, '1')
    },
  }
}
