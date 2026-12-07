package com.margelo.nitro.app.motionkit

import android.animation.ValueAnimator
import android.content.Context
import android.view.WindowManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Choreographer
import com.margelo.nitro.core.Callback
import com.margelo.nitro.renderer.AndroidHost

class HybridMotionKit : HybridMotionKitSpec() {
  private var listener: Callback<(enabled: Boolean) -> Unit>? = null
  private var lastReduce = false
  private val main = Handler(Looper.getMainLooper())
  private val poll = object : Runnable {
    override fun run() {
      val now = isReduceMotionEnabled()
      if (now != lastReduce) {
        lastReduce = now
        @Suppress("UNCHECKED_CAST")
        (listener as? Callback.Arity1<Boolean, Unit>)?.callAndForget(now)
      }
      main.postDelayed(this, 2000)
    }
  }

  override val blurSupported: Boolean
    get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S

  override val backdropBlurSupported: Boolean
    get() = false

  /** "Remove animations" sets the animator duration scale to 0. */
  override fun isReduceMotionEnabled(): Boolean = !ValueAnimator.areAnimatorsEnabled()

  override fun setReduceMotionListener(listener: Callback<(enabled: Boolean) -> Unit>?) {
    main.removeCallbacks(poll)
    this.listener = listener
    if (listener == null) return
    lastReduce = isReduceMotionEnabled()
    main.postDelayed(poll, 2000)
  }

  /** Android has no Reduce Transparency; it cannot blur what is behind a view either, so surfaces are solid. */
  override fun isReduceTransparencyEnabled(): Boolean = false

  override fun setReduceTransparencyListener(listener: Callback<(enabled: Boolean) -> Unit>?) {}

  private val intervals = ArrayList<Double>()
  private var last = 0L
  private var first = 0L
  private var metering = false
  private val frame = object : Choreographer.FrameCallback {
    override fun doFrame(frameTimeNanos: Long) {
      if (!metering) return
      if (last != 0L) intervals.add((frameTimeNanos - last) / 1e6) else first = frameTimeNanos
      last = frameTimeNanos
      Choreographer.getInstance().postFrameCallback(this)
    }
  }

  override fun startFrameMeter() {
    intervals.clear()
    last = 0L
    first = 0L
    metering = true
    Choreographer.getInstance().postFrameCallback(frame)
  }

  /** The system recreates the activity in the new appearance, so there is no old window left to fade out. */
  override fun crossfadeWindow(timing: MotionTiming) {}

  override fun stopFrameMeter(): FrameStats {
    metering = false
    @Suppress("DEPRECATION")
    val refresh = (AndroidHost.context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager)?.defaultDisplay?.refreshRate ?: 60f
    val expected = 1000.0 / refresh
    val sorted = intervals.sorted()
    fun pct(p: Double) = if (sorted.isEmpty()) 0.0 else sorted[((sorted.size - 1) * p).toInt()]
    var hitches = 0
    var dropped = 0.0
    for (i in intervals) if (i > expected * 1.5) {
      hitches++
      dropped += Math.round(i / expected) - 1.0
    }
    return FrameStats(
      intervals.size.toDouble(),
      if (last > first) (last - first) / 1e6 else 0.0,
      expected,
      hitches.toDouble(),
      dropped,
      sorted.lastOrNull() ?: 0.0,
      pct(0.5),
      pct(0.95),
      pct(0.99),
    )
  }

  override fun setAnimationSpeed(speed: Double) {}

  companion object : HybridMotionKitSpec.Companion {
    override fun constructor() = HybridMotionKit()
  }
}
