import Foundation

/// One second-order IIR section (RBJ cookbook low-pass), Direct Form I.
final class Biquad {
  private let b0, b1, b2, a1, a2: Float
  private var x1: Float = 0, x2: Float = 0, y1: Float = 0, y2: Float = 0

  init(lowPass cutoff: Double, sampleRate: Double, q: Double) {
    let omega = 2 * Double.pi * cutoff / sampleRate
    let alpha = sin(omega) / (2 * q)
    let cosine = cos(omega)
    let a0 = 1 + alpha
    b0 = Float((1 - cosine) / 2 / a0)
    b1 = Float((1 - cosine) / a0)
    b2 = Float((1 - cosine) / 2 / a0)
    a1 = Float(-2 * cosine / a0)
    a2 = Float((1 - alpha) / a0)
  }

  func process(_ x: Float) -> Float {
    let y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    return y
  }
}
