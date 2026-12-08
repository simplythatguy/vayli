import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/AppFiles'

/**
 * Files JavaScript cannot touch: the natural-voice clip cache and the live engine's recorded clips.
 *
 * The clip cache lives in Application Support/TingAudioCache on iOS (excluded from backup, never
 * purged by the system) and `noBackupFilesDir/audio-cache` on Android. Recorded clips are where the
 * live engine writes them (`Application Support/TingRecordedClips`, `noBackupFilesDir/recorded-clips`),
 * plus the cache folder earlier builds used (`Caches/clips`, `cacheDir/clips`).
 */
@iOS({ language: 'swift', implementation: { className: 'HybridAppFiles' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridAppFiles' } })
export declare class AppFiles extends HybridObject {
  /** Path of the cached clip named `key`, or undefined. `key` is a file name: no slashes. */
  static cachedClipPath(key: string): string | undefined
  /** Writes the bytes atomically as `key` and resolves with the path. */
  static writeCachedClip(key: string, bytes: ArrayBuffer): Promise<string>
  /** Resolves with whether a file was removed. */
  static removeCachedClip(key: string): Promise<boolean>
  /** Bytes used by the clip cache. */
  static cachedClipsSize(): Promise<number>
  /** Removes every cached clip. */
  static clearCachedClips(): Promise<void>
  /** Bytes used by these files together. Missing files count as 0. */
  static sizeOfFiles(paths: string[]): Promise<number>
  /**
   * Deletes these files and resolves with how many existed. Paths outside the app's own container
   * are refused (skipped), so a bad path can never delete anything else.
   */
  static removeFiles(paths: string[]): Promise<number>
  /** Bytes used by every clip the live engine has saved, linked from the log or not. */
  static recordedClipsSize(): Promise<number>
}
