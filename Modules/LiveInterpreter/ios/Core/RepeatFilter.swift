import Foundation

/// Spots a session speaking the speaker's own words back instead of translating them.
///
/// Measured (tools/live-probe, ack-zh-spaced and ack-en-spaced): once a turn has mixed both
/// languages, a session stops keeping silent for speech already in its target language and repeats
/// it: after the owner's "yeah." inside a roommate's Chinese, the Chinese session said the
/// roommate's next four sentences back to them in Chinese, from the phone's speaker. Its output
/// transcript then copies the input transcript ("他说明天" while the input read "他说明天上午10").
/// The output text arrives 0.1–0.7 s before its audio, so the newest output piece tells what the
/// audio arriving now is.
struct RepeatFilter {
  /// Measured: a copied piece arrives 0.4–3.3 s after the input it copies; a phrase the model
  /// reuses from 4 s or more earlier is a translation that happens to share it (ack-turns: 我们应该).
  static let windowBeforeMs = 4000.0
  static let windowAfterMs = 500.0
  static let keepMs = 10_000.0

  private struct Input { let session: String; let family: String; let text: String; let atMs: Double }
  private var inputs: [Input] = []
  /// Per session target: the newest output piece copied the input.
  private(set) var repeating: [String: Bool] = [:]
  /// Per session target: units (Han characters or words) of that copied piece.
  private(set) var repeatUnits: [String: Int] = [:]
  /// The output piece behind the current state, for logs.
  private(set) var lastOutput: [String: String] = [:]

  /// An input-transcript piece (what was said), from either session.
  mutating func input(session: String, text: String, atMs: Double) {
    for run in ScriptRuns.split(text) {
      inputs.append(Input(session: session, family: run.family, text: ScriptRuns.normalized(run.text), atMs: atMs))
    }
    inputs.removeAll { atMs - $0.atMs > Self.keepMs }
  }

  /// An output-transcript piece of the session targeting `target`. A copy of two or more units
  /// starts a repeat; any piece that is not a copy ends it; a one-unit copy changes nothing.
  mutating func output(target: String, text: String, atMs: Double) {
    let family = LanguageFamily.of(target)
    let own = ScriptRuns.split(text).filter { $0.family == family }
    let units = own.reduce(0) { $0 + $1.units }
    guard units >= 1 else { return }
    let needle = ScriptRuns.normalized(own.map(\.text).joined())
    let sessions = Set(inputs.map(\.session))
    let copied = sessions.contains { session in
      let said = inputs
        .filter { $0.session == session && $0.family == family && $0.atMs >= atMs - Self.windowBeforeMs && $0.atMs <= atMs + Self.windowAfterMs }
        .map(\.text).joined()
      return said.contains(needle)
    }
    if copied && units < 2 { return }
    lastOutput[target] = text
    repeating[target] = copied
    repeatUnits[target] = copied ? units : 0
  }

  func isRepeating(target: String) -> Bool {
    repeating[target] ?? false
  }
}
