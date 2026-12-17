package com.example.ting

import android.content.res.Configuration
import android.graphics.drawable.ColorDrawable
import androidx.activity.enableEdgeToEdge
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitroui.runtime.NitroActivity

class MainActivity : NitroActivity() {
  /**
   * A light/dark switch or a font scale change arrives here instead of recreating the Activity
   * (`configChanges="uiMode|fontScale"` in the manifest), so the screen, its scroll position, an open sheet or menu and
   * typed text all stay; recreating lost pushed screens and open menus and drew a black window. The window and system
   * bars take the new appearance here; JS redraws the views, hearing the appearance through the renderer's listener
   * and the font scale through AppEvents' application callback.
   */
  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    window.setBackgroundDrawable(ColorDrawable(getColor(R.color.page)))
    enableEdgeToEdge()
    AndroidHost.configurationChanged(this)
  }
}
