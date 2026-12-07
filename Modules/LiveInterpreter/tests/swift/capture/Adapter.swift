import Foundation

/// The capture path exactly as AudioGraph wires it: the worker, its ring, and the engine-queue gate.
final class CaptureUnderTest {
  private let worker: CaptureWorker
  init(rate: Double, queue: DispatchQueue, generations: CaptureGenerations, deliver: @escaping ([Int16]) -> Void) {
    worker = CaptureWorker(inputRate: rate, queue: queue, generations: generations) { samples, _ in deliver(samples) }
  }
  func write(_ samples: UnsafePointer<Float>, count: Int, endMs: Double) { worker.ring.write(samples, count: count, endTimeMs: endMs) }
  func notify() { worker.notify() }
  func start() { worker.start() }
  func stop() { worker.stop() }
}

/// The ring alone, with a reader that drains everything at once.
final class RingUnderTest {
  private let ring: FloatRing
  private var scratch: [Float] = []
  init(capacity: Int) { ring = FloatRing(capacity: capacity) }
  func write(_ samples: UnsafePointer<Float>, count: Int, endMs: Double) { ring.write(samples, count: count, endTimeMs: endMs) }
  func readAll() -> Int { _ = ring.read(into: &scratch); return scratch.count }
}
