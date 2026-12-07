import Foundation

/// Speech level on a 0…1 scale over −60…0 dBFS, the same scale as `LevelEvent.inputLevel`.
enum AudioLevel {
  /// Level at or above which a 10 ms frame counts as voiced (about −45 dBFS).
  static let voiceThreshold = 0.25

  static func level(_ samples: ArraySlice<Int16>) -> Double {
    if samples.isEmpty { return 0 }
    var sum = 0.0
    for sample in samples {
      let value = Double(sample)
      sum += value * value
    }
    let rms = (sum / Double(samples.count)).squareRoot() / 32768
    if rms <= 0 { return 0 }
    let decibels = 20 * log10(rms)
    return min(1, max(0, (decibels + 60) / 60))
  }

  /// Sample offsets of the first and last voiced 10 ms frame, or nil when the audio is silent.
  static func voicedSpan(_ samples: [Int16], sampleRate: Int) -> Range<Int>? {
    let frame = sampleRate / 100
    var first = -1
    var last = -1
    var start = 0
    while start + frame <= samples.count {
      if level(samples[start..<(start + frame)]) >= voiceThreshold {
        if first < 0 { first = start }
        last = start + frame
      }
      start += frame
    }
    return first < 0 ? nil : first..<last
  }
}
