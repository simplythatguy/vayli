import Foundation

/// The microphone path while the phone's own loudspeaker may be heard (docs/live-engine.md §4, "Echo" and
/// "Talk-over"). Every chunk is decided once:
/// - `clear`: nothing of the phone's is audible; every session hears it, the voice detector runs on it.
/// - `echo`: a session whose language is not the one playing would translate the phone's voice back, so it
///   hears silence instead; the voice detector skips the chunk (the phone's voice neither starts nor ends an
///   utterance). The session whose own language is playing hears it at once.
/// - `talk`: someone is talking over the loudspeaker (`TalkOverDetector`): every session hears it and the
///   voice detector runs on it, from `prerollMs` before the detected onset.
///
/// While a chunk is `echo`, it waits up to `lookaheadMs` before the gated sessions get it, so that a
/// talk-over decided up to that much later still reaches them from its first word. Only the gated sessions
/// wait; nothing waits when the loudspeaker is silent.
final class CaptureGate {
  enum Decision: Equatable { case clear, echo, talk }

  struct Chunk {
    let samples: [Int16]
    let start: Int64
    let fromMs: Double
    let toMs: Double
    /// Target languages of the voices audible from the loudspeaker during the chunk (the echo windows).
    let audible: [String]
    /// A word Ting itself plays aloud is audible: every session hears silence; talk-over does not apply.
    let ownPlayback: Bool
    fileprivate(set) var decision: Decision

    init(samples: [Int16], start: Int64, fromMs: Double, toMs: Double, audible: [String], ownPlayback: Bool) {
      self.samples = samples
      self.start = start
      self.fromMs = fromMs
      self.toMs = toMs
      self.audible = audible
      self.ownPlayback = ownPlayback
      decision = audible.isEmpty && !ownPlayback ? .clear : .echo
    }

    /// Whether this session hears silence for the chunk.
    func isSilenced(for target: String) -> Bool {
      switch decision {
      case .clear, .talk: return false
      case .echo: return ownPlayback || audible.contains { $0 != target }
      }
    }

    /// Whether the session already got the chunk when it was pushed (it is never silenced for it).
    func isImmediate(for target: String) -> Bool {
      !ownPlayback && !audible.contains { $0 != target }
    }
  }

  static let lookaheadMs = 300.0
  static let prerollMs = 200.0

  let detector: TalkOverDetector?
  private var waiting: [Chunk] = []
  /// Since the last onset, until the loudspeaker is no longer audible: later chunks are `talk`.
  private(set) var isTalking = false

  init(detector: TalkOverDetector?) {
    self.detector = detector
  }

  /// One chunk in, in order. Returns the chunks now decided, oldest first, and the onset when this chunk
  /// decided that someone is talking over the loudspeaker (the engine then stops the loudspeaker's voice).
  func push(_ incoming: Chunk) -> (decided: [Chunk], onset: TalkOverDetector.Onset?) {
    var chunk = incoming
    let onset = detector?.process(chunk.samples, startSample: chunk.start, startMs: chunk.fromMs)
    if chunk.audible.isEmpty { isTalking = false }
    var accepted: TalkOverDetector.Onset?
    if let onset, !chunk.ownPlayback, !chunk.audible.isEmpty || !waiting.isEmpty {
      accepted = onset
      isTalking = !chunk.audible.isEmpty
      let from = onset.atMs - Self.prerollMs
      for index in waiting.indices where waiting[index].toMs > from && !waiting[index].ownPlayback {
        waiting[index].decision = .talk
      }
      if !chunk.ownPlayback && chunk.decision == .echo { chunk.decision = .talk }
    }
    if isTalking && !chunk.ownPlayback && chunk.decision == .echo { chunk.decision = .talk }
    if detector == nil || (waiting.isEmpty && chunk.decision != .echo) || chunk.ownPlayback && waiting.isEmpty {
      return (waiting.isEmpty ? [chunk] : flush() + [chunk], accepted)
    }
    waiting.append(chunk)
    var decided: [Chunk] = []
    while let first = waiting.first, first.decision != .echo || first.ownPlayback || chunk.toMs - first.toMs >= Self.lookaheadMs {
      decided.append(waiting.removeFirst())
    }
    return (decided, accepted)
  }

  /// Everything still waiting, as decided now (stopping, or a pause).
  func flush() -> [Chunk] {
    defer { waiting.removeAll() }
    return waiting
  }

  var waitingCount: Int { waiting.count }
}
