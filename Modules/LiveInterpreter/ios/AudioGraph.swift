import AVFoundation
import os

/// The one AVAudioEngine: microphone → sink (no voice processing), and two translation voices →
/// main mixer → output. The output has `channelCount` channels: two for earbuds, or the speaker's
/// and the earbuds' channels together in dual-route mode, each voice writing only its own.
/// Rebuilds itself after a configuration change such as a new route.
final class AudioGraph {
  enum Failure: Error { case noMicrophone }

  let engine = AVAudioEngine()
  let ownerVoice: TranslationVoice
  let otherVoice: TranslationVoice
  var onRestartFailed: ((Error) -> Void)?
  var recorder: DebugAudioRecorder?
  /// After a restart; the argument is the in-flight audio re-queued, ms.
  var onRestarted: ((Double) -> Void)?
  /// Another recorder holds the microphone: its own audio session changes do not restart this graph
  /// (the engine restarts it once when the microphone is released). Engine queue only.
  var holdsRestarts = false

  private var deliver: (([Int16], Double) -> Void)?
  private var sink: AVAudioSinkNode?
  private var capture: CaptureWorker?
  /// Which capture may deliver: a stopped worker's late audio is refused on the engine queue.
  let captureGenerations = CaptureGenerations()
  private var observer: NSObjectProtocol?
  private let queue: DispatchQueue

  init(queue: DispatchQueue, ownerVoice: TranslationVoice, otherVoice: TranslationVoice) {
    self.queue = queue
    self.ownerVoice = ownerVoice
    self.otherVoice = otherVoice
    // Touch the input node before anything else is attached, so the engine's I/O unit is built with its
    // input enabled. Attached later, the iPhone 14 reported a 0 Hz input format and "input hw format invalid".
    let hardware = engine.inputNode.inputFormat(forBus: 0)
    Logger(subsystem: "com.simplythatguy.vayli", category: "engine").info(
      "graph made: input hw \(hardware.sampleRate, privacy: .public) Hz \(hardware.channelCount, privacy: .public) ch, permission \(String(describing: MicrophonePermission.status), privacy: .public), category \(AVAudioSession.sharedInstance().category.rawValue, privacy: .public)")
    ownerVoice.attach(to: engine)
    otherVoice.attach(to: engine)
  }

  /// Connects the voices and the mixer for the current hardware channel count.
  private func connectOutputs() {
    let channels = Int(ownerVoice.format.channelCount)
    if channels > 2 {
      let hardwareRate = engine.outputNode.outputFormat(forBus: 0).sampleRate
      let layout = AVAudioChannelLayout(layoutTag: kAudioChannelLayoutTag_DiscreteInOrder | UInt32(channels))!
      let format = AVAudioFormat(standardFormatWithSampleRate: hardwareRate > 0 ? hardwareRate : 48_000, channelLayout: layout)
      engine.connect(engine.mainMixerNode, to: engine.outputNode, format: format)
    } else {
      engine.connect(engine.mainMixerNode, to: engine.outputNode, format: nil)
    }
    ownerVoice.connect(in: engine)
    otherVoice.connect(in: engine)
  }

  /// Starts output, and the microphone when `microphone` is given. Delivery runs on the engine queue.
  func start(microphone: (([Int16], Double) -> Void)?) throws {
    deliver = microphone
    // The input node first: on the iPhone, an engine whose outputs are connected before the input node is
    // first touched builds an output-only I/O unit, and the input then reports a 0 Hz format.
    if microphone != nil { try attachMicrophone() }
    connectOutputs()
    engine.prepare()
    try engine.start()
    recorder?.tap(engine.mainMixerNode)
    ownerVoice.play()
    otherVoice.play()
    capture?.start()
    observer = NotificationCenter.default.addObserver(
      forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil
    ) { [weak self] _ in
      // The system stopped the engine just before this: the voices resume from what had played by now.
      let stoppedAtMs = MonotonicClock.nowMs()
      self?.queue.async {
        guard let self, !self.holdsRestarts else { return }
        self.restart(stoppedAtMs: stoppedAtMs)
      }
    }
  }

