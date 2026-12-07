// What Learn, Phrases and Search read from the app: the learning core, speech, the clock and speaker
// names. The app services are the default; development fixtures (../fixtures.ts) provide an in-memory
// core instead, so every state can be forced for screenshots without touching the owner's data.
// This is the only file in these areas that imports the app services.

import { createContext, useContext } from 'react'
import { core, settings, speech, type Speech } from '../../../app/services'
import type { LearningCore } from '../../../core'
import { speakerLabel } from './when'

export interface ScreenDeps {
  readonly core: LearningCore
  readonly speech: Speech
  readonly now: () => number
  /** Display name for an engine speaker id ("S1" → "Lin"). */
  readonly speakerName: (id: string) => string
}

export const appDeps: ScreenDeps = {
  core,
  speech,
  now: () => Date.now(),
  speakerName: (id) => speakerLabel(id, settings.get().speakerNames),
}

const DepsContext = createContext<ScreenDeps>(appDeps)

export const DepsProvider = DepsContext.Provider

export function useDeps(): ScreenDeps {
  return useContext(DepsContext)
}
