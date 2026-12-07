package com.margelo.nitro.app.liveinterpreter

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget

/** Additive JS listeners for one event type; snapshotted under the lock, called outside it. */
internal class ListenerSet<E> {
  private val listeners = LinkedHashMap<Int, Callback<(E) -> Unit>>()
  private var nextId = 0

  fun add(listener: Callback<(E) -> Unit>): ListenerSubscription {
    val id = synchronized(listeners) {
      nextId += 1
      listeners[nextId] = listener
      nextId
    }
    return ListenerSubscription(Callback.native<() -> Unit> { synchronized(listeners) { listeners.remove(id) } })
  }

  fun emit(event: E) {
    val snapshot = synchronized(listeners) { listeners.values.toList() }
    for (listener in snapshot) listener.callAndForget(event)
  }
}
