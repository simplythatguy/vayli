import Foundation

/// Remembers when translated speech is audible from the phone's loudspeaker, so microphone
/// audio captured then is not sent to the session that would translate it back (unless someone talks
/// over it: `CaptureGate`). Captions are judged by their text (`EchoText`), not by these windows.
/// Times are monotonic ms at the ear (output latency included).
struct EchoGate {
  /// Room echo and decay after the speaker stops.
  static let tailMs = 300.0

  private(set) var windows: [(start: Double, end: Double)] = []

  mutating func addPlayback(startMs: Double, endMs: Double) {
    if let last = windows.last, startMs <= last.end + Self.tailMs {
      windows[windows.count - 1].end = max(last.end, endMs)
    } else {
      windows.append((startMs, endMs))
    }
    if windows.count > 64 { windows.removeFirst(windows.count - 64) }
  }

  /// The sound stopped early (the player reported its real end): nothing after `atMs` is audible.
  mutating func close(atMs: Double) {
    windows.removeAll { $0.start >= atMs }
    if let last = windows.last, last.end > atMs { windows[windows.count - 1].end = atMs }
  }

  /// Whether audio captured during `fromMs..<toMs` may contain the speaker's playback.
  func overlapsPlayback(fromMs: Double, toMs: Double) -> Bool {
    windows.contains { fromMs < $0.end + Self.tailMs && toMs > $0.start }
  }
}
