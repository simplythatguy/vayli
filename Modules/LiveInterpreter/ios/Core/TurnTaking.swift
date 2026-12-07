import Foundation

/// `speakerTurns`: translations come from the one loudspeaker and never over a person talking.
/// A turn is over after `windowMs` without speech on the microphone (the phone's own playback is
/// excluded by the echo gate). 1 s: longer than most pauses inside a sentence (the voice-activity
/// hangover is 600 ms), short enough that the reply does not wait long. If the speaker pauses
/// longer and goes on, the translation already released keeps playing (it cannot be told apart
/// from the phone's own sound while it plays); anything not yet released keeps accumulating.
struct TurnTaking {
  static let windowMs = 1000.0

  private var lastSpeechMs = -Double.infinity

  mutating func heardSpeech(atMs: Double) {
    lastSpeechMs = max(lastSpeechMs, atMs)
  }

  func isTurnActive(nowMs: Double) -> Bool {
    nowMs - lastSpeechMs < Self.windowMs
  }

  /// Which held voice to release next: none while someone talks or a voice is playing; otherwise
  /// the one whose waiting speech is oldest.
  static func next(nowMs: Double, turnActive: Bool, anyPlaying: Bool, held: [(name: String, speechSinceMs: Double?)]) -> String? {
    if turnActive || anyPlaying { return nil }
    return held.compactMap { voice in voice.speechSinceMs.map { (voice.name, $0) } }.min { $0.1 < $1.1 }?.0
  }
}
