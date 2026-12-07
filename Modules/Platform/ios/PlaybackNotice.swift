import Foundation

/// Tells the rest of the app (the live interpreter) when a word or phrase is audible, so it can
/// treat that time like its own loudspeaker playback and keep it out of the translation.
///
/// Name: `TingPlatformPlayback`. `userInfo`:
/// - `active` (Bool): true when a sound starts, false when it ends or is stopped.
/// - `startMs`, `endMs` (Double): expected audible window in `ProcessInfo.systemUptime` ms, the
///   clock the live engine uses (`MonotonicClock`). On `active: false`, `endMs` is the real end.
/// - `audibleToMicrophone` (Bool): the output includes the loudspeaker or receiver.
enum PlaybackNotice {
  static let name = Notification.Name("TingPlatformPlayback")

  static func post(active: Bool, startMs: Double, endMs: Double, audibleToMicrophone: Bool) {
    NotificationCenter.default.post(name: name, object: nil, userInfo: [
      "active": active,
      "startMs": startMs,
      "endMs": endMs,
      "audibleToMicrophone": audibleToMicrophone,
    ])
  }

  static func nowMs() -> Double {
    ProcessInfo.processInfo.systemUptime * 1000
  }
}
