import Foundation

/// The most recent microphone audio (16 kHz mono), addressed by absolute sample index, for clips.
final class MicRingBuffer {
  private var storage: [Int16]
  private(set) var totalWritten: Int64 = 0

  init(seconds: Int, sampleRate: Int) {
    storage = [Int16](repeating: 0, count: seconds * sampleRate)
  }

  func append(_ samples: [Int16]) {
    for sample in samples {
      storage[Int(totalWritten % Int64(storage.count))] = sample
      totalWritten += 1
    }
  }

  /// The oldest absolute sample still held.
  var oldestSample: Int64 { max(0, totalWritten - Int64(storage.count)) }

  /// Samples in `start..<end` that are still held, or nil when the range has been overwritten.
  func extract(start: Int64, end: Int64) -> [Int16]? {
    let oldest = max(0, totalWritten - Int64(storage.count))
    let from = max(start, oldest)
    let to = min(end, totalWritten)
    if from >= to { return nil }
    return (from..<to).map { storage[Int($0 % Int64(storage.count))] }
  }
}
