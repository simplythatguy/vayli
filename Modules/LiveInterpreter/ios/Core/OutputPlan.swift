import Foundation

/// Which hardware output channels each translation voice feeds, for the requested output mode
/// and the ports the system actually opened. With several ports (multi-route), the I/O unit's
/// channels are the ports' channels concatenated in `currentRoute.outputs` order.
struct OutputPlan: Equatable {
  struct Port: Equatable {
    enum Kind: Equatable { case speaker, receiver, earbuds, other }
    let kind: Kind
    let channels: Int
  }

  enum Mode: Equatable { case splitEars, bothEars, earsAndSpeaker }

  /// Total hardware output channels.
  let channelCount: Int
  /// Gain per hardware channel for the owner's-language voice.
  let ownerGains: [Float]
  /// Gain per hardware channel for the other-language voice.
  let otherGains: [Float]
  let activeMode: Mode
  /// `earsAndSpeaker` was requested but earbuds and speaker were not both open.
  let isDualUnavailable: Bool

  static func make(ports: [Port], requested: Mode, ownerLeft: Bool, ownerGain: Float, otherGain: Float) -> OutputPlan {
    let total = max(1, ports.reduce(0) { $0 + max(1, $1.channels) })
    var start = 0
    var ranges: [(Port, Range<Int>)] = []
    for port in ports {
      let count = max(1, port.channels)
      ranges.append((port, start..<(start + count)))
      start += count
    }
    if requested == .earsAndSpeaker {
      let speaker = ranges.first { $0.0.kind == .speaker }?.1
      let ears = ranges.first { $0.0.kind == .earbuds }?.1
      if let speaker, let ears {
        var owner = [Float](repeating: 0, count: total)
        var other = [Float](repeating: 0, count: total)
        for channel in ears { owner[channel] = ownerGain }
        for channel in speaker { other[channel] = otherGain }
        return OutputPlan(channelCount: total, ownerGains: owner, otherGains: other, activeMode: .earsAndSpeaker, isDualUnavailable: false)
      }
      let fallback = make(ports: ports, requested: .splitEars, ownerLeft: ownerLeft, ownerGain: ownerGain, otherGain: otherGain)
      return OutputPlan(channelCount: fallback.channelCount, ownerGains: fallback.ownerGains, otherGains: fallback.otherGains,
                        activeMode: .splitEars, isDualUnavailable: true)
    }
    let main = ranges.first(where: { $0.0.kind == .earbuds })?.1 ?? ranges.first?.1 ?? 0..<1
    var owner = [Float](repeating: 0, count: total)
    var other = [Float](repeating: 0, count: total)
    if requested == .bothEars || main.count < 2 {
      for channel in main {
        owner[channel] = ownerGain
        other[channel] = otherGain
      }
      return OutputPlan(channelCount: total, ownerGains: owner, otherGains: other, activeMode: requested, isDualUnavailable: false)
    }
    let left = main.lowerBound
    let right = main.lowerBound + 1
    owner[ownerLeft ? left : right] = ownerGain
    other[ownerLeft ? right : left] = otherGain
    return OutputPlan(channelCount: total, ownerGains: owner, otherGains: other, activeMode: .splitEars, isDualUnavailable: false)
  }
}
