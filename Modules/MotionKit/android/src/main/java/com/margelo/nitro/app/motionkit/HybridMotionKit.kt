package com.margelo.nitro.app.motionkit

import android.animation.ValueAnimator
import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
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

  // "Lying flat and still" from the gravity and linear-acceleration sensors, with the same hysteresis as
  // iOS: flat after 2 s face up and still, not flat after 0.5 s tilted or moving.
  private var flatListener: Callback<(flat: Boolean) -> Unit>? = null
  private var flat = false
  private var candidateSince = 0L
  private var gravityZ = 0f
  private var moving = 0f
  private val sensors: SensorManager?
    get() = AndroidHost.context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
  private val sensorListener = object : SensorEventListener {
    override fun onSensorChanged(event: SensorEvent) {
      when (event.sensor.type) {
        Sensor.TYPE_GRAVITY -> gravityZ = event.values[2]
        Sensor.TYPE_LINEAR_ACCELERATION -> {
          val v = event.values
          moving = Math.sqrt((v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).toDouble()).toFloat()
        }
        else -> return
      }
      sample(event.timestamp / 1_000_000L)
    }
    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
  }

  private fun sample(nowMs: Long) {
    // Face up: gravity along +z (about 9.81 m/s²). 0.94 g is about 20° from level, 0.85 g about 32°.
    val level = if (!flat) gravityZ > 9.22f && moving < 0.2f else gravityZ > 8.34f && moving < 0.8f
    if (level == flat) {
      candidateSince = 0L
      return
    }
    if (candidateSince == 0L) candidateSince = nowMs
    if (nowMs - candidateSince >= if (flat) 500L else 2000L) {
      flat = level
      candidateSince = 0L
      @Suppress("UNCHECKED_CAST")
      (flatListener as? Callback.Arity1<Boolean, Unit>)?.callAndForget(level)
    }
  }

  override fun isLyingFlat(): Boolean = flat

  override fun setLyingFlatListener(listener: Callback<(flat: Boolean) -> Unit>?) {
    val manager = sensors ?: return
    manager.unregisterListener(sensorListener)
    flatListener = listener
    candidateSince = 0L
    if (listener == null) return
    manager.getDefaultSensor(Sensor.TYPE_GRAVITY)?.let { manager.registerListener(sensorListener, it, 100_000, main) }
    manager.getDefaultSensor(Sensor.TYPE_LINEAR_ACCELERATION)?.let { manager.registerListener(sensorListener, it, 100_000, main) }
  }

  companion object : HybridMotionKitSpec.Companion {
    override fun constructor() = HybridMotionKit()
  }
}
