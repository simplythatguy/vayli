import AVFoundation

/// Debug builds only: records a whole run for offline analysis (tools/live-probe/analyse-wav.ts).
/// - `output.wav`: what the engine hands the output device, tapped at the main mixer, so it
///   includes the jitter buffer, time-stretch and the mixer's 24 kHz → device-rate conversion.
/// - `raw-<language>.wav`: each session's audio exactly as it arrived, chunks concatenated.
/// Enable with `defaults write com.simplythatguy.vayli TingRecordAudio -bool YES`. Files go to
/// Library/Caches/debug-audio/<run>/.
final class DebugAudioRecorder {
  static var isEnabled: Bool {
    #if DEBUG
    return UserDefaults.standard.bool(forKey: "TingRecordAudio")
    #else
    return false
    #endif
  }

  let directory: URL
  private let lock = NSLock()
  private var output: [Int16] = []
  private var outputChannels = 2
  private var outputRate = 48_000
  private var raw: [String: [Int16]] = [:]
  private weak var tappedMixer: AVAudioMixerNode?

  init(runId: String) {
    directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("debug-audio/\(runId)", isDirectory: true)
  }

  func tap(_ mixer: AVAudioMixerNode) {
    tappedMixer?.removeTap(onBus: 0)
    let format = mixer.outputFormat(forBus: 0)
    outputChannels = Int(format.channelCount)
    outputRate = Int(format.sampleRate)
    mixer.installTap(onBus: 0, bufferSize: 4096, format: format) { [weak self] buffer, _ in
      self?.append(buffer)
    }
    tappedMixer = mixer
  }

  func received(_ pcm: [Int16], session: String) {
    lock.lock()
    raw[session, default: []].append(contentsOf: pcm)
    lock.unlock()
  }

  /// Removes the tap and writes the files. Returns the directory.
  @discardableResult
  func finish() -> URL {
    tappedMixer?.removeTap(onBus: 0)
    tappedMixer = nil
    lock.lock()
    let mixed = output
    let sessions = raw
    lock.unlock()
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    try? WavEncoder.encode(interleaved: mixed, channels: outputChannels, sampleRate: outputRate)
      .write(to: directory.appendingPathComponent("output.wav"))
    for (session, samples) in sessions {
      try? WavEncoder.encode(samples, sampleRate: LiveProtocol.outputSampleRate)
        .write(to: directory.appendingPathComponent("raw-\(session).wav"))
    }
    return directory
  }

  private func append(_ buffer: AVAudioPCMBuffer) {
    guard let channels = buffer.floatChannelData else { return }
    let frames = Int(buffer.frameLength)
    let count = Int(buffer.format.channelCount)
    var interleaved = [Int16](repeating: 0, count: frames * count)
    for frame in 0..<frames {
      for channel in 0..<count {
        let value = max(-1, min(1, channels[channel][frame]))
        interleaved[frame * count + channel] = Int16((value * 32767).rounded())
      }
    }
    lock.lock()
    output.append(contentsOf: interleaved)
    lock.unlock()
  }
}
