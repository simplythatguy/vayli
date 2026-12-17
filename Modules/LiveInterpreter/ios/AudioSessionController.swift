import AVFoundation
import os
import UIKit

/// Configures the shared AVAudioSession and reports route changes, interruptions and the Mono
/// Audio setting. All callbacks run on `queue`.
///
/// - Phone microphone (`splitEars`, `bothEars`, `speakerTurns`, `earsAndSpeaker` when not dual): `.playAndRecord`
///   with `.allowBluetoothA2DP` and `.allowBluetoothHFP`, the built-in microphone preferred, `.default` mode (no voice
///   processing). A2DP keeps the earbuds in stereo so left and right carry different languages. HFP is allowed only so
///   the earbuds' hands-free microphone stays listed in `availableInputs`: that is how the earbuds are seen while the
///   engine itself plays from the loudspeaker (the output route then shows only the speaker). Apple ranks a device's
///   HFP ports first when both options are set, so the output is checked after activation and on every route change:
///   if the earbuds play hands-free while the phone's microphone records, the HFP option is dropped for the rest of
///   the process (`keepEarbudsStereo`) and detection falls back to what was connected when the engine forced the
///   loudspeaker (`EarbudPresence`).
/// - AirPods microphone (`LiveConfig.inputSource` `airpods`): `.playAndRecord` with `.allowBluetoothHFP` only and the
///   headset's input preferred: hands-free in both directions, mono, the AirPods only.
/// - `earsAndSpeaker`: `.multiRoute` with `.dualRoute` (iOS 26.2+), which Apple documents as
///   "simultaneous use of the built-in microphone/speaker and a secondary audio device"; it
///   requires `.allowBluetoothHFP`, so the earbuds run in mono HFP. Plain `.multiRoute` cannot do
///   this: its eligible outputs exclude Bluetooth and the speaker is only used when nothing else is
///   connected (AVAudioSessionTypes.h). Whether both outputs really opened is checked in
///   `currentRoute.outputs`; if not, the session falls back to the phone-microphone configuration.
final class AudioSessionController {
  struct Activation {
    let ports: [OutputPlan.Port]
    let isDualRoute: Bool
    /// The microphone recording (`phone` when the AirPods' was asked for but not there).
    let input: AudioPlaces.Input
  }

  /// The argument names the system's reason, for the log.
  var onRouteChange: ((_ reason: String) -> Void)?
  var onInterruptionBegan: (() -> Void)?
  var onInterruptionEnded: ((_ shouldResume: Bool) -> Void)?
  /// The app came to the foreground (the owner is looking at Ting, or unlocked the phone with Ting open).
  var onAppActive: (() -> Void)?
  var onMediaServicesReset: (() -> Void)?

  private let queue: DispatchQueue
  private let log = Logger(subsystem: "com.simplythatguy.vayli", category: "engine")
  private var observers: [NSObjectProtocol] = []
  private var volumeObservation: NSKeyValueObservation?
  var onVolumeChange: (() -> Void)?
  /// The system output volume (0…1): with the route, the key the talk-over detector's learned echo path is kept under.
  var outputVolume: Float { AVAudioSession.sharedInstance().outputVolume }
  private(set) var isMonoAudioEnabled = false
  /// The phone-microphone session lists the earbuds' hands-free input (see the type doc). False for the rest of the
  /// process once a phone has put the earbuds' output in hands-free with it.
  private(set) var listsHandsFree = true
  /// The AirPods' microphone is recording.
  private(set) var isHandsFreeInput = false
  /// What was connected when the engine forced the loudspeaker; it counts only when hands-free is not listed.
  private var presence = EarbudPresence()

  init(queue: DispatchQueue) {
    self.queue = queue
  }

