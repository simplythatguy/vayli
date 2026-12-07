package com.margelo.nitro.app.motionkit

import android.content.Context
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.NitroViewGroup
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

/** Android: the text shows at once (no word reveal yet; docs/MOTION.md, "How text arrives"). */
internal class RevealGroup(context: Context) : NitroViewGroup(context)

class HybridMotionReveal
private constructor(
  private val group: RevealGroup,
  override val nativeState: ViewState,
) : HybridMotionRevealSpec(), NativeView, ViewOperations by nativeState {
  init {
    nativeState.bind(this)
  }

  override fun setFlow(flow: Boolean) {}

  override fun reveal(from: Double, to: Double, delay: Double, duration: Double) {}

  override fun takeSamples(): DoubleArray = DoubleArray(0)

  companion object : HybridMotionRevealSpec.Companion {
    override fun constructor(): HybridMotionReveal {
      val group = RevealGroup(AndroidHost.context)
      return HybridMotionReveal(group, ViewState(group))
    }
  }
}
