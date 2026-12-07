package com.margelo.nitro.app.platform

import android.os.Build
import android.view.HapticFeedbackConstants
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.renderer.AndroidHost

/** `View.performHapticFeedback`, which follows the system Touch feedback setting. */
@Keep
@DoNotStrip
class HybridHapticFeedback : HybridHapticFeedbackSpec() {
  companion object : HybridHapticFeedbackSpec.Companion {
    override fun play(kind: HapticKind) {
      val view = runCatching { AndroidHost.activity.window.decorView }.getOrNull() ?: return
      val constant = when (kind) {
        HapticKind.SELECTION -> HapticFeedbackConstants.CLOCK_TICK
        HapticKind.SUCCESS -> if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY
        HapticKind.WARNING -> if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS
      }
      view.post { view.performHapticFeedback(constant) }
    }
  }
}
