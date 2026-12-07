import AVFoundation
import NitroModules

/// Where an attempt's audio comes from: the microphone, or a WAV played in real time (testing).
/// Both deliver 16 kHz mono float samples on the caller's queue.
protocol ToneInput: AnyObject {
  func start(deliver: @escaping ([Float]) -> Void) throws
  func stop()
}

private let toneFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false)!

/// The built-in microphone through its own `AVAudioEngine`. The tap's buffers are resampled to
/// 16 kHz and handed to `queue`; nothing is written to disk.
final class ToneMicrophone: ToneInput {
  private let queue: DispatchQueue
  private let engine = AVAudioEngine()
  private var converter: AVAudioConverter?
  private var running = false

  init(queue: DispatchQueue) {
    self.queue = queue
  }

  func start(deliver: @escaping ([Float]) -> Void) throws {
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else { throw RuntimeError("No microphone input") }
    guard let converter = AVAudioConverter(from: format, to: toneFormat) else { throw RuntimeError("Cannot convert microphone audio") }
    self.converter = converter
    let queue = self.queue
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
      guard let samples = Self.convert(buffer, with: converter) else { return }
      queue.async { deliver(samples) }
    }
    engine.prepare()
    do {
      try engine.start()
    } catch {
      input.removeTap(onBus: 0)
      throw error
    }
    running = true
  }

  func stop() {
    guard running else { return }
    running = false
    engine.inputNode.removeTap(onBus: 0)
    engine.stop()
  }

  /// Streams through the converter: `.noDataNow` keeps its filter state between buffers.
  private static func convert(_ buffer: AVAudioPCMBuffer, with converter: AVAudioConverter) -> [Float]? {
    let ratio = toneFormat.sampleRate / buffer.format.sampleRate
    let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 64
    guard let out = AVAudioPCMBuffer(pcmFormat: toneFormat, frameCapacity: capacity) else { return nil }
    var fed = false
    var error: NSError?
    converter.convert(to: out, error: &error) { _, status in
      if fed {
        status.pointee = .noDataNow
        return nil
      }
      fed = true
      status.pointee = .haveData
      return buffer
    }
    guard error == nil, let channel = out.floatChannelData?[0], out.frameLength > 0 else { return nil }
    return Array(UnsafeBufferPointer(start: channel, count: Int(out.frameLength)))
  }
}

/// A WAV fed through the same path as the microphone: 10 ms every 10 ms, then room-level silence
/// until the attempt stops (at most 10 s), so trailing-silence stopping runs as it would live.
final class ToneFileInput: ToneInput {
  private let url: URL
  private let queue: DispatchQueue
  private var timer: DispatchSourceTimer?

  init(path: String, queue: DispatchQueue) {
    url = URL(fileURLWithPath: path)
    self.queue = queue
  }

  static func read(_ url: URL) throws -> [Float] {
    let file = try AVAudioFile(forReading: url)
    guard let source = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)) else {
      throw RuntimeError("Cannot read \(url.lastPathComponent)")
    }
    try file.read(into: source)
    guard let converter = AVAudioConverter(from: file.processingFormat, to: toneFormat) else { throw RuntimeError("Cannot convert \(url.lastPathComponent)") }
    let capacity = AVAudioFrameCount(Double(source.frameLength) * toneFormat.sampleRate / file.processingFormat.sampleRate) + 1024
    guard let out = AVAudioPCMBuffer(pcmFormat: toneFormat, frameCapacity: capacity) else { throw RuntimeError("Out of memory") }
    var fed = false
    var error: NSError?
    converter.convert(to: out, error: &error) { _, status in
      if fed {
        status.pointee = .endOfStream
        return nil
      }
      fed = true
      status.pointee = .haveData
      return source
    }
    if let error { throw error }
    guard let channel = out.floatChannelData?[0] else { return [] }
    return Array(UnsafeBufferPointer(start: channel, count: Int(out.frameLength)))
  }

  func start(deliver: @escaping ([Float]) -> Void) throws {
    let samples = try Self.read(url)
    let chunk = 160
    var position = 0
    var seed: UInt32 = 12345
    let silenceLimit = samples.count + 16_000 * 10
    let timer = DispatchSource.makeTimerSource(queue: queue)
    timer.schedule(deadline: .now(), repeating: .milliseconds(10), leeway: .milliseconds(1))
    timer.setEventHandler { [weak self] in
      guard position < silenceLimit else {
        self?.stop()
        return
      }
      var piece = [Float](repeating: 0, count: chunk)
      for i in 0..<chunk {
        seed = seed &* 1_664_525 &+ 1_013_904_223
        let noise = (Float(seed >> 8) / 16_777_216 - 0.5) * 0.0006 // about -70 dBFS, like a quiet room
        piece[i] = (position + i < samples.count ? samples[position + i] : 0) + noise
      }
      position += chunk
      deliver(piece)
    }
    self.timer = timer
    timer.resume()
  }

  func stop() {
    timer?.cancel()
    timer = nil
  }
}
