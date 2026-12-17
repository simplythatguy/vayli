package com.margelo.nitro.app.platform

import android.content.ActivityNotFoundException
import android.content.Intent
import android.speech.tts.TextToSpeech
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.renderer.AndroidHost

/**
 * The TTS engine's "install voice data" screen. Seeing it from the app needs the intent's `<queries>` entry in the
 * app manifest (package visibility, Android 11+); without one `canInstall` reads false and nothing is offered.
 */
@Keep
@DoNotStrip
class HybridVoiceData : HybridVoiceDataSpec() {
  companion object : HybridVoiceDataSpec.Companion {
    private fun intent(): Intent = Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA)

    override fun canInstall(): Boolean =
      intent().resolveActivity(AndroidHost.context.packageManager) != null

    /** From the activity, so Back returns to Ting; from the application (a new task) only when there is none. */
    override fun install(): Boolean =
      try {
        val activity = runCatching { AndroidHost.activity }.getOrNull()
        if (activity != null) activity.startActivity(intent())
        else AndroidHost.context.startActivity(intent().addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
      } catch (_: ActivityNotFoundException) {
        false
      } catch (_: SecurityException) {
        false
      }
  }
}
