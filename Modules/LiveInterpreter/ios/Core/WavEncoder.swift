import Foundation

/// Encodes 16-bit mono PCM as a RIFF/WAVE file.
enum WavEncoder {
  static func encode(_ samples: [Int16], sampleRate: Int) -> Data {
    encode(interleaved: samples, channels: 1, sampleRate: sampleRate)
  }

  static func encode(interleaved samples: [Int16], channels: Int, sampleRate: Int) -> Data {
    var data = Data()
    let byteCount = UInt32(samples.count * 2)
    func append<T: FixedWidthInteger>(_ value: T) {
      withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) }
    }
    data.append(contentsOf: Array("RIFF".utf8))
    append(UInt32(36) + byteCount)
    data.append(contentsOf: Array("WAVEfmt ".utf8))
    append(UInt32(16))
    append(UInt16(1))
    append(UInt16(channels))
    append(UInt32(sampleRate))
    append(UInt32(sampleRate * 2 * channels))
    append(UInt16(2 * channels))
    append(UInt16(16))
    data.append(contentsOf: Array("data".utf8))
    append(byteCount)
    samples.withUnsafeBufferPointer { pointer in
      for sample in pointer { append(sample) }
    }
    return data
  }
}
