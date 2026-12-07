package com.margelo.nitro.app.motionkit

import android.content.Context
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.NitroViewGroup
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

/** Not used on Android (the app draws English word by word there); present so the spec compiles. */
internal class TextGroup(context: Context) : NitroViewGroup(context)

class HybridMotionText
private constructor(
  private val group: TextGroup,
  override val nativeState: ViewState,
) : HybridMotionTextSpec(), NativeView, ViewOperations by nativeState {
  init {
    nativeState.bind(this)
  }

  override var text: String = ""
  override var flow: Boolean = false
  override var fontSize: Double = 17.0
  override var fontWeight: MotionTextWeight = MotionTextWeight.REGULAR
  override var lineHeight: Double = 22.0
  override var color: Double = 0.0
  override var quietFrom: Double = 0.0
  override var quietColor: Double = 0.0

  override fun reveal(index: Double, delay: Double, duration: Double) {}

  override fun takeSamples(): DoubleArray = DoubleArray(0)

  companion object : HybridMotionTextSpec.Companion {
    override fun constructor(): HybridMotionText {
      val group = TextGroup(AndroidHost.context)
      return HybridMotionText(group, ViewState(group))
    }
  }
}
