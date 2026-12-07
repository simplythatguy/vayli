import { DemoLiveEngine } from './demoEngine'
import { NativeLiveEngine } from './nativeEngine'
import type { LiveEngine } from './types'

/** The native engine when an API key is set, otherwise the scripted demo ("demo" state). */
export function createLiveEngine(apiKey: string | undefined): LiveEngine {
  if (apiKey === undefined || apiKey.trim() === '') return new DemoLiveEngine()
  return new NativeLiveEngine()
}
