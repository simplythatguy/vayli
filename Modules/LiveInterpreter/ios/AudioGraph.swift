import AVFoundation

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
    connectOutputs()
    if microphone != nil { try attachMicrophone() }
    engine.prepare()
    try engine.start()
    recorder?.tap(engine.mainMixerNode)
    ownerVoice.play()
    otherVoice.play()
    capture?.start()
    observer = NotificationCenter.default.addObserver(
      forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil
    ) { [weak self] _ in
      self?.queue.async {
        guard let self, !self.holdsRestarts else { return }
        self.restart()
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

  /// After an interruption or route change the engine stops; reconnect with the new formats.
  func restart() {
    let ownerInFlight = ownerVoice.takeInFlight()
    let otherInFlight = otherVoice.takeInFlight()
    capture?.stop()
    capture = nil
    engine.stop()
    if let sink {
      engine.detach(sink)
      self.sink = nil
    }
    connectOutputs()
    do {
      if deliver != nil { try attachMicrophone() }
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
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else { throw Failure.noMicrophone }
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
