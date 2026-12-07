// How many AirPods the owner wears, remembered per pair (round 1 review, APP 4). iOS never says whether one or two
// buds are in (docs/live-engine.md §4), so `auto` guesses and Live offers a one-tap correction. Without memory the
// guess comes back every time the AirPods connect, and with one bud (the owner's case) nothing ever clears it.
// Remembered: a tap on "both are in" (two), and a guess kept through a conversation without correction (one).
import type { AudioRouteInfo, OutputMode } from '../live/types'

export type BudCount = 'one' | 'two'

/** Finished turns heard on a guessed route without a correction before the guess counts as right. */
export const GUESS_ACCEPTED_AFTER_TURNS = 2

/** The earbuds' own name on a route ("AirPods Pro + Speaker" → "AirPods Pro"); undefined without earbuds. */
export function budsDevice(route: Pick<AudioRouteInfo, 'output' | 'outputName'>): string | undefined {
  if (route.output !== 'airpods' && route.output !== 'bluetooth') return undefined
  const name = route.outputName.split(' + ')[0]?.trim() ?? ''
  return name === '' ? route.output : name
}

/** The mode that plays a remembered count. */
export function modeFor(count: BudCount): OutputMode {
  return count === 'two' ? 'splitEars' : 'earsAndSpeaker'
}

/** Plain synchronous storage (MMKV in the app, a Map in tests). */
export interface BudsStorage {
  getString(key: string): string | undefined
  set(key: string, value: string): void
}

export interface BudsMemory {
  count(device: string): BudCount | undefined
  remember(device: string, count: BudCount): void
  /** Motion access is asked for once, ever (the engine never prompts by itself). */
  motionAsked(): boolean
  markMotionAsked(): void
}

const COUNTS = 'budCounts'
const MOTION = 'motionAsked'

export function createBudsMemory(storage: BudsStorage): BudsMemory {
  let counts: Record<string, BudCount> = {}
  try {
    const parsed: unknown = JSON.parse(storage.getString(COUNTS) ?? '{}')
    if (parsed !== null && typeof parsed === 'object') {
      for (const [device, count] of Object.entries(parsed as Record<string, unknown>)) {
        if (count === 'one' || count === 'two') counts[device] = count
      }
    }
  } catch {
    counts = {}
  }
  let asked = storage.getString(MOTION) === '1'
  return {
    count: (device) => counts[device],
    remember: (device, count) => {
      if (counts[device] === count) return
      counts = { ...counts, [device]: count }
      storage.set(COUNTS, JSON.stringify(counts))
    },
    motionAsked: () => asked,
    markMotionAsked: () => {
      asked = true
      storage.set(MOTION, '1')
    },
  }
}

export function createMemoryBudsStorage(): BudsStorage & { readonly map: Map<string, string> } {
  const map = new Map<string, string>()
  return { map, getString: (key) => map.get(key), set: (key, value) => void map.set(key, value) }
}
