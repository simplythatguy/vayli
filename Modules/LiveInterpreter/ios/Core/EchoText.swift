import Foundation

/// Recognises source captions that are the microphone hearing the loudspeaker: a fragment that
/// appears inside what the speaker played in the last few seconds. Measured on the simulator echo
/// run: echo captions arrive up to ~3 s after the playback, as fragments of the played text.
struct EchoText {
  static let windowMs = 8000.0
  private var played: [(atMs: Double, text: String)] = []

  /// Translation text that is being played from the loudspeaker.
  mutating func played(_ text: String, atMs: Double) {
    played.append((atMs, Self.normalized(text)))
    played.removeAll { atMs - $0.atMs > Self.windowMs }
  }

  func isEcho(_ fragment: String, atMs: Double) -> Bool {
    let needle = Self.normalized(fragment)
    guard needle.count >= 2 else { return false }
    return played.contains { atMs - $0.atMs <= Self.windowMs && $0.text.contains(needle) }
  }

  static func normalized(_ text: String) -> String {
    String(text.lowercased().unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }.map(Character.init))
  }
}
