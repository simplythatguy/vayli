import Foundation

/// Adaptive jitter buffer for one translation stream. Same rules and constants as
/// src/live/playback.ts, which tools/live-probe/replay-policy.ts evaluated on recorded Gemini
/// timelines (250 ms chunks paced in real time, jitter of tens of ms, occasional stalls):
/// - speech arriving at an empty queue waits `cushionMs`; if the chunk before was speech too,
///   that was an underrun, and a hole under 400 ms (transport jitter) grows the cushion;
/// - steady speech shrinks the cushion slowly back to the minimum;
/// - a silent chunk is dropped while more than cushion + 100 ms is queued (shortens a pause);
/// - a backlog beyond the cushion plays faster, up to 1.25×.
struct JitterBuffer {
  struct Settings: Equatable {
    var startMs: Double
    var minMs: Double
    var maxMs: Double
    var growMs: Double
    var shrinkMs: Double
    var shrinkAfter: Int

    /// Shipped: 400 ms, the smallest cushion with no jitter holes over 18.6 min of recorded
    /// Gemini audio; growth added lag without removing holes there (docs/live-engine.md).
    static let shipped = Settings(startMs: 400, minMs: 400, maxMs: 400, growMs: 0, shrinkMs: 0, shrinkAfter: .max)
    /// Grows on jitter holes and shrinks when steady; same as ADAPTIVE_JITTER in src/live/playback.ts.
    static let adaptive = Settings(startMs: 120, minMs: 100, maxMs: 400, growMs: 80, shrinkMs: 10, shrinkAfter: 32)
  }

  enum Decision: Equatable {
    case drop
    case play(leadingMs: Double, rate: Double, underrun: Bool)
  }

  static let dropMarginMs = 100.0
  static let turnGapMs = 2000.0
  static let jitterGapMs = 400.0
  static let stretchStartMs = 600.0
  static let stretchFullMs = 1500.0
  static let maxStretch = 1.25

  let settings: Settings
  private(set) var cushionMs: Double
  private var steadyChunks = 0
  private var lastVoiced = false

  init(settings: Settings = .shipped) {
    self.settings = settings
    cushionMs = settings.startMs
  }

  /// `backlogMs`: audio queued ahead of this chunk. `silenceMs`: how long the queue has been empty.
  mutating func decide(backlogMs: Double, isVoiced: Bool, silenceMs: Double) -> Decision {
    let dry = backlogMs <= 0
    if silenceMs >= Self.turnGapMs { lastVoiced = false }
    if !isVoiced && backlogMs > cushionMs + Self.dropMarginMs {
      lastVoiced = false
      return .drop
    }
    let underrun = dry && isVoiced && lastVoiced
    if underrun && silenceMs < Self.jitterGapMs {
      cushionMs = min(settings.maxMs, cushionMs + settings.growMs)
      steadyChunks = 0
    } else if isVoiced && !dry {
      steadyChunks += 1
      if steadyChunks >= settings.shrinkAfter {
        cushionMs = max(settings.minMs, cushionMs - settings.shrinkMs)
        steadyChunks = 0
      }
    }
    lastVoiced = isVoiced
    let leading = dry && isVoiced ? cushionMs : 0
    return .play(leadingMs: leading, rate: Self.stretchRate(excessMs: max(0, backlogMs - cushionMs)), underrun: underrun)
  }

  static func stretchRate(excessMs: Double) -> Double {
    if excessMs <= stretchStartMs { return 1 }
    if excessMs >= stretchFullMs { return maxStretch }
    let rate = 1 + (excessMs - stretchStartMs) / (stretchFullMs - stretchStartMs) * (maxStretch - 1)
    return (rate * 20).rounded() / 20
  }
}
