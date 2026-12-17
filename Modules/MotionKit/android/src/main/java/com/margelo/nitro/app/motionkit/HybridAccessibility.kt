package com.margelo.nitro.app.motionkit

import android.content.Context
import android.graphics.Rect
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityManager
import android.view.accessibility.AccessibilityNodeInfo
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.HybridViewSpec
import com.margelo.nitro.renderer.NativeView
import java.lang.ref.WeakReference

/**
 * Screen-reader semantics for the renderer's views (docs/ui-kit.md, "Accessibility"), the TalkBack side of the iOS
 * applier: an element to one focus stop (screen-reader focusable), label to content description, role to the node's
 * class name and heading, state to selected, checked and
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
    val toggle = props.role == AccessibilityRole.SWITCH || props.role == AccessibilityRole.TOGGLE
    // A value is a state (TalkBack's state description) only for controls that have one: On/Off, a level, a field's
    // text. Any other value (a settings row's "1.04 s") is read after the label, as VoiceOver reads it: TalkBack's
    // default order speaks a state before the name ("1.04 s, Slowest 5%").
    val stateful = toggle || props.role == AccessibilityRole.ADJUSTABLE || props.role == AccessibilityRole.PROGRESS ||
      props.role == AccessibilityRole.SEARCH
    val afterLabel = !stateful && props.value != null && props.label != null
    target.contentDescription = if (afterLabel) "${props.label}, ${props.value}" else props.label
    val value = if (afterLabel) null else props.value ?: if (toggle && props.checked != null) (if (props.checked == true) "On" else "Off") else null
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) target.stateDescription = value
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      // An element is one TalkBack stop, as on iOS: its own label is read and the text inside it is not a stop of its
      // own (a Live chunk's English words were each a stop). Controls inside it stay their own stops.
      target.isScreenReaderFocusable = props.accessible == true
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
        // Custom actions (TalkBack's actions menu): ids from ACTION_BASE, in order.
        actionsOf[host]?.names?.forEachIndexed { index, name -> info.addAction(AccessibilityNodeInfo.AccessibilityAction(ACTION_BASE + index, name)) }
      }

      override fun performAccessibilityAction(host: View, action: Int, args: android.os.Bundle?): Boolean {
        val actions = actionsOf[host]
        val index = action - ACTION_BASE
        if (actions != null && index >= 0 && index < actions.names.size) {
          actions.onAction.callAndForget(index.toDouble())
          return true
        }
        return super.performAccessibilityAction(host, action, args)
      }
    }
  }

  override fun setActions(view: HybridViewSpec, names: Array<String>, onAction: Callback<(index: Double) -> Unit>) {
    val target = (view as? NativeView)?.nativeState?.view ?: return
    if (names.isEmpty()) actionsOf.remove(target) else actionsOf[target] = Actions(names.toList(), onAction)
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

  // TalkBack has no escape gesture; Back closes a sheet or menu (src/ui/overlayBack.ts).
  override fun setEscape(view: HybridMotionViewSpec, onEscape: Callback<() -> Unit>?) {}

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

  private class Actions(val names: List<String>, val onAction: Callback<(index: Double) -> Unit>)

  companion object : HybridAccessibilitySpec.Companion {
    /** Ids of custom actions: above the framework's action bits and resource ids. */
    private const val ACTION_BASE = 0x7f7a0000
    /** Each view's custom actions, read by its delegate (a view's actions die with it). */
    private val actionsOf = java.util.WeakHashMap<View, Actions>()

    override fun constructor(): HybridAccessibility = HybridAccessibility()
  }
}
