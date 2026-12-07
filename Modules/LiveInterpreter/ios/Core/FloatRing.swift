import Foundation
import os

/// Single-producer/single-consumer float buffer between the real-time audio thread and the
/// capture worker. Storage is allocated once; `write` never allocates. When the reader falls
/// behind by more than the capacity, the oldest samples are overwritten.
final class FloatRing {
  private let capacity: Int
  private let storage: UnsafeMutablePointer<Float>
  private let lock: UnsafeMutablePointer<os_unfair_lock>
  private var readIndex = 0
  private var writeIndex = 0
  private var latestHostTimeMs = 0.0

  init(capacity: Int) {
    self.capacity = capacity
    storage = .allocate(capacity: capacity)
    storage.initialize(repeating: 0, count: capacity)
    lock = .allocate(capacity: 1)
    lock.initialize(to: os_unfair_lock())
  }

  deinit {
    storage.deallocate()
    lock.deallocate()
  }

  /// Real-time safe. `endTimeMs` is the capture time of the last sample written.
  func write(_ samples: UnsafePointer<Float>, count: Int, endTimeMs: Double) {
    os_unfair_lock_lock(lock)
    for index in 0..<count {
      storage[writeIndex % capacity] = samples[index]
      writeIndex += 1
    }
    if writeIndex - readIndex > capacity { readIndex = writeIndex - capacity }
    latestHostTimeMs = endTimeMs
    os_unfair_lock_unlock(lock)
  }

  /// Everything written since the last read, with the capture time of its last sample.
  func read() -> (samples: [Float], endTimeMs: Double) {
    os_unfair_lock_lock(lock)
    let count = writeIndex - readIndex
    var samples = [Float](repeating: 0, count: count)
    for index in 0..<count { samples[index] = storage[(readIndex + index) % capacity] }
    readIndex = writeIndex
    let time = latestHostTimeMs
    os_unfair_lock_unlock(lock)
    return (samples, time)
  }
}
