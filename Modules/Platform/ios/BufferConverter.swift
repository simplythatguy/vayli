import AVFoundation

/// Copies synthesizer buffers into float32 non-interleaved buffers of the same rate and channel
/// count, which the player and time-pitch unit take. Converts when the voice delivers Int16.
final class BufferConverter {
  let outputFormat: AVAudioFormat
  private let converter: AVAudioConverter?

  init?(from input: AVAudioFormat) {
    guard let output = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: input.sampleRate,
                                     channels: input.channelCount, interleaved: false) else { return nil }
    outputFormat = output
    converter = input.isEqual(output) ? nil : AVAudioConverter(from: input, to: output)
  }

  func floatCopy(of buffer: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
    guard let copy = AVAudioPCMBuffer(pcmFormat: outputFormat, frameCapacity: buffer.frameLength) else { return nil }
    if let converter {
      do { try converter.convert(to: copy, from: buffer) } catch { return nil }
      return copy
    }
    copy.frameLength = buffer.frameLength
    guard let from = buffer.floatChannelData, let to = copy.floatChannelData else { return nil }
    for channel in 0..<Int(outputFormat.channelCount) {
      to[channel].update(from: from[channel], count: Int(buffer.frameLength))
    }
    return copy
  }
}
