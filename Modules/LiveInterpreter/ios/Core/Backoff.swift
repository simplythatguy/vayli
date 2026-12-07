import Foundation

/// Reconnect delays: 250 ms doubling to 8 s, with ±20 % jitter so both sessions do not retry in lockstep.
enum Backoff {
  static let base = 0.25
  static let cap = 8.0

  /// `jitter` is a uniform random value in 0…1.
  static func delay(attempt: Int, jitter: Double) -> Double {
    let exponential = min(cap, base * pow(2, Double(max(0, attempt))))
    return exponential * (0.8 + 0.4 * jitter)
  }
}
