import Foundation

/// The `switching` tier of `earsAndSpeaker`: one output at a time, following whichever
/// translation has speech to play. The earbud carries the owner's language, the loudspeaker the
/// other language.
///
/// Rule when both have speech waiting: first come, first served. The output stays with the voice
/// that is playing until its speech has drained (plus a short hangover so a pause inside a
/// sentence does not flip the route); the other voice's audio waits, nothing is dropped, and its
/// backlog is then played up to 1.25× faster by the jitter buffer. Interrupting mid-sentence would
/// cost two switches and leave both listeners with half a sentence.
struct OutputSwitcher {
  enum Output: Equatable { case earbud, speaker }

  static let hangoverMs = 400.0

  private(set) var current: Output = .earbud
  private(set) var pending: Output?
  private var requestedAtMs = 0.0
  private var lastSpeechMs = -Double.infinity

  /// Returns the output to switch to, or nil to stay. `earbudSpeech` / `speakerSpeech`: the voice
  /// for that output has speech playing or waiting.
  mutating func update(nowMs: Double, earbudSpeech: Bool, speakerSpeech: Bool) -> Output? {
    if pending != nil { return nil }
    let currentHasSpeech = current == .earbud ? earbudSpeech : speakerSpeech
    let otherHasSpeech = current == .earbud ? speakerSpeech : earbudSpeech
    if currentHasSpeech {
      lastSpeechMs = nowMs
      return nil
    }
    guard otherHasSpeech, nowMs - lastSpeechMs >= Self.hangoverMs else { return nil }
    let target: Output = current == .earbud ? .speaker : .earbud
    pending = target
    requestedAtMs = nowMs
    return target
  }

  /// The new output is active. Returns how long the switch took.
  mutating func confirm(nowMs: Double) -> Double {
    guard let target = pending else { return 0 }
    current = target
    pending = nil
    lastSpeechMs = nowMs
    return nowMs - requestedAtMs
  }

  /// The switch was refused; stay where we are.
  mutating func cancel() {
    pending = nil
  }
}
