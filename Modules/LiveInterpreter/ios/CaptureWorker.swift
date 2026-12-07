import Foundation

/// Drains microphone audio from the real-time thread, converts it to 16 kHz 16-bit PCM and
/// hands it to the engine queue. The audio thread only copies into `ring` and signals.
final class CaptureWorker {
  let ring: FloatRing
  private let signal = DispatchSemaphore(value: 0)
  private let resampler: StreamResampler
  private let deliver: ([Int16], Double) -> Void
  private var thread: Thread?
  private var running = false

  init(inputRate: Double, deliver: @escaping ([Int16], Double) -> Void) {
    ring = FloatRing(capacity: Int(inputRate) * 2)
    resampler = StreamResampler(inputRate: inputRate, outputRate: Double(LiveProtocol.inputSampleRate))
    self.deliver = deliver
  }

  /// Called on the real-time thread after `ring.write`.
  func notify() {
    signal.signal()
  }

  func start() {
    running = true
    let thread = Thread { [weak self] in self?.loop() }
    thread.name = "Ting capture"
    thread.qualityOfService = .userInteractive
    self.thread = thread
    thread.start()
  }

  func stop() {
    running = false
    signal.signal()
  }

  private func loop() {
    while true {
      signal.wait()
      if !running { return }
      let (floats, endTimeMs) = ring.read()
      if floats.isEmpty { continue }
      let samples = resampler.process(floats)
      if !samples.isEmpty { deliver(samples, endTimeMs) }
    }
  }
}
