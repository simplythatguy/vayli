import Foundation

/// Energy voice-activity detector over 10 ms frames of 16 kHz audio, with an adaptive noise
/// floor. Speech starts after 30 ms of voiced frames and ends after 600 ms without any.
/// Sample indexes are absolute since the stream started.
final class VoiceActivity {
  enum Event: Equatable {
    case onset(sample: Int64)
    case offset(sample: Int64)
  }

  static let frameSize = 160
  static let onsetFrames = 3
  static let hangoverFrames = 60

  private(set) var isSpeaking = false
  private var noiseFloor = 0.2
  private var voicedRun = 0
  private var silentRun = 0
  private var runStart: Int64 = 0
  private var lastVoicedEnd: Int64 = 0

  func process(_ samples: [Int16], startSample: Int64) -> [Event] {
    var events: [Event] = []
    var offset = 0
    while offset + Self.frameSize <= samples.count {
      let level = AudioLevel.level(samples[offset..<(offset + Self.frameSize)])
      let frameStart = startSample + Int64(offset)
      trackFloor(level)
      let voiced = level >= max(0.3, noiseFloor + 0.12)
      if voiced {
        if voicedRun == 0 { runStart = frameStart }
        voicedRun += 1
        silentRun = 0
        lastVoicedEnd = frameStart + Int64(Self.frameSize)
        if !isSpeaking && voicedRun >= Self.onsetFrames {
          isSpeaking = true
          events.append(.onset(sample: runStart))
        }
      } else {
        voicedRun = 0
        silentRun += 1
        if isSpeaking && silentRun >= Self.hangoverFrames {
          isSpeaking = false
          events.append(.offset(sample: lastVoicedEnd))
        }
      }
      offset += Self.frameSize
    }
    return events
  }

  private func trackFloor(_ level: Double) {
    if level < noiseFloor {
      noiseFloor = level
    } else {
      noiseFloor = min(0.6, noiseFloor + 0.0005)
    }
  }
}
