import Foundation

/// Rolling window of one latency stage with nearest-rank percentiles.
struct LatencyStats {
  private(set) var values: [Double] = []
  let capacity: Int

  init(capacity: Int = 50) {
    self.capacity = capacity
  }

  mutating func add(_ value: Double) {
    values.append(value)
    if values.count > capacity { values.removeFirst(values.count - capacity) }
  }

  func percentile(_ p: Double) -> Double {
    if values.isEmpty { return 0 }
    let sorted = values.sorted()
    let rank = Int((p / 100 * Double(sorted.count)).rounded(.up))
    return sorted[max(0, min(sorted.count - 1, rank - 1))]
  }
}
