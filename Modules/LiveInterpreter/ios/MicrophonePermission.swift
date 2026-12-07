import AVFoundation

/// Microphone authorization across iOS 16 (AVAudioSession) and iOS 17+ (AVAudioApplication).
enum MicrophonePermission {
  enum Status { case granted, denied, undetermined }

  static var status: Status {
    if #available(iOS 17.0, *) {
      switch AVAudioApplication.shared.recordPermission {
      case .granted: return .granted
      case .denied: return .denied
      default: return .undetermined
      }
    }
    switch AVAudioSession.sharedInstance().recordPermission {
    case .granted: return .granted
    case .denied: return .denied
    default: return .undetermined
    }
  }

  /// Shows the system prompt when undetermined. `completion` runs on an arbitrary queue.
  static func request(_ completion: @escaping (Bool) -> Void) {
    if #available(iOS 17.0, *) {
      AVAudioApplication.requestRecordPermission(completionHandler: completion)
    } else {
      AVAudioSession.sharedInstance().requestRecordPermission(completion)
    }
  }
}
