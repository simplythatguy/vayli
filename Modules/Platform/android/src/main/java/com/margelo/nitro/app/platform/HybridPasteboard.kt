package com.margelo.nitro.app.platform

import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost

/** Checks the clip's description (no system notice) before reading the clip once. */
@Keep
@DoNotStrip
class HybridPasteboard : HybridPasteboardSpec() {
  companion object : HybridPasteboardSpec.Companion {
    override fun readText(): Promise<String?> {
      val context = AndroidHost.context
      val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      val description = clipboard.primaryClipDescription
      val hasText = description != null &&
        (description.hasMimeType(ClipDescription.MIMETYPE_TEXT_PLAIN) || description.hasMimeType(ClipDescription.MIMETYPE_TEXT_HTML))
      if (!hasText) return Promise.resolved<String?>(null)
      val text = clipboard.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString()
      return Promise.resolved<String?>(text)
    }
  }
}