  func activate(wantsDualRoute: Bool, input: AudioPlaces.Input) throws -> Activation {
    let session = AVAudioSession.sharedInstance()
    defer {
      observe()
      watchMonoAudio()
    }
    if input == .airpods, try activateHandsFree(session) {
      return Activation(ports: Self.ports(session), isDualRoute: false, input: .airpods)
    }
    isHandsFreeInput = false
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
      try session.setCategory(.playAndRecord, mode: .default, options: phoneMicrophoneOptions)
      try session.setPreferredSampleRate(48_000)
      try session.setPreferredIOBufferDuration(0.005)
      // Asked before activating too, so the earbuds do not open hands-free first (refused before activation on
      // some versions; asked again below).
      preferBuiltInMicrophone(session)
      try session.setActive(true)
    }
    preferBuiltInMicrophone(session)
    if !isDualRoute { keepEarbudsStereo(session) }
    return Activation(ports: Self.ports(session), isDualRoute: isDualRoute, input: .phone)
  }

  private var phoneMicrophoneOptions: AVAudioSession.CategoryOptions {
    listsHandsFree ? [.allowBluetoothA2DP, .allowBluetoothHFP] : [.allowBluetoothA2DP]
  }

  /// The AirPods' microphone, hands-free both ways. False (the caller then sets the phone-microphone session up) when
  /// no headset input is listed or the system did not record from it.
  private func activateHandsFree(_ session: AVAudioSession) throws -> Bool {
    try session.setCategory(.playAndRecord, mode: .default, options: [.allowBluetoothHFP])
    try session.setActive(true)
    if let headset = session.availableInputs?.first(where: { Self.isHeadsetInput($0.portType) }) {
      try? session.setPreferredInput(headset)
    }
    isHandsFreeInput = session.currentRoute.inputs.contains { Self.isHeadsetInput($0.portType) }
    log.info("AirPods microphone \(self.isHandsFreeInput ? "recording" : "not available; the phone listens", privacy: .public): \(Self.routeLine(session), privacy: .public)")
    return isHandsFreeInput
  }

  private func preferBuiltInMicrophone(_ session: AVAudioSession) {
    if let builtIn = session.availableInputs?.first(where: { $0.portType == .builtInMic }),
       session.preferredInput?.portType != .builtInMic {
      try? session.setPreferredInput(builtIn)
    }
  }

  /// Phone microphone with the HFP option: if the earbuds play hands-free (mono) anyway, drop the option for the rest
  /// of the process and set the category again. Returns whether it did.
  @discardableResult
  private func keepEarbudsStereo(_ session: AVAudioSession) -> Bool {
    guard listsHandsFree, !isHandsFreeInput, session.category == .playAndRecord,
          session.currentRoute.outputs.contains(where: { $0.portType == .bluetoothHFP }) else { return false }
    log.info("earbuds play hands-free although the phone's microphone records; the hands-free option is dropped: \(Self.routeLine(session), privacy: .public)")
    listsHandsFree = false
    do {
      try session.setCategory(.playAndRecord, mode: .default, options: phoneMicrophoneOptions)
      preferBuiltInMicrophone(session)
    } catch {
      log.error("category without hands-free refused: \(error.localizedDescription, privacy: .public)")
    }
    return true
  }

  /// After every route change: the phone's microphone stays the input and the earbuds stay in A2DP while the phone
  /// listens (a newly connected headset can take both).
  private func keepPhoneMicrophone() {
    guard !isHandsFreeInput else { return }
    let session = AVAudioSession.sharedInstance()
    guard session.category == .playAndRecord || session.category == .multiRoute else { return }
    if keepEarbudsStereo(session) { return }
    if !session.currentRoute.inputs.contains(where: { $0.portType == .builtInMic }) {
      log.info("the input moved off the phone's microphone; asking for it again: \(Self.routeLine(session), privacy: .public)")
      preferBuiltInMicrophone(session)
    }
  }

  private func watchMonoAudio() {
    DispatchQueue.main.async { [weak self] in
      let enabled = UIAccessibility.isMonoAudioEnabled
      self?.queue.async {
        guard let self, self.isMonoAudioEnabled != enabled else { return }
        self.isMonoAudioEnabled = enabled
        self.onRouteChange?("mono audio")
      }
    }
  }

  var isSpeakerOverridden: Bool { presence.isOverridden }

  /// Plays through the built-in loudspeaker (not the quiet receiver) instead of the earbud, or back.
  func setSpeakerOverride(_ speaker: Bool) throws {
    let connected = earbudsConnected()
    try AVAudioSession.sharedInstance().overrideOutputAudioPort(speaker ? .speaker : .none)
    presence.override(speaker, connectedNow: connected)
  }

  /// Earbuds or headphones are connected, whatever plays now. On the output route when they play (with Automatic Ear
  /// Detection, buds out of the ears leave it); listed as a headset input while the engine forces the loudspeaker
  /// (the hands-free option, see the type doc); without that option, what was connected when the engine forced it,
  /// until a device leaves.
  func earbudsConnected() -> Bool {
    let session = AVAudioSession.sharedInstance()
    return presence.connected(onRoute: Self.ports(session).contains(where: { $0.kind == .earbuds }),
                              headsetListed: session.availableInputs?.contains(where: { Self.isHeadsetInput($0.portType) }) == true)
  }

  /// The AirPods' (or a headset's) microphone can record: listed as an input, or, while hands-free is not listed,
  /// Bluetooth earbuds are connected (AirPods always have one).
  func airpodsMicAvailable() -> Bool {
    let session = AVAudioSession.sharedInstance()
    if session.availableInputs?.contains(where: { Self.isHeadsetInput($0.portType) }) == true { return true }
    guard !listsHandsFree || session.category != .playAndRecord else { return false }
    let bluetooth = session.currentRoute.outputs.contains { [.bluetoothA2DP, .bluetoothHFP, .bluetoothLE].contains($0.portType) }
    return bluetooth || presence.connected(onRoute: false, headsetListed: false)
  }

  static func isHeadsetInput(_ port: AVAudioSession.Port) -> Bool {
    [.bluetoothHFP, .bluetoothLE, .headsetMic].contains(port)
  }

  /// Another app is playing sound that mixes with Ting's (a non-mixing app interrupts instead).
  static var isOtherAudioPlaying: Bool {
    AVAudioSession.sharedInstance().isOtherAudioPlaying
  }

  func deactivate() {
    if isSpeakerOverridden { try? setSpeakerOverride(false) }
    isHandsFreeInput = false
    presence.reset()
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
    let preferred = session.preferredInput.map { "\($0.portType.rawValue)" } ?? "-"
    return "out [\(outputs)] in [\(inputs)] available [\(available)] preferred \(preferred) category \(session.category.rawValue) mode \(session.mode.rawValue) options \(session.categoryOptions.rawValue)"
  }

  static func hasSpeakerAndEarbuds(_ ports: [OutputPlan.Port]) -> Bool {
    ports.contains { $0.kind == .speaker } && ports.contains { $0.kind == .earbuds }
  }

  private func observe() {
    guard observers.isEmpty else { return }
    let center = NotificationCenter.default
    let session = AVAudioSession.sharedInstance()
    observers.append(center.addObserver(forName: AVAudioSession.routeChangeNotification, object: session, queue: nil) { [weak self] note in
      let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
      let reason = raw.flatMap(AVAudioSession.RouteChangeReason.init(rawValue:))
      self?.queue.async {
        guard let self else { return }
        // A device left: without the hands-free listing, the remembered earbuds may be the one that left.
        if reason == .oldDeviceUnavailable { self.presence.deviceLeft() }
        self.keepPhoneMicrophone()
        self.onRouteChange?(Self.describe(reason))
      }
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
        self?.onRouteChange?("mono audio")
      }
    })
  }

  static func describe(_ reason: AVAudioSession.RouteChangeReason?) -> String {
    switch reason {
    case .newDeviceAvailable: return "new device"
    case .oldDeviceUnavailable: return "device gone"
    case .categoryChange: return "category change"
    case .override: return "override"
    case .wakeFromSleep: return "wake"
    case .noSuitableRouteForCategory: return "no route"
    case .routeConfigurationChange: return "configuration"
    case .unknown, .none: return "unknown"
    @unknown default: return "other"
    }
  }
}
