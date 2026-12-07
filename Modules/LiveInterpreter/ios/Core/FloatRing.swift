import Foundation
import os

/// Single-producer/single-consumer float ring between the real-time audio thread (the producer)
/// and the capture worker (the consumer). All storage is allocated once, in `init`.
///
/// The audio thread never waits, allocates or makes a system call:
/// - It only ever *tries* the lock. When the worker happens to be copying out at that moment, the
///   new samples go to a preallocated staging area that only the audio thread touches, and are
///   moved into the ring on its next callback.
/// - The worker never waits on the lock either (it spins on `trylock` and yields), so the lock never
///   has a waiter and the audio thread's unlock is a plain atomic store, never a kernel wake.
/// - The worker copies out into its own preallocated buffer; nothing is allocated while the lock is
///   held, which is held only for one or two `memcpy`s.
///
/// Why a try-lock and not atomics: the module deploys to iOS 16, and Swift's `Atomic` needs iOS 18.
/// When the worker falls more than `capacity` behind, the oldest samples are overwritten.
final class FloatRing {
  let capacity: Int
  private let storage: UnsafeMutablePointer<Float>
  private let lock: UnsafeMutablePointer<os_unfair_lock>
  // Shared, under `lock`.
  private var readIndex = 0
  private var writeIndex = 0
  private var latestEndMs = 0.0
  private var overwritten = 0
  // Audio thread only.
  private let staging: UnsafeMutablePointer<Float>
  private let stagingCapacity: Int
  private var stagedCount = 0
  private var stagedEndMs = 0.0
  private var stagingDropped = 0
  /// Callbacks that found the worker copying out and used the staging area (audio thread only).
  private(set) var contendedWrites = 0

  init(capacity: Int, stagingCapacity: Int = 8192) {
    self.capacity = capacity
    self.stagingCapacity = stagingCapacity
    storage = .allocate(capacity: capacity)
    storage.initialize(repeating: 0, count: capacity)
    staging = .allocate(capacity: stagingCapacity)
    staging.initialize(repeating: 0, count: stagingCapacity)
    lock = .allocate(capacity: 1)
    lock.initialize(to: os_unfair_lock())
  }

  deinit {
    storage.deallocate()
    staging.deallocate()
    lock.deallocate()
  }

  /// Real-time safe: never blocks, allocates or calls into the kernel. `endTimeMs` is the capture
  /// time of the last sample written.
  func write(_ samples: UnsafePointer<Float>, count: Int, endTimeMs: Double) {
    guard os_unfair_lock_trylock(lock) else {
      let room = stagingCapacity - stagedCount
      let kept = min(room, count)
      // Keep the newest that fits; a staging overflow would need the worker to hold the lock for
      // longer than the whole staging area (170 ms at 48 kHz), which a memcpy never does.
      if kept > 0 { (staging + stagedCount).update(from: samples + (count - kept), count: kept) }
      stagedCount += kept
      stagingDropped += count - kept
      stagedEndMs = endTimeMs
      contendedWrites += 1
      return
    }
    if stagedCount > 0 {
      append(staging, count: stagedCount)
      stagedCount = 0
    }
    append(samples, count: count)
    latestEndMs = endTimeMs
    os_unfair_lock_unlock(lock)
  }

  /// Under `lock`.
  private func append(_ samples: UnsafePointer<Float>, count: Int) {
    var source = samples
    var remaining = count
    // More than the whole ring in one go: only the newest `capacity` samples can survive.
    if remaining > capacity {
      source += remaining - capacity
      overwritten += remaining - capacity
      writeIndex += remaining - capacity
      remaining = capacity
    }
    while remaining > 0 {
      let slot = writeIndex % capacity
      let run = min(remaining, capacity - slot)
      (storage + slot).update(from: source, count: run)
      source += run
      remaining -= run
      writeIndex += run
    }
    if writeIndex - readIndex > capacity {
      overwritten += writeIndex - capacity - readIndex
      readIndex = writeIndex - capacity
    }
  }

  /// Worker thread: moves everything written since the last read into `buffer` (whose capacity is
  /// kept between calls, so steady-state reads allocate nothing). Returns the capture time of the
  /// last sample, or nil when nothing new was written.
  func read(into buffer: inout [Float]) -> Double? {
    while !os_unfair_lock_trylock(lock) { sched_yield() }
    let count = writeIndex - readIndex
    guard count > 0 else {
      os_unfair_lock_unlock(lock)
      buffer.removeAll(keepingCapacity: true)
      return nil
    }
    if buffer.capacity < capacity {
      // First read only: grow outside the lock, then copy.
      os_unfair_lock_unlock(lock)
      buffer.reserveCapacity(capacity)
      return read(into: &buffer)
    }
    let start = readIndex % capacity
    let first = min(count, capacity - start)
    buffer.removeAll(keepingCapacity: true)
    buffer.append(contentsOf: UnsafeBufferPointer(start: storage + start, count: first))
    if first < count { buffer.append(contentsOf: UnsafeBufferPointer(start: storage, count: count - first)) }
    readIndex = writeIndex
    let time = latestEndMs
    os_unfair_lock_unlock(lock)
    return time
  }

  /// Samples lost because the worker fell more than `capacity` behind (worker thread, under lock).
  var overwrittenSamples: Int {
    while !os_unfair_lock_trylock(lock) { sched_yield() }
    defer { os_unfair_lock_unlock(lock) }
    return overwritten
  }
}
