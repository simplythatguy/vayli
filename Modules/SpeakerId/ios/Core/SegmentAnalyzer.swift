import Foundation

/// Turns one segment of 16 kHz audio into what the book needs: the speech span, a whole-segment
/// embedding and, for long segments, one embedding per window (to notice two people in one segment).
/// Not thread-safe; used from one serial queue.
final class SegmentAnalyzer {
  let embedder: Embedder
  /// Embeddings computed and the time they took (fbank + model), for the stats.
  private(set) var embeddings = 0
  private(set) var embedMs: [Double] = []

  /// Segments longer than this (speech) also get windowed embeddings.
  static let windowedAboveSeconds = 4.0
  static let windowSeconds = 2.0

  init(embedder: Embedder) {
    self.embedder = embedder
  }

  func observe(_ samples: ArraySlice<Float>, startMs: Double, endMs: Double, hints: SegmentContext) throws -> Observation {
    let span = SpeechSpan.measure(samples)
    let speech = samples[span.range]
    var observation = Observation(
      embedding: nil, windows: [], speechSeconds: span.speechSeconds, snrDb: span.snrDb,
      startMs: startMs, endMs: endMs, hints: hints)
    guard !speech.isEmpty else { return observation }
    observation.embedding = try timed { try embedder.embed(speech) }
    if span.speechSeconds > Self.windowedAboveSeconds {
      let size = Int(Self.windowSeconds * Double(Fbank.sampleRate))
      var start = speech.startIndex
      while start + size <= speech.endIndex {
        if let window = try timed({ try embedder.embed(speech[start..<(start + size)]) }) {
          observation.windows.append(window)
        }
        start += size
      }
    }
    return observation
  }

  private func timed(_ work: () throws -> [Float]?) rethrows -> [Float]? {
    let started = DispatchTime.now().uptimeNanoseconds
    let result = try work()
    if result != nil {
      embeddings += 1
      embedMs.append(Double(DispatchTime.now().uptimeNanoseconds - started) / 1e6)
      if embedMs.count > 500 { embedMs.removeFirst(embedMs.count - 500) }
    }
    return result
  }
}
