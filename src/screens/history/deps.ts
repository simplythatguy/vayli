// What History and Settings read and write, gathered in one place so a dev fixture can replace all of
// it at once. In the app every field comes from `src/app/services.ts`; History's own store (titles,
// deletions) lives in a separate MMKV store, `ting-history`.

import { createContext, useContext } from 'react'
import { MMKV } from 'nitro-mmkv'
import { core, engine, settings, speech } from '../../app/services'
import type { SettingsStore } from '../../app/settings'
import type { Speech } from '../../app/speech'
import type { LearningCore } from '../../core'
import type { LiveEngine } from '../../live/types'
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

function liveDeps(): DataDeps {
  live ??= {
    core,
    history: createHistoryStore({ log: core.log, storage: new MMKV({ id: 'ting-history' }) }),
    settings,
    engine,
    speech,
    clipFiles,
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
