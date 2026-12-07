import Foundation

/// Test aid for replayed input: mixes what the loudspeaker plays back into the "microphone"
/// stream, as a room would, so the echo handling can be measured without a phone.
final class EchoSimulator {
  let gain: Float
  let delayMs: Double
  private var segments: [(startMs: Double, samples: [Int16])] = []

  init(gain: Float, delayMs: Double = 30) {
    self.gain = gain
    self.delayMs = delayMs
  }

  /// `samples` (16 kHz) leave the loudspeaker starting at `startMs`.
  func add(startMs: Double, samples: [Int16]) {
    segments.append((startMs + delayMs, samples))
  }

  /// Adds the echo into `samples`, the 16 kHz input captured during the window ending at `endMs`.
  func mix(into samples: inout [Int16], endMs: Double) {
    let startMs = endMs - Double(samples.count) / 16
    for segment in segments {
      let offset = Int(((segment.startMs - startMs) * 16).rounded())
      for index in 0..<segment.samples.count {
        let target = offset + index
        if target < 0 { continue }
        if target >= samples.count { break }
        let mixed = Float(samples[target]) + Float(segment.samples[index]) * gain
        samples[target] = Int16(max(-32768, min(32767, mixed)))
      }
    }
    segments.removeAll { $0.startMs + Double($0.samples.count) / 16 < startMs }
  }
}
