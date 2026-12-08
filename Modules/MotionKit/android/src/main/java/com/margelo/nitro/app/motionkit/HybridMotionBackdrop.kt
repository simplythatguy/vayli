package com.margelo.nitro.app.motionkit

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Color
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.NitroViewGroup
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

/** Android cannot blur what is drawn behind a view, so the backdrop dims only, toward the page colour. */
internal class BackdropGroup(context: Context) : NitroViewGroup(context) {
  private var running: ValueAnimator? = null
  private var dim = 0f

  init {
    setBackgroundColor(Color.BLACK)
    alpha = 0f
  }

  fun setDim(target: Float, timing: MotionTiming?) {
    running?.cancel()
    if (timing == null || timing.duration <= 0) {
      dim = target
      alpha = target
      return
    }
    val from = alpha
    val animator = ValueAnimator.ofFloat(from, target)
    animator.duration = (timing.duration * 1000).toLong()
    animator.startDelay = ((timing.delay ?: 0.0) * 1000).toLong()
    animator.interpolator = timing.interpolator()
    animator.addUpdateListener { alpha = it.animatedValue as Float }
    running = animator
    dim = target
    animator.start()
  }
}

class HybridMotionBackdrop
private constructor(
  private val group: BackdropGroup,
  override val nativeState: ViewState,
) : HybridMotionBackdropSpec(), NativeView, ViewOperations by nativeState {
  init {
    nativeState.bind(this)
  }

  /** 0xRRGGBBAA; the alpha is ignored (the dim is the view's own alpha). */
  override var dimColor: Double = 0x000000ff.toDouble()
    set(value) {
      field = value
      val rgba = value.toLong()
      group.setBackgroundColor(Color.rgb(((rgba shr 24) and 0xff).toInt(), ((rgba shr 16) and 0xff).toInt(), ((rgba shr 8) and 0xff).toInt()))
    }

  override fun setDepth(blur: Double, dim: Double, timing: MotionTiming?) {
    group.setDim(dim.coerceIn(0.0, 1.0).toFloat(), timing)
  }

  /** No backdrop blur on Android: the soft edge is its fade alone. */
  override fun setEdgeBlur(blur: Double, fromTop: Boolean) = Unit

  companion object : HybridMotionBackdropSpec.Companion {
    override fun constructor(): HybridMotionBackdrop {
      val group = BackdropGroup(AndroidHost.context)
      return HybridMotionBackdrop(group, ViewState(group))
    }
  }
}
