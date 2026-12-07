// `ClipFiles` (History and Settings) on native files: real sizes, and deletion that removes the audio
// from the phone. Replaces `noClipFiles` through `setClipFiles`.

import { AppFiles } from 'app-platform'
import type { ClipFiles } from '../screens/history/store'
import type { NativeFiles } from './audioCache'

export interface PlatformClipFiles extends ClipFiles {
  /** Bytes of every clip the live engine has saved, including ones no line points to any more. */
  recordedTotal(): Promise<number | null>
}

export function createPlatformClipFiles(files: Pick<NativeFiles, 'sizeOfFiles' | 'removeFiles' | 'recordedClipsSize'> = AppFiles): PlatformClipFiles {
  const real = (paths: readonly string[]) => paths.filter((path) => path.length > 0)
  return {
    sizeOf: (paths) => {
      const list = real(paths)
      if (list.length === 0) return Promise.resolve(0)
      return files.sizeOfFiles(list).catch(() => null)
    },
    remove: async (paths) => {
      const list = real(paths)
      if (list.length > 0) await files.removeFiles(list)
    },
    recordedTotal: () => files.recordedClipsSize().catch(() => null),
  }
}
