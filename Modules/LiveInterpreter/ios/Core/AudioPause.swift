import Foundation

/// When listening pauses for another app and when it resumes (change E3). Pure; the engine feeds it
/// the audio session's notifications and a periodic look at `isOtherAudioPlaying`.
///
/// - Another app that takes the audio (a call, a video, music) interrupts Ting's session: pause.
/// - Another app that mixes its sound with Ting's (no interruption) is still heard by the
///   microphone and would be translated as conversation: pause while it plays.
/// - Resume when iOS says the interruption ended with `shouldResume`, when the other sound has
///   stopped for `quietMs`, or when the owner comes back to Ting.
struct AudioPause: Equatable {
  enum Event: Equatable {
    case interruptionBegan
    case interruptionEnded(shouldResume: Bool)
    /// Sampled about twice a second while listening or paused.
    case otherAudio(playing: Bool, atMs: Double)
    case appBecameActive
  }

  enum Action: Equatable { case none, pause, resume }

  /// The other app's sound must have stopped this long before Ting takes the audio back.
  static let quietMs = 1500.0

  private(set) var isPaused = false
  private(set) var isInterrupted = false
  private var otherQuietSinceMs: Double?
  private var otherPlaying = false

  mutating func handle(_ event: Event) -> Action {
    switch event {
    case .interruptionBegan:
      isInterrupted = true
      return pause()
    case .interruptionEnded(let shouldResume):
      isInterrupted = false
      return shouldResume && !otherPlaying ? resume() : .none
    case .otherAudio(let playing, let atMs):
      otherPlaying = playing
      if playing {
        otherQuietSinceMs = nil
        return pause()
      }
      if otherQuietSinceMs == nil { otherQuietSinceMs = atMs }
      guard isPaused, let since = otherQuietSinceMs, atMs - since >= Self.quietMs else { return .none }
      return resume()
    case .appBecameActive:
      return isPaused && !otherPlaying ? resume() : .none
    }
  }

  /// The engine tried to take the audio back and the system refused (another app still holds it).
  mutating func resumeFailed() {
    isPaused = true
  }

  private mutating func pause() -> Action {
    if isPaused { return .none }
    isPaused = true
    return .pause
  }

  private mutating func resume() -> Action {
    guard isPaused else { return .none }
    isPaused = false
    isInterrupted = false
    return .resume
  }
}
