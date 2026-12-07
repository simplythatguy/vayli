import Foundation
import NitroModules

/// Additive JS listeners for one event type. Add/remove come from JS; emit comes from the
/// engine queue. Listeners are snapshotted under the lock and called outside it.
final class ListenerSet<Event> {
  private let lock = NSLock()
  private var listeners: [Int: any Callback<Event, Void>] = [:]
  private var nextId = 0

  func add(_ listener: any Callback<Event, Void>) -> ListenerSubscription {
    lock.lock()
    nextId += 1
    let id = nextId
    listeners[id] = listener
    lock.unlock()
    return ListenerSubscription(remove: Callback_void { [weak self] in self?.remove(id) })
  }

  func emit(_ event: Event) {
    lock.lock()
    let snapshot = Array(listeners.values)
    lock.unlock()
    for listener in snapshot { listener.callAndForget(event) }
  }

  private func remove(_ id: Int) {
    lock.lock()
    listeners[id] = nil
    lock.unlock()
  }
}
