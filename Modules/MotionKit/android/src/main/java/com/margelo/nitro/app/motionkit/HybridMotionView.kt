package com.margelo.nitro.app.motionkit

import com.margelo.nitro.core.Callback
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

class HybridMotionView
private constructor(
  private val group: MotionGroup,
  override val nativeState: ViewState,
) : HybridMotionViewSpec(), NativeView, ViewOperations by nativeState {
  init {
    nativeState.bind(this)
  }

  override var entrance: MotionEntrance?
    get() = group.entrance
    set(value) {
      group.entrance = value
    }

  override fun setLook(look: MotionLook) {
    group.setLook(Look.of(look))
  }

  override fun animateLook(to: MotionLook, timing: MotionTiming, from: MotionLook?) {
    group.animate(Look.of(to), from?.let { Look.of(it) }, timing)
  }

  override fun crossfade(duration: Double, delay: Double) {}

  override fun setWave(wave: MotionWave?) {
    group.setWave(wave)
  }

  // A tap still underlines on release (the word sheet's pressed state); no touch observer on Android yet.
  override fun setTouchObserver(listener: Callback<(down: Boolean) -> Unit>?) {}

  companion object : HybridMotionViewSpec.Companion {
    override fun constructor(): HybridMotionView {
      val group = MotionGroup(AndroidHost.context)
      return HybridMotionView(group, ViewState(group))
    }
  }
}
