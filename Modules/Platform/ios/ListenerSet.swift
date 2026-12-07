import Foundation
import NitroModules

/// Additive JS listeners for one event type. Listeners are snapshotted under the lock and called
/// outside it.
final class ListenerSet<Event> {
  private let lock = NSLock()
  private var listeners: [Int: any Callback<Event, Void>] = [:]
  private var nextId = 0

  func add(_ listener: any Callback<Event, Void>) -> PlatformSubscription {
    lock.lock()
    nextId += 1
    let id = nextId
    listeners[id] = listener
    lock.unlock()
    return PlatformSubscription(remove: Callback_void { [weak self] in self?.remove(id) })
  }

  var isEmpty: Bool {
    lock.lock()
    defer { lock.unlock() }
    return listeners.isEmpty
  }

  /// Queues the call on the JS thread; returns at once.
  func emit(_ event: Event) {
    for listener in snapshot() { listener.callAndForget(event) }
  }

  /// Runs every listener before returning. Only on the JS thread (the main thread in NitroUI).
  func emitSync(_ event: Event) {
    for listener in snapshot() { try? listener.callSync(event) }
  }

  private func snapshot() -> [any Callback<Event, Void>] {
    lock.lock()
    defer { lock.unlock() }
    return Array(listeners.values)
  }

  private func remove(_ id: Int) {
    lock.lock()
    listeners[id] = nil
    lock.unlock()
  }
}
