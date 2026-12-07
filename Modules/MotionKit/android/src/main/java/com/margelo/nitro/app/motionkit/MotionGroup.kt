package com.margelo.nitro.app.motionkit

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Rect
import android.graphics.RenderEffect
import android.graphics.Shader
import android.os.Build
import android.view.View
import android.view.animation.PathInterpolator
import com.margelo.nitro.renderer.NitroViewGroup

/** A look with every field resolved; omitted fields of a [MotionLook] are at rest. */
internal data class Look(
  val opacity: Double = 1.0,
  val blur: Double = 0.0,
  val translateX: Double = 0.0,
  val translateY: Double = 0.0,
  val scale: Double = 1.0,
  val reveal: Double = 1.0,
) {
  fun mix(to: Look, t: Double): Look = Look(
    opacity + (to.opacity - opacity) * t,
    blur + (to.blur - blur) * t,
    translateX + (to.translateX - translateX) * t,
    translateY + (to.translateY - translateY) * t,
    scale + (to.scale - scale) * t,
    reveal + (to.reveal - reveal) * t,
  )

  companion object {
    fun of(look: MotionLook): Look = Look(
      (look.opacity ?: 1.0).coerceIn(0.0, 1.0),
      (look.blur ?: 0.0).coerceAtLeast(0.0),
      look.translateX ?: 0.0,
      look.translateY ?: 0.0,
      look.scale ?: 1.0,
      (look.reveal ?: 1.0).coerceIn(0.0, 1.0),
    )
  }
}

internal fun MotionTiming.interpolator(): PathInterpolator =
  if (curve.size == 4) {
    PathInterpolator(curve[0].toFloat(), curve[1].toFloat(), curve[2].toFloat(), curve[3].toFloat())
  } else {
    PathInterpolator(0f, 0f, 0.2f, 1f)
  }

/**
 * The Android view behind `MotionView`. Opacity, movement and scale use the view's render properties.
 * Blur uses RenderEffect on Android 12 and later; earlier versions skip it. Reveal is a hard clip that
 * grows left to right (no soft edge). Cross-fades are not available: content changes in one frame.
 */
internal class MotionGroup(context: Context) : NitroViewGroup(context) {
  var entrance: MotionEntrance? = null
  private var entrancePlayed = false
  private var shown = Look()
  private var running: ValueAnimator? = null
  private val density get() = resources.displayMetrics.density

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    val play = entrance ?: return
    if (entrancePlayed) return
    entrancePlayed = true
    animate(Look(), Look.of(play.from), play.timing)
  }

  fun setLook(look: Look) {
    running?.cancel()
    running = null
    apply(look)
  }

  fun animate(to: Look, from: Look?, timing: MotionTiming) {
    running?.cancel()
    val start = from ?: shown
    if (timing.duration <= 0) {
      apply(to)
      return
    }
    apply(start)
    val animator = ValueAnimator.ofFloat(0f, 1f)
    animator.duration = (timing.duration * 1000).toLong()
    animator.startDelay = ((timing.delay ?: 0.0) * 1000).toLong()
    animator.interpolator = timing.interpolator()
    animator.addUpdateListener { apply(start.mix(to, (it.animatedValue as Float).toDouble())) }
    running = animator
    animator.start()
  }

  private fun apply(look: Look) {
    shown = look
    alpha = look.opacity.toFloat()
    translationX = (look.translateX * density).toFloat()
    translationY = (look.translateY * density).toFloat()
    scaleX = look.scale.toFloat()
    scaleY = look.scale.toFloat()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val radius = (look.blur * density).toFloat()
      setRenderEffect(if (radius > 0.5f) RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.DECAL) else null)
    }
    clipBounds = if (look.reveal >= 1.0 || width == 0) null else Rect(0, 0, (width * look.reveal).toInt(), height)
  }

  fun setWave(wave: MotionWave?) {
    for (i in 0 until childCount) {
      val child = getChildAt(i)
      (child.getTag(WAVE_TAG) as? Animator)?.cancel()
      child.setTag(WAVE_TAG, null)
      child.alpha = 1f
    }
    if (wave == null || wave.period <= 0 || childCount == 0) return
    val travel = wave.period * 0.6
    for (i in 0 until childCount) {
      val child: View = getChildAt(i)
      val low = wave.low.toFloat()
      val animator = ObjectAnimator.ofFloat(child, View.ALPHA, low, 1f, low, low)
      animator.duration = (wave.period * 1000).toLong()
      animator.repeatCount = ValueAnimator.INFINITE
      animator.startDelay = (travel * 1000 * i / childCount).toLong()
      animator.addListener(object : AnimatorListenerAdapter() {})
      child.setTag(WAVE_TAG, animator)
      animator.start()
    }
  }

  companion object {
    private val WAVE_TAG = View.generateViewId()
  }
}
