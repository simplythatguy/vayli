package com.margelo.nitro.app.platform

import android.app.Activity
import android.app.Application
import android.content.ComponentCallbacks
import android.content.res.Configuration
import android.os.Bundle
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Callback
import com.margelo.nitro.renderer.AndroidHost

/**
 * Activity callbacks mapped onto the iOS lifecycle names (paused → willResignActive, stopped →
 * didEnterBackground, started → willEnterForeground, resumed → didBecomeActive), and the font
 * scale. Listeners run on the main looper before the callback returns.
 */
@Keep
@DoNotStrip
class HybridAppEvents : HybridAppEventsSpec() {
  private val application = AndroidHost.context.applicationContext as Application
  private val lifecycle = ListenerSet<LifecycleEvent>()
  private val textScale = ListenerSet<Double>()
  private var resumed = true
  private var lastScale = currentScale()

  private val activityCallbacks = object : Application.ActivityLifecycleCallbacks {
    override fun onActivityPaused(activity: Activity) {
      resumed = false
      lifecycle.emitSync(LifecycleEvent.WILLRESIGNACTIVE)
    }

    override fun onActivityStopped(activity: Activity) {
      if (!activity.isChangingConfigurations) lifecycle.emitSync(LifecycleEvent.DIDENTERBACKGROUND)
    }

    override fun onActivityStarted(activity: Activity) {
      lifecycle.emitSync(LifecycleEvent.WILLENTERFOREGROUND)
    }

    override fun onActivityResumed(activity: Activity) {
      resumed = true
      lifecycle.emitSync(LifecycleEvent.DIDBECOMEACTIVE)
    }

    override fun onActivityDestroyed(activity: Activity) {
      if (activity.isFinishing) lifecycle.emitSync(LifecycleEvent.WILLTERMINATE)
    }

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
  }

  private val configurationCallbacks = object : ComponentCallbacks {
    override fun onConfigurationChanged(newConfig: Configuration) {
      val scale = newConfig.fontScale.toDouble()
      if (scale != lastScale) {
        lastScale = scale
        textScale.emit(scale)
      }
    }

    @Deprecated("Deprecated in Java")
    override fun onLowMemory() = Unit
  }

  init {
    application.registerActivityLifecycleCallbacks(activityCallbacks)
    application.registerComponentCallbacks(configurationCallbacks)
  }

  override val isActive: Boolean
    get() = resumed

  override fun addOnLifecycleListener(listener: Callback<(event: LifecycleEvent) -> Unit>): PlatformSubscription =
    lifecycle.add(listener)

  override fun getTextScale(): Double = currentScale()

  override fun addOnTextScaleListener(listener: Callback<(scale: Double) -> Unit>): PlatformSubscription =
    textScale.add(listener)

  private fun currentScale(): Double = application.resources.configuration.fontScale.toDouble()

  override fun dispose() {
    application.unregisterActivityLifecycleCallbacks(activityCallbacks)
    application.unregisterComponentCallbacks(configurationCallbacks)
    super.dispose()
  }

  companion object : HybridAppEventsSpec.Companion {
    override fun constructor() = HybridAppEvents()
  }
}
