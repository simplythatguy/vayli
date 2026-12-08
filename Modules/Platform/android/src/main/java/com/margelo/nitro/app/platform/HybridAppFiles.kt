package com.margelo.nitro.app.platform

import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.ArrayBuffer
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost
import java.io.File
import java.util.concurrent.Executors

/** File work for JS, on one serial I/O thread so calls on the same key happen in order. */
@Keep
@DoNotStrip
class HybridAppFiles : HybridAppFilesSpec() {
  companion object : HybridAppFilesSpec.Companion {
    private val io = Executors.newSingleThreadExecutor { Thread(it, "ting-files") }
    private val context get() = AndroidHost.context.applicationContext

    override fun cachedClipPath(key: String): String? {
      if (!AppDirectories.isValidKey(key)) return null
      val file = File(AppDirectories.clipCache(context), key)
      return if (file.exists()) file.path else null
    }

    override fun writeCachedClip(key: String, bytes: ArrayBuffer): Promise<String> {
      if (!AppDirectories.isValidKey(key)) return Promise.rejected(IllegalArgumentException("Invalid cache key \"$key\""))
      // The JS buffer is only valid during this call: copy it before leaving the JS thread.
      val data = bytes.toByteArray()
      return Promise.parallel(io) {
        val directory = AppDirectories.clipCache(context)
        val target = File(directory, key)
        val partial = File(directory, "$key.partial")
        partial.writeBytes(data)
        if (!partial.renameTo(target)) {
          partial.delete()
          throw IllegalStateException("Could not write $key")
        }
        target.path
      }
    }

    override fun removeCachedClip(key: String): Promise<Boolean> {
      if (!AppDirectories.isValidKey(key)) return Promise.resolved(false)
      return Promise.parallel(io) { File(AppDirectories.clipCache(context), key).delete() }
    }

    override fun cachedClipsSize(): Promise<Double> =
      Promise.parallel(io) { AppDirectories.size(AppDirectories.clipCache(context)).toDouble() }

    override fun clearCachedClips(): Promise<Unit> =
      Promise.parallel(io) { AppDirectories.clipCache(context).listFiles()?.forEach { it.deleteRecursively() }; Unit }

    override fun sizeOfFiles(paths: Array<String>): Promise<Double> =
      Promise.parallel(io) { paths.sumOf { AppDirectories.size(File(it)) }.toDouble() }

    override fun removeFiles(paths: Array<String>): Promise<Double> = Promise.parallel(io) {
      var removed = 0
      for (path in paths) {
        if (path.isEmpty() || !AppDirectories.isInsideApp(context, path)) continue
        val file = File(path)
        if (file.exists() && file.delete()) removed += 1
      }
      removed.toDouble()
    }

    override fun recordedClipsSize(): Promise<Double> =
      Promise.parallel(io) { AppDirectories.recordedClips(context).sumOf { AppDirectories.size(it) }.toDouble() }
  }
}
