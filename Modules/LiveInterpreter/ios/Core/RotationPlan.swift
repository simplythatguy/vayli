import Foundation

/// When a connection rotation opens its replacement and when it switches the audio over
/// (docs/live-engine.md §1, "Connection rotation"). Measured with the real service:
/// - A resumed connection carries on from the session's last resumable point, so whatever the old
///   connection was still translating at that point is translated again ("After I finish cleaning,
///   After I finish cleaning"), and words said between that point and the switch can be lost.
/// - So the replacement is opened from a handle that arrived after the speaker stopped (600 ms
///   without voice, the end of an utterance) and the connection went quiet (no voiced audio or text
///   for 1 s): nothing is in flight in the state it resumes. Measured: both sessions rotated in the
///   pause between two paragraphs, with the whole translation and no repeat.
/// - If no such moment comes before the deadline (shortly before the server's `timeLeft` runs out),
///   it is opened from the latest handle anyway: a repeat is better than losing the connection.
/// - The switch itself waits for a pause of 150 ms, at most `switchMaxWaitMs`.
/// Pure: `TranslateSession` feeds it the clock, the speech state and its connection's events.
struct RotationPlan: Equatable {
  static let idleSpeechMs = 600.0
  static let idleOutputMs = 1000.0
  static let pauseMs = 150.0
  static let switchMaxWaitMs = 4000.0
  /// Without a `timeLeft`, wait this long for an idle moment.
  static let defaultWaitMs = 30_000.0
  /// Open the replacement at least this long before the server's deadline (setup is ~0.4 s).
  static let setupMarginMs = 2500.0

  /// A rotation is due (goAway or forced), with the time by which the replacement must be opened.
  private(set) var dueDeadlineMs: Double?
  /// The active connection's last voiced audio or text, and its latest resumable handle's arrival.
  var lastOutputMs = -Double.infinity
  var handleMs = -Double.infinity

  mutating func request(atMs: Double, timeLeftMs: Double?) {
    guard dueDeadlineMs == nil else { return }
    dueDeadlineMs = atMs + (timeLeftMs.map { max(0, $0 - Self.setupMarginMs) } ?? Self.defaultWaitMs)
  }

  /// Whether to open the replacement now. `unvoicedMs`: since the microphone's last voiced frame.
  func shouldOpen(nowMs: Double, unvoicedMs: Double) -> Bool {
    guard let deadline = dueDeadlineMs else { return false }
    if nowMs >= deadline { return true }
    let quietSince = max(nowMs - unvoicedMs, lastOutputMs)
    return unvoicedMs >= Self.idleSpeechMs && nowMs - lastOutputMs >= Self.idleOutputMs && handleMs > quietSince
  }

  mutating func opened() {
    dueDeadlineMs = nil
  }

  /// Whether a replacement that has been ready since `readyMs` takes over now.
  static func shouldSwitch(nowMs: Double, readyMs: Double, unvoicedMs: Double) -> Bool {
    unvoicedMs >= pauseMs || nowMs - readyMs >= switchMaxWaitMs
  }

  /// Whether a draining connection's event shows it still owes the translation of audio sent before
  /// the switch: voiced audio, output text, or input text not in its target language (its
  /// translation may still come). Input in its own target language owes nothing (`echoTargetLanguage`
  /// is off): measured, an English session hearing English held a drain open 3.1 s on input text alone,
  /// with 10 of the replacement's events waiting.
  static func owesOutput(_ event: ServerEvent, target: String) -> Bool {
    switch event {
    case .audio(let pcm): return AudioLevel.voicedSpan(pcm, sampleRate: LiveProtocol.outputSampleRate) != nil
    case .transcript(.output, _, _): return true
    case .transcript(_, let text, _):
      guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
      // A script that is neither (a mishearing) may still be translated.
      return ScriptFamily.of(text).languageFamily != LanguageFamily.of(target)
    default: return false
    }
  }
}
