package com.margelo.nitro.app.platform

import android.content.Context
import java.io.File

/** Where the app's audio files live, and the guard that keeps deletion inside the app. */
internal object AppDirectories {
  /** Natural-voice clips: never cleared by the system, never backed up. */
  fun clipCache(context: Context): File = File(context.noBackupFilesDir, "audio-cache").apply { mkdirs() }

  /**
   * Where the live interpreter saves utterance clips (`LiveEngine.clipDirectory`: never cleared, never backed up),
   * and the cache folder earlier builds wrote them to.
   */
  fun recordedClips(context: Context): List<File> = listOf(File(context.noBackupFilesDir, "recorded-clips"), File(context.cacheDir, "clips"))

  fun isValidKey(key: String) =
    key.isNotEmpty() && key.length <= 200 && key != "." && key != ".." && '/' !in key && '\u0000' !in key

  /** True when `path`, with `..` and symlinks resolved, is inside the app's data or external files. */
  fun isInsideApp(context: Context, path: String): Boolean {
    val target = runCatching { File(path).canonicalPath }.getOrNull() ?: return false
    val roots = listOfNotNull(context.dataDir, context.getExternalFilesDir(null)?.parentFile)
    return roots.any { root -> target.startsWith(root.canonicalPath + File.separator) }
  }

  fun size(file: File): Long = when {
    !file.exists() -> 0
    file.isDirectory -> file.walkTopDown().filter { it.isFile }.sumOf { it.length() }
    else -> file.length()
  }
}
