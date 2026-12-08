// Interfaces of the iOS-only files (AVAudioSession/UIKit), for typechecking the engine on macOS.
import Foundation
final class AudioSessionController {
  struct Activation { let ports: [OutputPlan.Port]; let isDualRoute: Bool }
  var onRouteChange: (() -> Void)?
  var onInterruptionBegan: (() -> Void)?
  var onInterruptionEnded: ((_ shouldResume: Bool) -> Void)?
  var onAppActive: (() -> Void)?
  static var isOtherAudioPlaying: Bool { false }
  var onMediaServicesReset: (() -> Void)?
  var onVolumeChange: (() -> Void)?
  var outputVolume: Float { 1 }
  var isMonoAudioEnabled = false
  init(queue: DispatchQueue) {}
  func activate(wantsDualRoute: Bool) throws -> Activation { Activation(ports: [], isDualRoute: false) }
  func setSpeakerOverride(_ speaker: Bool) throws {}
  func earbudsConnected() -> Bool { false }
  func deactivate() {}
  static func ports() -> [OutputPlan.Port] { [] }
}
enum AudioRouteReader {
  static func current(plan: OutputPlan?, isMonoAudioEnabled: Bool, tier: SpeakerTier, tierDetail: String, switchMs: Double,
                      resolution: ModeResolver.Resolution?, requested: OutputMode, motion: HeadphoneMotionObserver.Reading = .init()) -> AudioRouteInfo {
    AudioRouteInfo(output: .none, outputName: "", isStereo: true, isMonoAudioEnabled: false, outputLatencyMs: 0, warning: .none, activeMode: .splitears, isEchoCancelledInput: false, speakerTier: tier, speakerTierDetail: tierDetail, routeSwitchMs: switchMs, budsInEar: nil, budsConfidence: nil, requestedMode: requested, isModeGuess: nil, modeReason: nil, budSide: nil, isHeadMotionActive: nil)
  }
}
enum MicrophonePermission {
  enum Status { case granted, denied, undetermined }
  static var status: Status { .granted }
  static func request(_ completion: @escaping (Bool) -> Void) {}
}