  func stop() {
    recorder?.finish()
    recorder = nil
    if let observer { NotificationCenter.default.removeObserver(observer) }
    observer = nil
    capture?.stop()
    capture = nil
    ownerVoice.stop()
    otherVoice.stop()
    engine.stop()
    if let sink {
      engine.detach(sink)
      self.sink = nil
    }
  }

  /// After an interruption or route change the engine stops; reconnect with the new formats. Each voice plays again
  /// what it had not played when the engine stopped (`stoppedAtMs`, now when nil), from the start of that syllable.
  func restart(stoppedAtMs: Double? = nil) {
    let stopMs = stoppedAtMs ?? MonotonicClock.nowMs()
    let ownerInFlight = ownerVoice.takeUnplayed(stoppedAtMs: stopMs)
    let otherInFlight = otherVoice.takeUnplayed(stoppedAtMs: stopMs)
    capture?.stop()
    capture = nil
    engine.stop()
    if let sink {
      engine.detach(sink)
      self.sink = nil
    }
    do {
      if deliver != nil { try attachMicrophone() }
      connectOutputs()
      engine.prepare()
      try engine.start()
      recorder?.tap(engine.mainMixerNode)
      ownerVoice.play()
      otherVoice.play()
      ownerVoice.requeue(ownerInFlight.items)
      otherVoice.requeue(otherInFlight.items)
      capture?.start()
      onRestarted?(ownerInFlight.ms + otherInFlight.ms)
    } catch {
      onRestartFailed?(error)
    }
  }

  private func attachMicrophone() throws {
    guard let deliver else { return }
    let input = engine.inputNode
    var format = input.outputFormat(forBus: 0)
    if format.sampleRate <= 0 || format.channelCount == 0 {
      // Fall back to the hardware's own input format (seen on the iPhone 14: output side 0 Hz, 2 channels).
      let hardware = input.inputFormat(forBus: 0)
      let rate = hardware.sampleRate > 0 ? hardware.sampleRate : AVAudioSession.sharedInstance().sampleRate
      let channels = hardware.channelCount > 0 ? hardware.channelCount : AVAudioChannelCount(max(1, AVAudioSession.sharedInstance().inputNumberOfChannels))
      if hardware.sampleRate > 0, hardware.channelCount > 0, rate > 0,
         let fallback = AVAudioFormat(standardFormatWithSampleRate: rate, channels: channels) { format = fallback }
    }
    guard format.sampleRate > 0, format.channelCount > 0 else {
      let session = AVAudioSession.sharedInstance()
      let inputs = session.currentRoute.inputs.map { "\($0.portType.rawValue)/\($0.portName)" }.joined(separator: ",")
      let outputs = session.currentRoute.outputs.map { "\($0.portType.rawValue)/\($0.portName)" }.joined(separator: ",")
      let available = (session.availableInputs ?? []).map { $0.portType.rawValue }.joined(separator: ",")
      Logger(subsystem: "com.simplythatguy.vayli", category: "engine").error(
        "no microphone format: rate \(format.sampleRate, privacy: .public) channels \(format.channelCount, privacy: .public) category \(session.category.rawValue, privacy: .public) mode \(session.mode.rawValue, privacy: .public) inputs [\(inputs, privacy: .public)] outputs [\(outputs, privacy: .public)] available [\(available, privacy: .public)] inputAvailable \(session.isInputAvailable, privacy: .public) hwRate \(session.sampleRate, privacy: .public) inChannels \(session.inputNumberOfChannels, privacy: .public)")
      throw Failure.noMicrophone
    }
    let worker = CaptureWorker(inputRate: format.sampleRate, queue: queue, generations: captureGenerations, deliver: deliver)
    let ring = worker.ring
    let rate = format.sampleRate
    let sink = AVAudioSinkNode { timestamp, frameCount, bufferList -> OSStatus in
      let buffers = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: bufferList))
      guard let first = buffers.first, let data = first.mData else { return noErr }
      let startMs = AVAudioTime.seconds(forHostTime: timestamp.pointee.mHostTime) * 1000
      let endMs = startMs + Double(frameCount) / rate * 1000
      ring.write(data.assumingMemoryBound(to: Float.self), count: Int(frameCount), endTimeMs: endMs)
      worker.notify()
      return noErr
    }
    engine.attach(sink)
    engine.connect(input, to: sink, format: format)
    self.sink = sink
    capture = worker
  }
}
