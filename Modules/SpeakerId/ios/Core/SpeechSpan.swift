import Foundation

/// How much of a segment is speech, and how clean it is, from 10 ms frame energies. The engine's
/// segments come from its own voice activity, so this does not find speech; it trims the quiet edges
/// (the pre-roll before a word), measures the seconds of speech that an identity may rest on, and
/// estimates the signal-to-noise ratio so a noisy segment is not allowed to create or move a speaker.
struct SpeechSpan: Equatable {
  /// Samples to embed: the segment without its quiet edges.
  let range: Range<Int>
  /// 10 ms frames above the speech gate, in seconds.
  let speechSeconds: Double
  /// Median speech-frame level over the quietest decile, in dB.
  let snrDb: Double

  static let frame = 160
  /// A frame is speech when it is this far above the segment's quiet floor and above an absolute floor.
  static let gateDb = 12.0
  static let absoluteFloorDb = -55.0
  /// Kept on each side of the speech when trimming.
  static let marginFrames = 10

  static func measure(_ samples: ArraySlice<Float>) -> SpeechSpan {
    let base = samples.startIndex
    let frames = samples.count / frame
    guard frames > 0 else { return SpeechSpan(range: base..<base, speechSeconds: 0, snrDb: 0) }
    var levels = [Double](repeating: -120, count: frames)
    for f in 0..<frames {
      var energy: Double = 0
      for i in 0..<frame {
        let s = Double(samples[base + f * frame + i])
        energy += s * s
      }
      levels[f] = 10 * log10(max(energy / Double(frame), 1e-12))
    }
    let sorted = levels.sorted()
    let floor = sorted[min(sorted.count - 1, sorted.count / 10)]
    let gate = max(floor + gateDb, absoluteFloorDb)
    let speech = levels.indices.filter { levels[$0] >= gate }
    guard let first = speech.first, let last = speech.last else {
      return SpeechSpan(range: base..<base, speechSeconds: 0, snrDb: 0)
    }
    let speechLevels = speech.map { levels[$0] }.sorted()
    let median = speechLevels[speechLevels.count / 2]
    let start = base + max(0, first - marginFrames) * frame
    let end = min(samples.endIndex, base + (last + 1 + marginFrames) * frame)
    return SpeechSpan(
      range: start..<end,
      speechSeconds: Double(speech.count) * Double(frame) / Double(Fbank.sampleRate),
      snrDb: median - floor
    )
  }
}
