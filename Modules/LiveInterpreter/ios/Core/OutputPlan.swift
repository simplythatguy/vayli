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

  /// The same channels with the two voices exchanged (the owner's language on the phone in `earsAndSpeaker`).
  func swappingVoices() -> OutputPlan {
    OutputPlan(channelCount: channelCount, ownerGains: otherGains, otherGains: ownerGains, activeMode: activeMode, isDualUnavailable: isDualUnavailable)
  }

  /// A voice whose place is `none` plays nowhere.
  func muting(owner: Bool, other: Bool) -> OutputPlan {
    OutputPlan(channelCount: channelCount,
               ownerGains: owner ? ownerGains.map { _ in 0 } : ownerGains,
               otherGains: other ? otherGains.map { _ in 0 } : otherGains,
               activeMode: activeMode, isDualUnavailable: isDualUnavailable)
  }

  /// Keeps one voice to one side of a stereo earbud port (`left`: its first channel). A mono earbud port (one AirPod
  /// in hands-free) and the other ports are left as they are.
  func keeping(ownerVoice: Bool, toLeft left: Bool, ports: [Port]) -> OutputPlan {
    var start = 0
    var gains = ownerVoice ? ownerGains : otherGains
    for port in ports {
      let count = max(1, port.channels)
      if port.kind == .earbuds && count >= 2 && start + 1 < gains.count {
        gains[left ? start + 1 : start] = 0
      }
      start += count
    }
    return OutputPlan(channelCount: channelCount, ownerGains: ownerVoice ? gains : ownerGains, otherGains: ownerVoice ? otherGains : gains,
                      activeMode: activeMode, isDualUnavailable: isDualUnavailable)
  }
}
