import Foundation

enum Vector {
  static func dot(_ a: [Float], _ b: [Float]) -> Float {
    var sum: Float = 0
    for i in 0..<min(a.count, b.count) { sum += a[i] * b[i] }
    return sum
  }

  static func normalized(_ v: [Float]) -> [Float] {
    let norm = max(sqrtf(dot(v, v)), 1e-9)
    return v.map { $0 / norm }
  }

  /// Unit vector between `a` and `b`, `t` of the way from `a` to `b` (linear, then normalised).
  static func blend(_ a: [Float], _ b: [Float], _ t: Float) -> [Float] {
    normalized(zip(a, b).map { (1 - t) * $0 + t * $1 })
  }
}
