import Foundation

/// Converts a continuous float stream (−1…1) at the hardware rate to 16-bit PCM at a lower rate.
/// A two-stage Butterworth low-pass removes content above the new Nyquist frequency, then
/// linear interpolation picks output samples. State carries across calls, so chunk edges are seamless.
final class StreamResampler {
  private let step: Double
  private let filters: [Biquad]
  private var position: Double = 0
  private var previous: Float = 0

  init(inputRate: Double, outputRate: Double) {
    step = inputRate / outputRate
    let cutoff = min(outputRate * 0.45, inputRate * 0.45)
    filters = inputRate > outputRate
      ? [Biquad(lowPass: cutoff, sampleRate: inputRate, q: 0.5412), Biquad(lowPass: cutoff, sampleRate: inputRate, q: 1.3066)]
      : []
  }

  func process(_ input: UnsafeBufferPointer<Float>) -> [Int16] {
    var output: [Int16] = []
    output.reserveCapacity(Int(Double(input.count) / step) + 2)
    for raw in input {
      var sample = raw
      for filter in filters { sample = filter.process(sample) }
      // Emit every output sample whose position falls between `previous` (index -1) and `sample` (index 0).
      while position <= 0 {
        let fraction = Float(position + 1)
        let value = previous + (sample - previous) * fraction
        output.append(Int16(max(-32768, min(32767, (value * 32767).rounded()))))
        position += step
      }
      position -= 1
      previous = sample
    }
    return output
  }

  func process(_ input: [Float]) -> [Int16] {
    input.withUnsafeBufferPointer { process($0) }
  }
}
