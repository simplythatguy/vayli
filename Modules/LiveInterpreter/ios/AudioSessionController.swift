import AVFoundation
import UIKit

/// Configures the shared AVAudioSession and reports route changes, interruptions and the Mono
/// Audio setting. All callbacks run on `queue`.
///
/// - `splitEars` / `bothEars`: `.playAndRecord` with only `.allowBluetoothA2DP`. Bluetooth stays in
///   stereo A2DP (never HFP), the built-in microphone records, `.default` mode adds no voice
///   processing.
/// - `earsAndSpeaker`: `.multiRoute` with `.dualRoute` (iOS 26.2+), which Apple documents as
///   "simultaneous use of the built-in microphone/speaker and a secondary audio device"; it
///   requires `.allowBluetoothHFP`, so the earbuds run in mono HFP. Plain `.multiRoute` cannot do
///   this: its eligible outputs exclude Bluetooth and the speaker is only used when nothing else is
///   connected (AVAudioSessionTypes.h). Whether both outputs really opened is checked in
///   `currentRoute.outputs`; if not, the session falls back to the split configuration.
final class AudioSessionController {
  struct Activation {
    let ports: [OutputPlan.Port]
    let isDualRoute: Bool
  }

  var onRouteChange: (() -> Void)?
  var onInterruptionBegan: (() -> Void)?
  var onInterruptionEnded: ((_ shouldResume: Bool) -> Void)?
  /// The app came to the foreground (the owner is looking at Ting).
  var onAppActive: (() -> Void)?
  var onMediaServicesReset: (() -> Void)?

  private let queue: DispatchQueue
  private var observers: [NSObjectProtocol] = []
  private var volumeObservation: NSKeyValueObservation?
  var onVolumeChange: (() -> Void)?
  /// The system output volume (0…1): with the route, the key the talk-over detector's learned echo path is kept under.
  var outputVolume: Float { AVAudioSession.sharedInstance().outputVolume }
  private(set) var isMonoAudioEnabled = false

  init(queue: DispatchQueue) {
    self.queue = queue
  }

