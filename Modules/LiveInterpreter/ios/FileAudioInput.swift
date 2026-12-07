import Foundation

/// Feeds a WAV file through the pipeline in real time, as if it were the microphone, then
/// a few seconds of silence so the translations can finish. Runs on the engine queue.
final class FileAudioInput {
  static let tailSeconds = 8.0

  private let samples: [Int16]
  private let queue: DispatchQueue
  private let chunkMs: Double
  private var timer: DispatchSourceTimer?
  private var startMs = 0.0
  private var delivered = 0

  init(path: String, queue: DispatchQueue, chunkMs: Double) throws {
    let audio = try WavDecoder.decode(Data(contentsOf: URL(fileURLWithPath: path)))
    if audio.sampleRate == LiveProtocol.inputSampleRate {
      samples = audio.samples
    } else {
      let floats = audio.samples.map { Float($0) / 32768 }
      samples = StreamResampler(inputRate: Double(audio.sampleRate), outputRate: Double(LiveProtocol.inputSampleRate)).process(floats)
    }
    self.queue = queue
    self.chunkMs = chunkMs
  }

  func start(deliver: @escaping ([Int16], Double) -> Void, finished: @escaping () -> Void) {
    startMs = MonotonicClock.nowMs()
    let total = samples.count + Int(Self.tailSeconds * Double(LiveProtocol.inputSampleRate))
    let timer = DispatchSource.makeTimerSource(flags: .strict, queue: queue)
    // 10 ms deliveries at most, like the microphone's, so the meter's 30 Hz cadence is even.
    timer.schedule(deadline: .now(), repeating: .milliseconds(Int(min(10, chunkMs / 2))), leeway: .milliseconds(1))
    timer.setEventHandler { [weak self] in
      guard let self else { return }
      let nowMs = MonotonicClock.nowMs()
      let due = min(total, Int((nowMs - self.startMs) * Double(LiveProtocol.inputSampleRate) / 1000))
      if due > self.delivered {
        let slice = (self.delivered..<due).map { $0 < self.samples.count ? self.samples[$0] : 0 }
        self.delivered = due
        deliver(slice, nowMs)
      }
      if self.delivered >= total {
        self.stop()
        finished()
      }
    }
    self.timer = timer
    timer.resume()
  }

  func stop() {
    timer?.cancel()
    timer = nil
  }
}
