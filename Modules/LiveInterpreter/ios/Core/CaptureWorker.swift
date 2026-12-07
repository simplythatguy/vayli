import Foundation
import os

/// Which microphone capture may deliver audio. Every attach of the microphone (start, and each
/// restart after a route or format change) begins a new generation; stopping or restarting ends
/// it. Engine queue only.
///
/// A worker that is stopped can still be inside its loop, or have deliveries already queued on the
/// engine queue. Those carry the old generation and are refused here, on the queue, in order with
/// `end()`, so audio from one capture can never reach the chunker of the next.
final class CaptureGenerations {
  private(set) var current = 0
  private(set) var isOpen = false
  /// Deliveries refused because their capture had ended.
  private(set) var refused = 0

  func begin() -> Int {
    current += 1
    isOpen = true
    return current
  }

  func end() {
    current += 1
    isOpen = false
  }

  func admits(_ generation: Int) -> Bool {
    if isOpen && generation == current { return true }
    refused += 1
    return false
  }
}

/// Drains microphone audio from the real-time thread, converts it to 16 kHz 16-bit PCM and hands it
/// to the engine queue. The audio thread only calls `ring.write` and `notify`.
final class CaptureWorker {
  let ring: FloatRing
  let generation: Int
  private let signal = DispatchSemaphore(value: 0)
  private let resampler: StreamResampler
  private let queue: DispatchQueue
  private let generations: CaptureGenerations
  private let deliver: ([Int16], Double) -> Void
  /// Set by `stop` (engine queue), read by the worker thread on every wake.
  private let stopLock = NSLock()
  private var stopRequested = false
  private var scratch: [Float] = []

  /// On the engine queue: begins a new capture generation.
  init(inputRate: Double, queue: DispatchQueue, generations: CaptureGenerations, deliver: @escaping ([Int16], Double) -> Void) {
    ring = FloatRing(capacity: Int(inputRate) * 2)
    resampler = StreamResampler(inputRate: inputRate, outputRate: Double(LiveProtocol.inputSampleRate))
    self.queue = queue
    self.generations = generations
    self.deliver = deliver
    generation = generations.begin()
  }

  /// Called on the real-time thread after `ring.write`. A semaphore signal does not block.
  func notify() {
    signal.signal()
  }

  func start() {
    let thread = Thread { [self] in loop() }
    thread.name = "Ting capture"
    thread.qualityOfService = .userInteractive
    thread.start()
  }

  /// On the engine queue: ends this generation. Anything the worker still delivers is refused.
  func stop() {
    if generations.current == generation && generations.isOpen { generations.end() }
    stopLock.lock()
    stopRequested = true
    stopLock.unlock()
    signal.signal()
  }

  private var isStopped: Bool {
    stopLock.lock()
    defer { stopLock.unlock() }
    return stopRequested
  }

  private func loop() {
    while true {
      signal.wait()
      if isStopped { return }
      guard let endTimeMs = ring.read(into: &scratch) else { continue }
      let samples = resampler.process(scratch)
      if samples.isEmpty { continue }
      let generation = generation
      let generations = generations
      let deliver = deliver
      queue.async {
        guard generations.admits(generation) else { return }
        deliver(samples, endTimeMs)
      }
    }
  }
}
