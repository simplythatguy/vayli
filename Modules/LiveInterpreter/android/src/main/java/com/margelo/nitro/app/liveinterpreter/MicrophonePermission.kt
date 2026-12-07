package com.margelo.nitro.app.liveinterpreter

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import com.margelo.nitro.renderer.AndroidHost

/** RECORD_AUDIO checks and the system prompt, through the host Activity's result registry. */
internal object MicrophonePermission {
  fun isGranted(context: Context) =
    ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

  /** Shows the prompt when needed; [completion] runs on the main thread. */
  fun request(completion: (Boolean) -> Unit) {
    Handler(Looper.getMainLooper()).post {
      val activity = runCatching { AndroidHost.activity }.getOrNull()
      if (activity == null) return@post completion(false)
      if (isGranted(activity)) return@post completion(true)
      lateinit var launcher: ActivityResultLauncher<String>
      launcher = activity.activityResultRegistry.register("ting-microphone", ActivityResultContracts.RequestPermission()) { granted ->
        launcher.unregister()
        completion(granted)
      }
      launcher.launch(Manifest.permission.RECORD_AUDIO)
    }
  }
}
