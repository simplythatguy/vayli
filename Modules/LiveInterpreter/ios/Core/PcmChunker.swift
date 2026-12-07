import Foundation

/// Collects 16-bit samples and hands out fixed-size upload chunks, tracking each chunk's
/// absolute sample index since the stream started.
final class PcmChunker {
  let chunkSize: Int
  private var pending: [Int16] = []
  private(set) var emittedSamples: Int64 = 0

  init(chunkSize: Int) {
    self.chunkSize = chunkSize
    pending.reserveCapacity(chunkSize * 2)
  }

  /// Appends samples and returns the complete chunks with their first sample index.
  func append(_ samples: [Int16]) -> [(start: Int64, samples: [Int16])] {
    pending.append(contentsOf: samples)
    var chunks: [(start: Int64, samples: [Int16])] = []
    while pending.count >= chunkSize {
      chunks.append((emittedSamples, Array(pending[0..<chunkSize])))
      pending.removeFirst(chunkSize)
      emittedSamples += Int64(chunkSize)
    }
    return chunks
  }
}
