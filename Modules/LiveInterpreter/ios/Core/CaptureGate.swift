import Foundation

/// The microphone path while the phone's own loudspeaker may be heard (docs/live-engine.md §4, "Echo" and
/// "Talk-over"). Every chunk is decided once:
/// - `clear`: nothing of the phone's is audible; every session hears it, the voice detector runs on it.
/// - `echo`: a session whose language is not the one playing would translate the phone's voice back, so it
///   hears silence instead; the voice detector skips the chunk (the phone's voice neither starts nor ends an
///   utterance). The session whose own language is playing hears it at once.
/// - `talk`: someone is talking over the loudspeaker (`TalkOverDetector`): every session hears it and the
///   voice detector runs on it, from `prerollMs` before the detected onset. While the loudspeaker is still
///   audible, what they hear is `cleaned`: the microphone with the phone's echo subtracted.
///
/// A voice over the loudspeaker is a stretch: from its onset, joined across pauses shorter than `gapMs`. The phone
/// keeps speaking through a stretch that ends within `reactionMaxMs` (a listener's 嗯 or 对 must not chop the
/// sentence the phone is saying); a stretch still going at `reactionMaxMs` is a reply, and the engine stops the
/// loudspeaker's voice (`Event.reply`).
///
/// While a chunk is `echo`, it waits up to `lookaheadMs` before the gated sessions get it, so that a
/// talk-over decided up to that much later still reaches them from its first word. A `talk` chunk heard over the
/// loudspeaker waits until its echo subtraction is final (the next chunk). Only the gated sessions wait; nothing
/// waits when the loudspeaker is silent.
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
    /// The microphone with the phone's echo subtracted, for a chunk decided while the loudspeaker was audible.
    fileprivate(set) var cleaned: [Int16]?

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

    /// What a gated session hears of a chunk it is not silenced for: a talker over the loudspeaker without the echo.
    var heard: [Int16] { decision == .talk ? cleaned ?? samples : samples }
  }

  enum Event: Equatable {
    /// Someone started talking over the loudspeaker; the phone keeps speaking.
    case started(TalkOverDetector.Onset)
    /// They went on past `reactionMaxMs`: the engine stops the loudspeaker's voice.
    case reply(TalkOverDetector.Onset)
    /// They stopped within it (a reaction): the phone spoke through it. `lengthMs`: onset to the last frame heard over it.
    case reaction(TalkOverDetector.Onset, lengthMs: Double)
  }

  static let lookaheadMs = 300.0
  static let prerollMs = 200.0
  /// The app's short-line bound (`ReactionSettings.maxSpeechMs`, the same 1.2 s the app holds a reaction's text).
  /// Corpus reactions (ASCEND lines made only of acknowledgement sounds, 212): voiced p50 400 ms, p99 980 ms, 1 over.
  static let reactionMaxMs = ReactionSettings.standard.maxSpeechMs
  /// A pause inside one stretch (measured in tests/swift/talkover: replies' frames over the speaker).
  static let gapMs = 300.0
  /// Speech in the cleaned microphone: the voice detector's level (`VoiceActivity`, −42 dBFS).
  static let voiceLevel = 0.3

  let detector: TalkOverDetector?
  let reactionMaxMs: Double
  let gapMs: Double
  private var waiting: [Chunk] = []
  private var stretch: (onset: TalkOverDetector.Onset, lastMs: Double, isReply: Bool)?
  /// The cleaned microphone has been looked at for speech up to this sample.
  private var checkedEnd: Int64 = 0
  /// A stretch is open (later chunks are `talk` while the loudspeaker is audible).
  var isTalking: Bool { stretch != nil }

  /// `reactionMaxMs`: 0 stops the loudspeaker at the onset (the rule before R7; measurement only).
  init(detector: TalkOverDetector?, reactionMaxMs: Double = CaptureGate.reactionMaxMs, gapMs: Double = CaptureGate.gapMs) {
    self.detector = detector
    self.reactionMaxMs = reactionMaxMs
    self.gapMs = gapMs
  }

  /// One chunk in, in order. Returns the chunks now decided, oldest first, and what the talker over the
  /// loudspeaker did (the engine stops the loudspeaker's voice on `reply`).
  func push(_ incoming: Chunk) -> (decided: [Chunk], events: [Event]) {
    var chunk = incoming
    var events: [Event] = []
    let onset = detector?.process(chunk.samples, startSample: chunk.start, startMs: chunk.fromMs)
    if let detector {
      // The talker goes on while the microphone, the phone's echo subtracted, still has speech in it (the detector's
      // excess frames mark onsets, not every frame of a voice under a louder echo).
      let from = max(checkedEnd, detector.cleanedEnd - 2 * Int64(chunk.samples.count))
      var voicedMs = -Double.infinity
      if stretch != nil, from < detector.cleanedEnd, let cleaned = detector.cleaned(from: from, count: Int(detector.cleanedEnd - from)) {
        var offset = 0
        while offset + VoiceActivity.frameSize <= cleaned.count {
          if AudioLevel.level(cleaned[offset..<(offset + VoiceActivity.frameSize)]) >= Self.voiceLevel {
            voicedMs = chunk.fromMs + Double(from + Int64(offset) - chunk.start) / 16
          }
          offset += VoiceActivity.frameSize
        }
      }
      checkedEnd = max(checkedEnd, detector.cleanedEnd)
      if var open = stretch {
        open.lastMs = max(open.lastMs, detector.lastExcessAtMs, voicedMs)
        stretch = open
      }
    }
    // After a reply the stretch lasts while the loudspeaker is audible. Before, it outlasts the phone's pauses between
    // phrases: a reply that runs across one still stops the phone's next words.
    if chunk.audible.isEmpty, stretch?.isReply == true { stretch = nil }
    if let onset, !chunk.ownPlayback, !chunk.audible.isEmpty || !waiting.isEmpty {
      let from = onset.atMs - Self.prerollMs
      for index in waiting.indices where waiting[index].toMs > from && !waiting[index].ownPlayback {
        waiting[index].decision = .talk
      }
      if stretch == nil {
        events.append(.started(onset))
        if !chunk.audible.isEmpty { stretch = (onset, onset.atMs, false) }
      }
      if chunk.decision == .echo { chunk.decision = .talk }
    }
    if let open = stretch, !open.isReply {
      if open.lastMs - open.onset.atMs >= reactionMaxMs {
        stretch?.isReply = true
        events.append(.reply(open.onset))
      } else if chunk.toMs - open.lastMs >= gapMs {
        stretch = nil
        events.append(.reaction(open.onset, lengthMs: open.lastMs + 10 - open.onset.atMs))
      }
    }
    if stretch != nil && !chunk.ownPlayback && chunk.decision == .echo { chunk.decision = .talk }
    guard let detector else { return ([chunk], events) }
    waiting.append(chunk)
    var decided: [Chunk] = []
    while var first = waiting.first {
      let ready: Bool
      switch first.decision {
      case .clear: ready = true
      case .echo: ready = first.ownPlayback || chunk.toMs - first.toMs >= Self.lookaheadMs
      case .talk: ready = first.audible.isEmpty || detector.isCleaned(upTo: first.start + Int64(first.samples.count))
      }
      guard ready else { break }
      waiting.removeFirst()
      if !first.audible.isEmpty { first.cleaned = detector.cleaned(from: first.start, count: first.samples.count) }
      decided.append(first)
    }
    return (decided, events)
  }

  /// Everything still waiting, as decided now (stopping, or a pause).
  func flush() -> [Chunk] {
    defer { waiting.removeAll() }
    return waiting.map { chunk in
      var chunk = chunk
      if !chunk.audible.isEmpty { chunk.cleaned = detector?.cleanedSoFar(from: chunk.start, count: chunk.samples.count) }
      return chunk
    }
  }

  var waitingCount: Int { waiting.count }
}
