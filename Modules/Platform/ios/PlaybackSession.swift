import AVFoundation

/// The audio session around one sound.
///
/// `own`: nothing else in the app plays or records, so the player sets `.playback` (plays with the
/// ring switch on silent, ducks other apps' audio) and deactivates it afterwards so their audio
/// comes back. `shared`: the live interpreter runs the session (`.playAndRecord` or `.multiRoute`,
/// its own route and speaker override); the player plays through it untouched.
final class PlaybackSession {
  private var owned = false

  func begin(_ use: SessionUse) throws {
    guard use == .own else { return }
    let session = AVAudioSession.sharedInstance()
    if session.category != .playback || session.mode != .default || session.categoryOptions != [.duckOthers] {
      try session.setCategory(.playback, mode: .default, options: [.duckOthers])
    }
    try session.setActive(true)
    owned = true
  }

  /// Releases the session if this player set it up. If the live interpreter took the session over
  /// in the meantime (its category is not `.playback`), it is left alone.
  func end() {
    guard owned else { return }
    owned = false
    let session = AVAudioSession.sharedInstance()
    guard session.category == .playback else { return }
    try? session.setActive(false, options: .notifyOthersOnDeactivation)
  }

  /// Whether the current output can be heard by the built-in microphone (loudspeaker or receiver).
  static func isAudibleToMicrophone() -> Bool {
    AVAudioSession.sharedInstance().currentRoute.outputs.contains {
      $0.portType == .builtInSpeaker || $0.portType == .builtInReceiver
    }
  }
}
