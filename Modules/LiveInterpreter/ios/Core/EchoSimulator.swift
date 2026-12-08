import Foundation

/// Test aid for replayed input: mixes what the loudspeaker plays back into the "microphone"
/// stream, as a room would, so the echo handling can be measured without a phone. It hears what the
/// loudspeaker really plays: audio taken back off the player (a pause for talk-over) is cut.
final class EchoSimulator {
  let gain: Float
  let delayMs: Double
  private let played = LoudspeakerReference()

  init(gain: Float, delayMs: Double = 30) {
    self.gain = gain
    self.delayMs = delayMs
  }

  /// `samples` (16 kHz) leave the loudspeaker starting at `startMs`.
  func add(startMs: Double, samples: [Int16]) {
    played.add(samples, startMs: startMs)
  }

  /// Nothing after `afterMs` leaves the loudspeaker.
  func cut(afterMs: Double) {
    played.cut(afterMs: afterMs)
  }

  /// Adds the echo into `samples`, the 16 kHz input captured during the window ending at `endMs`.
  func mix(into samples: inout [Int16], endMs: Double) {
    played.mix(into: &samples, endMs: endMs, gain: gain, delayMs: delayMs)
    played.prune(beforeMs: endMs - delayMs - Double(samples.count) / 16 - 1000)
  }
}
