import AVFoundation

/// player → time-pitch → main mixer → output, in its own AVAudioEngine (separate from the live
/// interpreter's engine; both play into the one app audio session). The time-pitch unit changes
/// speed with the pitch kept; at rate 1 it is bypassed so normal speed is bit-exact. The engine
/// runs only while a sound plays. All calls on the player's queue.
final class PlaybackGraph {
  /// The engine stopped underneath a sound (route or hardware change, interruption).
  var onStopped: (() -> Void)?

  private let engine = AVAudioEngine()
  private let player = AVAudioPlayerNode()
  private let timePitch = AVAudioUnitTimePitch()
  private var format: AVAudioFormat?
  private var observers: [NSObjectProtocol] = []
  private var recording: AVAudioFile?
  private var recordingURL: URL?

  init(queue: DispatchQueue) {
    engine.attach(player)
    engine.attach(timePitch)
    // Wider analysis windows smear consonants less when speech is slowed (default 8, max 32).
    timePitch.overlap = 16
    let center = NotificationCenter.default
    observers.append(center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { [weak self] _ in
      queue.async { self?.stoppedUnderneath() }
    })
    observers.append(center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { [weak self] note in
      guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
            AVAudioSession.InterruptionType(rawValue: raw) == .began else { return }
      queue.async { self?.stoppedUnderneath() }
    })
  }

  deinit {
    for observer in observers { NotificationCenter.default.removeObserver(observer) }
  }

  /// Connects for `format` (when it changed), sets the rate and starts the engine.
  func prepare(format: AVAudioFormat, rate: Double) throws {
    if self.format.map({ !$0.isEqual(format) }) ?? true {
      if engine.isRunning { engine.stop() }
      engine.disconnectNodeOutput(player)
      engine.disconnectNodeOutput(timePitch)
      engine.connect(player, to: timePitch, format: format)
      engine.connect(timePitch, to: engine.mainMixerNode, format: format)
      self.format = format
    }
    timePitch.rate = Float(rate)
    timePitch.pitch = 0
    timePitch.bypass = abs(rate - 1) < 0.001
    if !engine.isRunning {
      engine.prepare()
      try engine.start()
    }
    try startRecording()
  }

  func schedule(_ file: AVAudioFile, completion: @escaping () -> Void) {
    player.scheduleFile(file, at: nil, completionCallbackType: .dataPlayedBack) { _ in completion() }
  }

  func schedule(_ buffer: AVAudioPCMBuffer, completion: @escaping () -> Void) {
    player.scheduleBuffer(buffer, at: nil, options: [], completionCallbackType: .dataPlayedBack) { _ in completion() }
  }

  func play() {
    player.play()
  }

  /// Seconds from scheduling to the ear: the session's output latency and one I/O buffer.
  var outputLatency: TimeInterval {
    let session = AVAudioSession.sharedInstance()
    return session.outputLatency + session.ioBufferDuration
  }

  /// Stops the sound and the engine. The connections stay for the next play.
  func halt() {
    player.stop()
    if engine.isRunning { engine.stop() }
  }

  /// Diagnostics: records the main mixer's output into a WAV until called with nil. The tap goes on
  /// once the engine runs, so the file has the mixer's real output format.
  func record(to url: URL?) throws {
    if let file = recording {
      engine.mainMixerNode.removeTap(onBus: 0)
      if #available(iOS 18.0, *) { file.close() }
      recording = nil
    }
    recordingURL = url
    if engine.isRunning { try startRecording() }
  }

  private func startRecording() throws {
    guard let url = recordingURL, recording == nil else { return }
    let mixer = engine.mainMixerNode
    let format = mixer.outputFormat(forBus: 0)
    let settings: [String: Any] = [
      AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: format.sampleRate,
      AVNumberOfChannelsKey: format.channelCount, AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true,
    ]
    let file = try AVAudioFile(forWriting: url, settings: settings, commonFormat: .pcmFormatFloat32, interleaved: false)
    recording = file
    mixer.installTap(onBus: 0, bufferSize: 4096, format: format) { buffer, _ in
      try? file.write(from: buffer)
    }
  }

  private func stoppedUnderneath() {
    player.stop()
    if engine.isRunning { engine.stop() }
    onStopped?()
  }
}
