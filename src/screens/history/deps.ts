// What History and Settings read and write, gathered in one place so a dev fixture can replace all of
// it at once. In the app every field comes from `src/app/services.ts`; History's own store (titles,
// deletions) lives in a separate MMKV store, `ting-history`.

import { createContext, useContext } from 'react'
import { MMKV } from 'nitro-mmkv'
import type { CalmCore } from '../../app/calm'
import { calm, core, engine, settings, speech, voices } from '../../app/services'
import type { Voices } from '../../app/voices'
import type { SettingsStore } from '../../app/settings'
import type { Speech } from '../../app/speech'
import type { LearningCore } from '../../core'
import type { LiveEngine } from '../../live/types'
import { createBudsSeen, type BudsSeen } from '../settings/budsSeen'
import { createHistoryStore, noClipFiles, type ClipFiles, type HistoryStore } from './store'

/** The engine calls these screens use. */
export type EngineLike = Pick<LiveEngine, 'kind' | 'subscribe' | 'getLatencySummary' | 'getRoute'>

export interface DataDeps {
  readonly core: LearningCore
  readonly history: HistoryStore
  readonly settings: SettingsStore
  readonly engine: EngineLike
  readonly speech: Speech
  readonly clipFiles: ClipFiles
  /** The calm transcript's spotlight, meanings and reading stage (src/app/calm.ts). */
  readonly calm: CalmCore
  /** Whether two AirPods have been in use (Settings shows the ear choices then). */
  readonly buds: BudsSeen
  /** Speaker recognition's voiceprints (Settings › Speakers, Data and privacy). Inactive without the module. */
  readonly voices: Voices
  /** Clock for day labels; fixtures pin it. */
  now(): number
}

let clipFiles: ClipFiles = noClipFiles

/**
 * The platform module calls this once it can size and delete files (docs/screens-data.md). Until then
 * clip sizes read as unknown and "Delete clips" only drops the log's references to the files.
 */
export function setClipFiles(files: ClipFiles): void {
  clipFiles = files
  if (live !== undefined) live = { ...live, clipFiles: files }
}

let live: DataDeps | undefined

/** Learned from every route the engine reports, from startup, whether or not Settings is open. */
const buds = createBudsSeen(new MMKV({ id: 'ting-seen' }))
engine.subscribe((event) => {
  if (event.type === 'route') buds.note(event.event)
})

function liveDeps(): DataDeps {
  live ??= {
    core,
    history: createHistoryStore({ log: core.log, storage: new MMKV({ id: 'ting-history' }) }),
    settings,
    engine,
    speech,
    clipFiles,
    calm,
    buds,
    voices,
    now: () => Date.now(),
  }
  return live
}

/** The app's History store. The live screen may call `historyStore().refresh()` after it logs a line. */
export function historyStore(): HistoryStore {
  return liveDeps().history
}

const DepsContext = createContext<DataDeps | null>(null)

export const DepsProvider = DepsContext.Provider

export function useDeps(): DataDeps {
  return useContext(DepsContext) ?? liveDeps()
}
