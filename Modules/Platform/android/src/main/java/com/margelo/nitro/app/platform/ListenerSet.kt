package com.margelo.nitro.app.platform

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.core.callSync

/** Additive JS listeners for one event type; snapshotted under the lock, called outside it. */
internal class ListenerSet<E> {
  private val listeners = LinkedHashMap<Int, Callback<(E) -> Unit>>()
  private var nextId = 0

  fun add(listener: Callback<(E) -> Unit>): PlatformSubscription {
    val id = synchronized(listeners) {
      nextId += 1
      listeners[nextId] = listener
      nextId
    }
    return PlatformSubscription(Callback.native<() -> Unit> { synchronized(listeners) { listeners.remove(id) } })
  }

  val isEmpty: Boolean
    get() = synchronized(listeners) { listeners.isEmpty() }

  fun emit(event: E) {
    for (listener in snapshot()) listener.callAndForget(event)
  }

  /** Runs every listener before returning. Only on the JS thread (the main looper). */
  fun emitSync(event: E) {
    for (listener in snapshot()) runCatching { listener.callSync(event) }
  }

  private fun snapshot() = synchronized(listeners) { listeners.values.toList() }
}
