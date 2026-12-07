// The core's `AudioFileCache` on native files: natural-voice clips in Application Support
// (iOS, not backed up, never purged) or no-backup files (Android).

import { AppFiles } from 'app-platform'
import type { AudioFileCache } from '../core/speech'

export type NativeFiles = Pick<
  typeof AppFiles,
  'cachedClipPath' | 'writeCachedClip' | 'removeCachedClip' | 'cachedClipsSize' | 'clearCachedClips' | 'sizeOfFiles' | 'removeFiles' | 'recordedClipsSize'
>

export interface PlatformAudioCache extends AudioFileCache {
  /** Resolves with whether a file was removed. */
  remove(key: string): Promise<boolean>
  /** Bytes used by every cached clip. */
  size(): Promise<number>
  clear(): Promise<void>
}

/** The bytes of a view as a standalone ArrayBuffer (copied only when the view is part of a larger buffer). */
export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength && bytes.buffer instanceof ArrayBuffer) return bytes.buffer
  return bytes.slice().buffer as ArrayBuffer
}

export function createPlatformAudioCache(files: NativeFiles = AppFiles): PlatformAudioCache {
  return {
    get: (key) => files.cachedClipPath(key),
    put: (key, bytes) => files.writeCachedClip(key, toArrayBuffer(bytes)),
    remove: (key) => files.removeCachedClip(key),
    size: () => files.cachedClipsSize(),
    clear: () => files.clearCachedClips(),
  }
}
