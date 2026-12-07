import Foundation

/// Turns 16 kHz microphone audio into what the listen control's five bars draw (`MeterEvent`).
///
/// Every 16 ms hop:
/// - Five band energies across the speech range (a 4th-order band-pass filter bank) and the
///   broadband energy, in dBFS.
/// - Each channel has its own noise floor: the minimum of its lightly smoothed energy over the last
///   ~3 s (minimum statistics). It falls to a quieter room within a second and rises to a louder one
///   within about 5 s, so a steady room sound (fan, fridge, traffic) rests at zero, while the dips
///   between syllables are too short to pull it up into the speech.
/// - Mapped to 0…1 in decibels: 0 at `margin` dB above the floor; 1 at `fullScaleDb` dBFS, or
///   `minSpan` dB above the bottom when the room is loud. The bottom follows the room, the top does
///   not, so loudness still shows: quiet speech stays low, normal speech a few metres away reaches
///   most of the range, a shout or a clap reaches the top.
/// - A fast attack and a slower release, so bars follow syllables without flickering.
/// - Bands are gated by voice: they open with the engine's voice detection and fall to zero when
///   nobody is speaking. The overall level is not gated.
/// - While the microphone is gated (the phone itself is speaking from its loudspeaker), nothing is
///   measured: values fall to zero and the floors hold still.
final class LevelMeter {
  struct Reading: Equatable {
    /// Five values 0…1 in display order (`displayOrder`), gated by voice.
    var bands: [Double]
    /// Broadband level 0…1 above the room's floor, not gated by voice.
    var level: Double
  }

  /// Band edges in Hz, low to high.
  static let bandEdges: [(Double, Double)] = [(90, 250), (250, 600), (600, 1400), (1400, 3000), (3000, 7000)]
  /// Which band each bar shows, left to right. Speech is strongest in the low bands, so the voice
  /// (90–250 Hz) sits in the centre with 250–600 and 600–1400 beside it, and the consonant bands
  /// (1.4–3 kHz, 3–7 kHz) at the edges: speech peaks in the middle and "s", "sh", "x" reach outwards.
  static let displayOrder = [3, 1, 0, 2, 4]

  static let hopSize = 256
  static let margin = 7.0
  static let fullScaleDb = -22.0
  static let minSpan = 30.0
  static let attackMs = 12.0
  static let releaseMs = 120.0
  static let gateAttackMs = 15.0
  static let gateReleaseMs = 90.0
  /// Energy is smoothed this much before mapping, so the noise of a narrow band does not flicker.
  static let energySmoothingMs = 10.0
  static let floorSmoothingMs = 60.0
  static let floorWindowHops = 31
  static let floorWindows = 6
  static let floorFallMs = 300.0
  static let floorRiseMs = 1200.0
  static let lowestFloorDb = -80.0
  static let highestFloorDb = -20.0
  private let sampleRate: Double
  private var filters: [[BandPass]]
  private var pending = [Int16]()
  private var channels: [Channel]
  private var gate = 0.0
  private(set) var hops = 0

  init(sampleRate: Double = 16000) {
    self.sampleRate = sampleRate
    filters = Self.bandEdges.map { low, high in
      [BandPass(low: low, high: high, sampleRate: sampleRate), BandPass(low: low, high: high, sampleRate: sampleRate)]
    }
    channels = (0...Self.bandEdges.count).map { _ in Channel() }
    pending.reserveCapacity(Self.hopSize)
  }

  /// Feeds samples. `isVoice` is the voice state for these samples; `isMuted(hopIndex)` says
  /// whether a hop (by its absolute index since start) falls inside a gated window.
  func process(_ samples: [Int16], isVoice: Bool, isMuted: (Int) -> Bool = { _ in false }) {
    var index = 0
    while index < samples.count {
      let take = min(Self.hopSize - pending.count, samples.count - index)
      pending.append(contentsOf: samples[index..<(index + take)])
      index += take
      if pending.count == Self.hopSize {
        hop(muted: isMuted(hops), isVoice: isVoice)
        pending.removeAll(keepingCapacity: true)
        hops += 1
      }
    }
  }

  var reading: Reading {
    Reading(bands: Self.displayOrder.map { Self.snap(channels[$0].value * gate) }, level: channels[Self.bandEdges.count].value)
  }

  /// Tiny values are 0, so a still meter reads exactly 0.
  static func snap(_ value: Double) -> Double { value < 0.005 ? 0 : value }

  /// Floors in dBFS (bands low to high, then broadband), for tests and logs.
  var floors: [Double] { channels.map(\.floor) }

