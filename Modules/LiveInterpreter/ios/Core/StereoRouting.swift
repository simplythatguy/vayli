import Foundation

/// Places one mono translation stream onto the hardware output channels with a gain per channel
/// (two channels for earbuds; more when the loudspeaker and earbuds are open together).
enum StereoRouting {
  static func route(_ mono: [Int16], gains: [Float]) -> [[Float]] {
    gains.map { gain in
      var channel = [Float](repeating: 0, count: mono.count)
      if gain != 0 {
        for index in 0..<mono.count { channel[index] = Float(mono[index]) / 32768 * gain }
      }
      return channel
    }
  }
}
