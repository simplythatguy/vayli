import AVFoundation
import PlatformTone

/// Whether the live interpreter is using the audio session, from its `TingLiveSessionActive`
/// notification (posted when it starts and stops using the session, and on a pause for another
/// app). Observed from the first time tone practice is created, which is at app start.
final class LiveSessionWatch {
  static let shared = LiveSessionWatch()
  private let lock = NSLock()
  private var active = false
  private var held = false
  private var listeners: [UUID: (Bool) -> Void] = [:]
  private var observer: NSObjectProtocol?

  private init() {
    observer = NotificationCenter.default.addObserver(forName: Notification.Name("TingLiveSessionActive"), object: nil, queue: nil) { [weak self] note in
      self?.update((note.userInfo?["active"] as? Bool) ?? false, held: (note.userInfo?["held"] as? Bool) ?? false)
    }
  }

  var isActive: Bool {
    lock.lock()
    defer { lock.unlock() }
    return active
  }

  /// Live listening is paused only while a recorder uses the microphone (`holdMicrophone`): it takes
  /// the audio session back afterwards, so the recorder must not deactivate it.
  var isHeld: Bool {
    lock.lock()
    defer { lock.unlock() }
    return held
  }

  func observe(_ listener: @escaping (Bool) -> Void) -> UUID {
    let id = UUID()
    lock.lock()
    listeners[id] = listener
    lock.unlock()
    return id
  }

  func remove(_ id: UUID) {
    lock.lock()
    listeners[id] = nil
    lock.unlock()
  }

  private func update(_ value: Bool, held: Bool) {
    lock.lock()
    active = value
    self.held = !value && held
    let snapshot = Array(listeners.values)
    lock.unlock()
    for listener in snapshot { listener(value) }
  }
}

/// Microphone authorization across iOS 16 (AVAudioSession) and iOS 17+ (AVAudioApplication).
enum MicrophoneAuthorization {
  static var status: MicrophoneAccess {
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

/// The audio session around one microphone attempt, when live listening is not running:
/// `.playAndRecord` in `.measurement` mode (no automatic gain or voice processing, which bend pitch),
/// the built-in microphone, output kept on A2DP earbuds or the loudspeaker. Released afterwards so
/// other apps' audio comes back.
enum ToneAudioSession {
  static func begin() throws {
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.playAndRecord, mode: .measurement, options: [.defaultToSpeaker, .allowBluetoothA2DP])
    try session.setActive(true)
    if let mic = session.availableInputs?.first(where: { $0.portType == .builtInMic }) {
      try? session.setPreferredInput(mic)
    }
  }

  /// Leaves the session alone when the live interpreter has taken it over meanwhile, or is holding
  /// it for this attempt (it re-activates the session itself; deactivating would let other apps'
  /// audio resume for a moment).
  static func end() {
    guard !LiveSessionWatch.shared.isActive, !LiveSessionWatch.shared.isHeld else { return }
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }
}

/// The learned range of the owner's voice, kept on the device (Application Support, not backed up).
enum ToneSpeakerStore {
  private static var url: URL? {
    guard let base = try? FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true) else { return nil }
    var directory = base.appendingPathComponent("TingTone", isDirectory: true)
    if !FileManager.default.fileExists(atPath: directory.path) {
      try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try? directory.setResourceValues(values)
    }
    return directory.appendingPathComponent("speaker.json")
  }

  static func load() -> TTSpeaker {
    guard let url, let data = try? Data(contentsOf: url),
          let values = try? JSONSerialization.jsonObject(with: data) as? [String: Double],
          let center = values["center"], let range = values["range"], let seconds = values["seconds"]
    else { return tt_speaker_default() }
    return TTSpeaker(centerSemitones: Float(center), rangeSemitones: Float(range), voicedSeconds: Float(seconds))
  }

  static func save(_ speaker: TTSpeaker) {
    guard let url else { return }
    let values = ["center": Double(speaker.centerSemitones), "range": Double(speaker.rangeSemitones), "seconds": Double(speaker.voicedSeconds)]
    guard let data = try? JSONSerialization.data(withJSONObject: values) else { return }
    try? data.write(to: url, options: .atomic)
  }

  static func reset() {
    guard let url else { return }
    try? FileManager.default.removeItem(at: url)
  }
}