  private func hop(muted: Bool, isVoice: Bool) {
    let hopMs = Double(Self.hopSize) / sampleRate * 1000
    var energies = [Double](repeating: 0, count: channels.count)
    for sample in pending {
      let x = Double(sample) / 32768
      for band in 0..<filters.count {
        let y = filters[band][1].process(filters[band][0].process(x))
        energies[band] += y * y
      }
      energies[filters.count] += x * x
    }
    for channel in 0..<channels.count {
      let decibels = 10 * log10(max(energies[channel] / Double(Self.hopSize), 1e-12))
      channels[channel].update(decibels: decibels, muted: muted, hopMs: hopMs)
    }
    let open = isVoice && !muted
    gate += ((open ? 1 : 0) - gate) * Self.coefficient(open ? Self.gateAttackMs : Self.gateReleaseMs, hopMs)
  }

  static func coefficient(_ timeConstantMs: Double, _ hopMs: Double) -> Double {
    1 - exp(-hopMs / timeConstantMs)
  }

  /// One channel: noise floor, mapping and envelope.
  private struct Channel {
    var value = 0.0
    var floor = LevelMeter.lowestFloorDb
    private var smoothed: Double?
    private var energy: Double?
    private var windowMin = Double.infinity
    private var windowHops = 0
    private var minima: [Double] = []

    mutating func update(decibels: Double, muted: Bool, hopMs: Double) {
      var target = 0.0
      if !muted {
        trackFloor(decibels, hopMs: hopMs)
        let power = pow(10, decibels / 10)
        let previous = energy ?? power
        let next = previous + (power - previous) * LevelMeter.coefficient(LevelMeter.energySmoothingMs, hopMs)
        energy = next
        let bottom = floor + LevelMeter.margin
        let top = max(bottom + LevelMeter.minSpan, LevelMeter.fullScaleDb)
        target = min(1, max(0, (10 * log10(max(next, 1e-12)) - bottom) / (top - bottom)))
      }
      let timeConstant = target > value ? LevelMeter.attackMs : LevelMeter.releaseMs
      value = LevelMeter.snap(value + (target - value) * LevelMeter.coefficient(timeConstant, hopMs))
    }

    private mutating func trackFloor(_ decibels: Double, hopMs: Double) {
      // Smooth in the power domain so the minimum is not a single quiet hop.
      let power = pow(10, decibels / 10)
      let previous = smoothed.map { pow(10, $0 / 10) } ?? power
      let next = previous + (power - previous) * LevelMeter.coefficient(LevelMeter.floorSmoothingMs, hopMs)
      let level = 10 * log10(max(next, 1e-12))
      let first = smoothed == nil
      smoothed = level
      windowMin = min(windowMin, level)
      windowHops += 1
      if windowHops == LevelMeter.floorWindowHops {
        minima.append(windowMin)
        if minima.count > LevelMeter.floorWindows { minima.removeFirst() }
        windowMin = .infinity
        windowHops = 0
      }
      let lowest = min(windowMin, minima.min() ?? .infinity)
      let goal = min(LevelMeter.highestFloorDb, max(LevelMeter.lowestFloorDb, lowest))
      if first {
        floor = goal
      } else {
        floor += (goal - floor) * LevelMeter.coefficient(goal < floor ? LevelMeter.floorFallMs : LevelMeter.floorRiseMs, hopMs)
      }
    }
  }
}

/// RBJ band-pass (constant 0 dB peak gain), Direct Form I. Two in series make one band.
struct BandPass {
  private let b0, b2, a1, a2: Double
  private var x1 = 0.0, x2 = 0.0, y1 = 0.0, y2 = 0.0

  init(low: Double, high: Double, sampleRate: Double) {
    let centre = (low * high).squareRoot()
    let q = centre / (high - low)
    let omega = 2 * Double.pi * centre / sampleRate
    let alpha = sin(omega) / (2 * q)
    let a0 = 1 + alpha
    b0 = alpha / a0
    b2 = -alpha / a0
    a1 = -2 * cos(omega) / a0
    a2 = (1 - alpha) / a0
  }

  mutating func process(_ x: Double) -> Double {
    let y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    return y
  }
}

/// Paces `MeterEvent`s at about 30 a second whatever the size of the audio deliveries.
struct MeterPacer {
  static let intervalMs = 1000.0 / 30
  private var nextMs = -Double.infinity

  /// True when an event is due at `nowMs`; schedules the next one.
  mutating func isDue(nowMs: Double) -> Bool {
    // A delivery up to 4 ms early counts, so 10 ms deliveries give an even 30 per second.
    guard nowMs >= nextMs - 4 else { return false }
    // Keep the cadence; after a stall start again from now rather than bursting to catch up.
    nextMs = nowMs - nextMs < Self.intervalMs ? nextMs + Self.intervalMs : nowMs + Self.intervalMs
    return true
  }
}