  func activate(wantsDualRoute: Bool) throws -> Activation {
    let session = AVAudioSession.sharedInstance()
    var isDualRoute = false
    if wantsDualRoute, #available(iOS 26.2, *) {
      do {
        try session.setCategory(.multiRoute, mode: .dualRoute, options: [.allowBluetoothHFP])
        if session.isEchoCancelledInputAvailable { try? session.setPrefersEchoCancelledInput(true) }
        try session.setActive(true)
        isDualRoute = Self.hasSpeakerAndEarbuds(Self.ports(session))
      } catch {
        isDualRoute = false
      }
      if !isDualRoute { try? session.setActive(false) }
    }
    if !isDualRoute {
      try session.setCategory(.playAndRecord, mode: .default, options: [.allowBluetoothA2DP])
      try session.setPreferredSampleRate(48_000)
      try session.setPreferredIOBufferDuration(0.005)
      try session.setActive(true)
    }
    if let builtIn = session.availableInputs?.first(where: { $0.portType == .builtInMic }) {
      try? session.setPreferredInput(builtIn)
    }
    observe()
    DispatchQueue.main.async { [weak self] in
      let enabled = UIAccessibility.isMonoAudioEnabled
      self?.queue.async {
        guard let self, self.isMonoAudioEnabled != enabled else { return }
        self.isMonoAudioEnabled = enabled
        self.onRouteChange?()
      }
    }
    return Activation(ports: Self.ports(session), isDualRoute: isDualRoute)
  }

  private(set) var isSpeakerOverridden = false

  /// Plays through the built-in loudspeaker (not the quiet receiver) instead of the earbud, or back.
  func setSpeakerOverride(_ speaker: Bool) throws {
    try AVAudioSession.sharedInstance().overrideOutputAudioPort(speaker ? .speaker : .none)
    isSpeakerOverridden = speaker
  }

  /// Earbuds are connected and in use. Normally read from the output route (with Automatic Ear
  /// Detection, buds out of the ears leave it). While the engine itself forces the loudspeaker,
  /// the earbuds stay visible as an available Bluetooth/headset input instead.
  func earbudsConnected() -> Bool {
    if Self.ports().contains(where: { $0.kind == .earbuds }) { return true }
    guard isSpeakerOverridden else { return false }
    let session = AVAudioSession.sharedInstance()
    return session.availableInputs?.contains { [.bluetoothHFP, .bluetoothLE, .headsetMic].contains($0.portType) } ?? false
  }

  /// Another app is playing sound that mixes with Ting's (a non-mixing app interrupts instead).
  static var isOtherAudioPlaying: Bool {
    AVAudioSession.sharedInstance().isOtherAudioPlaying
  }

  func deactivate() {
    if isSpeakerOverridden { try? setSpeakerOverride(false) }
    for observer in observers { NotificationCenter.default.removeObserver(observer) }
    observers.removeAll()
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  /// The open output ports, in the order their channels appear at the audio unit.
  static func ports(_ session: AVAudioSession = .sharedInstance()) -> [OutputPlan.Port] {
    session.currentRoute.outputs.map { port in
      let kind: OutputPlan.Port.Kind
      switch port.portType {
      case .builtInSpeaker: kind = .speaker
      case .builtInReceiver: kind = .receiver
      case .bluetoothA2DP, .bluetoothHFP, .bluetoothLE, .headphones, .usbAudio: kind = .earbuds
      default: kind = .other
      }
      return OutputPlan.Port(kind: kind, channels: port.channels?.count ?? (kind == .speaker ? 1 : 2))
    }
  }

  /// One line describing the session's route, for the console (diagnosing earbud detection on the phone).
  static func routeLine(_ session: AVAudioSession = .sharedInstance()) -> String {
    let outputs = session.currentRoute.outputs.map { "\($0.portType.rawValue)/\($0.portName)" }.joined(separator: ",")
    let inputs = session.currentRoute.inputs.map { "\($0.portType.rawValue)/\($0.portName)" }.joined(separator: ",")
    let available = (session.availableInputs ?? []).map { "\($0.portType.rawValue)/\($0.portName)" }.joined(separator: ",")
    return "out [\(outputs)] in [\(inputs)] available [\(available)] category \(session.category.rawValue) options \(session.categoryOptions.rawValue)"
  }

  static func hasSpeakerAndEarbuds(_ ports: [OutputPlan.Port]) -> Bool {
    ports.contains { $0.kind == .speaker } && ports.contains { $0.kind == .earbuds }
  }

  private func observe() {
    guard observers.isEmpty else { return }
    let center = NotificationCenter.default
    let session = AVAudioSession.sharedInstance()
    observers.append(center.addObserver(forName: AVAudioSession.routeChangeNotification, object: session, queue: nil) { [weak self] _ in
      self?.queue.async { self?.onRouteChange?() }
    })
    observers.append(center.addObserver(forName: AVAudioSession.interruptionNotification, object: session, queue: nil) { [weak self] note in
      guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
            let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
      switch type {
      case .began:
        self?.queue.async { self?.onInterruptionBegan?() }
      case .ended:
        let options = (note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt).map(AVAudioSession.InterruptionOptions.init(rawValue:)) ?? []
        self?.queue.async { self?.onInterruptionEnded?(options.contains(.shouldResume)) }
      @unknown default:
        break
      }
    })
    observers.append(center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { [weak self] _ in
      self?.queue.async { self?.onAppActive?() }
    })
    // The phone's volume changes how loud its own voice is at its microphone (talk-over re-learns the echo).
    volumeObservation = session.observe(\.outputVolume, options: [.new]) { [weak self] _, _ in
      self?.queue.async { self?.onVolumeChange?() }
    }
    observers.append(center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: session, queue: nil) { [weak self] _ in
      self?.queue.async { self?.onMediaServicesReset?() }
    })
    observers.append(center.addObserver(forName: UIAccessibility.monoAudioStatusDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
      let enabled = UIAccessibility.isMonoAudioEnabled
      self?.queue.async {
        self?.isMonoAudioEnabled = enabled
        self?.onRouteChange?()
      }
    })
  }
}
