import Foundation

/// The one sound that is current, shared between the JS thread (play, stop, progress reads) and
/// the player's queue (start, finish). Every change goes through the lock.
final class PlaybackState {
  struct Current {
    let id: Int
    var durationMs: Double
    var estimated: Bool
    /// Uptime ms when the sound becomes audible; nil until the output has started.
    var startMs: Double?
  }

  private let lock = NSLock()
  private var current: Current?
  private var lastId = 0

  /// Makes a new play current. Returns its id and the id it replaced, if any.
  func begin(durationMs: Double, estimated: Bool) -> (id: Int, replaced: Int?) {
    lock.lock()
    defer { lock.unlock() }
    lastId += 1
    let replaced = current?.id
    current = Current(id: lastId, durationMs: durationMs, estimated: estimated, startMs: nil)
    return (lastId, replaced)
  }

  func isCurrent(_ id: Int) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return current?.id == id
  }

  func markStarted(_ id: Int, atMs: Double) {
    lock.lock()
    if current?.id == id { current?.startMs = atMs }
    lock.unlock()
  }

  func setDuration(_ id: Int, durationMs: Double, estimated: Bool) {
    lock.lock()
    if current?.id == id {
      current?.durationMs = durationMs
      current?.estimated = estimated
    }
    lock.unlock()
  }

  /// Ends `id` if it is still current. Returns whether it was.
  func end(_ id: Int) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    guard current?.id == id else { return false }
    current = nil
    return true
  }

  /// Ends whatever is current and returns its id.
  func endCurrent() -> Int? {
    lock.lock()
    defer { lock.unlock() }
    let id = current?.id
    current = nil
    return id
  }

  func snapshot() -> Current? {
    lock.lock()
    defer { lock.unlock() }
    return current
  }

  func progress(nowMs: Double) -> PlaybackProgress {
    guard let current = snapshot() else { return PlaybackProgress(id: 0, positionMs: 0, durationMs: 0) }
    let elapsed = current.startMs.map { max(0, nowMs - $0) } ?? 0
    return PlaybackProgress(id: Double(current.id), positionMs: min(elapsed, current.durationMs), durationMs: current.durationMs)
  }
}
