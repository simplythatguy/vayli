package com.margelo.nitro.app.motionkit

import android.content.Context
import android.graphics.Rect
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityManager
import android.view.accessibility.AccessibilityNodeInfo
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.HybridViewSpec
import com.margelo.nitro.renderer.NativeView
import java.lang.ref.WeakReference

/**
 * Screen-reader semantics for the renderer's views (docs/ui-kit.md, "Accessibility"), the TalkBack side of the iOS
 * applier: label to content description, role to the node's class name and heading, state to selected, checked and
 * enabled on the node, value to the state description (Android 11+), hidden to "no, hide descendants", live regions,
 * and a modal pane that hides its siblings while it is open.
 */
class HybridAccessibility : HybridAccessibilitySpec() {
  private class Opened(val focus: WeakReference<View>?, val hidden: List<Pair<WeakReference<View>, Int>>)
  private val opened = ArrayList<Opened>()

  override fun apply(view: HybridViewSpec, props: AccessibilityProps) {
    val target = (view as? NativeView)?.nativeState?.view ?: return
    target.importantForAccessibility = when {
      props.hidden == true -> View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
      props.accessible == true -> View.IMPORTANT_FOR_ACCESSIBILITY_YES
      else -> View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
    }
    target.contentDescription = props.label
    val toggle = props.role == AccessibilityRole.SWITCH || props.role == AccessibilityRole.TOGGLE
    val value = props.value ?: if (toggle && props.checked != null) (if (props.checked == true) "On" else "Off") else null
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) target.stateDescription = value
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      target.isAccessibilityHeading = props.role == AccessibilityRole.HEADER
      target.accessibilityPaneTitle = if (props.modal == true) props.label ?: "" else null
    }
    target.accessibilityLiveRegion =
      if (props.live == AccessibilityLive.POLITE) View.ACCESSIBILITY_LIVE_REGION_POLITE else View.ACCESSIBILITY_LIVE_REGION_NONE
    val className = classNameOf(props.role)
    val hint = props.hint
    val span = if (props.hidden == true) 1 else (props.span ?: 1.0).toInt().coerceAtLeast(1)
    target.accessibilityDelegate = object : View.AccessibilityDelegate() {
      override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(host, info)
        if (className != null) info.className = className
        if (props.selected != null) info.isSelected = props.selected == true
        if (props.checked != null) {
          info.isCheckable = true
          info.isChecked = props.checked == true
        }
        if (props.disabled == true) info.isEnabled = false
        if (hint != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) info.hintText = hint
        // A word drawn one box per character is one node on its first box, as wide as the word.
        if (span > 1) info.setBoundsInScreen(focusBox(host, span))
      }
    }
  }

  override fun focusModal(view: HybridViewSpec) {
    val target = (view as? NativeView)?.nativeState?.view ?: return
    val focused = target.rootView?.findFocus()
    // Trap: the modal's siblings (the page under the sheet) are hidden until it closes.
    val hidden = ArrayList<Pair<WeakReference<View>, Int>>()
    val parent = target.parent as? ViewGroup
    if (parent != null) {
      for (i in 0 until parent.childCount) {
        val sibling = parent.getChildAt(i)
        if (sibling === target) continue
        hidden.add(WeakReference(sibling) to sibling.importantForAccessibility)
        sibling.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
      }
    }
    opened.add(Opened(focused?.let { WeakReference(it) }, hidden))
    target.post {
      target.sendAccessibilityEvent(AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED)
      target.performAccessibilityAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null)
    }
  }

  override fun restoreFocus() {
    val last = opened.removeLastOrNull() ?: return
    for ((ref, importance) in last.hidden) ref.get()?.importantForAccessibility = importance
    val back = last.focus?.get() ?: return
    back.post { back.performAccessibilityAction(AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS, null) }
  }

  override fun isScreenReaderEnabled(): Boolean {
    val manager = AndroidHost.context.getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager
    return manager?.isTouchExplorationEnabled == true
  }

  override fun describeTree(): String = ""

  /** The view's bounds on screen joined with the next `span - 1` siblings' (the word's other character boxes). */
  private fun focusBox(view: View, span: Int): Rect {
    val box = screenRect(view)
    val parent = view.parent as? ViewGroup ?: return box
    val at = parent.indexOfChild(view)
    for (i in (at + 1) until minOf(parent.childCount, at + span)) {
      val sibling = parent.getChildAt(i)
      if (sibling.visibility == View.VISIBLE) box.union(screenRect(sibling))
    }
    return box
  }

  private fun screenRect(view: View): Rect {
    val at = IntArray(2)
    view.getLocationOnScreen(at)
    return Rect(at[0], at[1], at[0] + view.width, at[1] + view.height)
  }

  private fun classNameOf(role: AccessibilityRole?): String? =
    when (role) {
      AccessibilityRole.BUTTON, AccessibilityRole.TAB, AccessibilityRole.LINK -> "android.widget.Button"
      AccessibilityRole.SWITCH, AccessibilityRole.TOGGLE -> "android.widget.Switch"
      AccessibilityRole.IMAGE -> "android.widget.ImageView"
      AccessibilityRole.PROGRESS -> "android.widget.ProgressBar"
      AccessibilityRole.ADJUSTABLE -> "android.widget.SeekBar"
      AccessibilityRole.SEARCH -> "android.widget.EditText"
      AccessibilityRole.TEXT, AccessibilityRole.HEADER -> "android.widget.TextView"
      AccessibilityRole.NONE, null -> null
    }

  companion object : HybridAccessibilitySpec.Companion {
    override fun constructor(): HybridAccessibility = HybridAccessibility()
  }
}
