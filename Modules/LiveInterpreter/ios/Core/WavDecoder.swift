import Foundation

/// Reads 16-bit PCM RIFF/WAVE data and mixes it down to mono.
enum WavDecoder {
  struct Audio {
    let samples: [Int16]
    let sampleRate: Int
  }

  enum Failure: Error, CustomStringConvertible {
    case notWave, unsupported(String), noData
    var description: String {
      switch self {
      case .notWave: return "Not a RIFF/WAVE file"
      case .unsupported(let detail): return "Unsupported WAV: \(detail)"
      case .noData: return "WAV has no data chunk"
      }
    }
  }

  static func decode(_ data: Data) throws -> Audio {
    let bytes = [UInt8](data)
    func tag(_ offset: Int) -> String { String(decoding: bytes[offset..<(offset + 4)], as: UTF8.self) }
    func u16(_ offset: Int) -> Int { Int(bytes[offset]) | Int(bytes[offset + 1]) << 8 }
    func u32(_ offset: Int) -> Int { u16(offset) | u16(offset + 2) << 16 }
    guard bytes.count >= 12, tag(0) == "RIFF", tag(8) == "WAVE" else { throw Failure.notWave }
    var offset = 12
    var channels = 0
    var sampleRate = 0
    var bits = 0
    while offset + 8 <= bytes.count {
      let id = tag(offset)
      let size = u32(offset + 4)
      let body = offset + 8
      if id == "fmt " {
        let format = u16(body)
        guard format == 1 || format == 0xFFFE else { throw Failure.unsupported("format \(format)") }
        channels = u16(body + 2)
        sampleRate = u32(body + 4)
        bits = u16(body + 14)
      } else if id == "data" {
        guard bits == 16, channels > 0 else { throw Failure.unsupported("\(bits)-bit, \(channels) channels") }
        let frames = min(size, bytes.count - body) / 2 / channels
        var mono = [Int16](repeating: 0, count: frames)
        for frame in 0..<frames {
          var sum = 0
          for channel in 0..<channels {
            let at = body + (frame * channels + channel) * 2
            sum += Int(Int16(bitPattern: UInt16(bytes[at]) | UInt16(bytes[at + 1]) << 8))
          }
          mono[frame] = Int16(sum / channels)
        }
        return Audio(samples: mono, sampleRate: sampleRate)
      }
      offset = body + size + (size % 2)
    }
    throw Failure.noData
  }
}
