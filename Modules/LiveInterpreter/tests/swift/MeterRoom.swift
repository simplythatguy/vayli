import Foundation

/// Test audio for the meter: room noise, gain, and the engine's way of feeding the meter.
enum MeterRoom {
  /// Pink-ish room noise at `dbfs` RMS (deterministic).
  static func noise(count: Int, dbfs: Double, seed: UInt64 = 7) -> [Double] {
    var state = seed
    var b0 = 0.0, b1 = 0.0, b2 = 0.0
    var raw = [Double](repeating: 0, count: count)
    for index in 0..<count {
      state = state &* 6364136223846793005 &+ 1442695040888963407
      let white = Double(Int64(bitPattern: state >> 11) % 2_000_000) / 1_000_000 - 1
      b0 = 0.99765 * b0 + white * 0.0990460
      b1 = 0.96300 * b1 + white * 0.2965164
      b2 = 0.57000 * b2 + white * 1.0526913
      raw[index] = b0 + b1 + b2 + white * 0.1848
    }
    let rms = (raw.reduce(0) { $0 + $1 * $1 } / Double(max(1, count))).squareRoot()
    let target = pow(10, dbfs / 20)
    return raw.map { $0 / max(rms, 1e-9) * target }
  }

  /// `samples` at `gainDb` plus room noise at `noiseDb` dBFS (nil: none), clipped to 16 bits.
  static func mix(_ samples: [Int16], gainDb: Double, noiseDb: Double?) -> [Int16] {
    let gain = pow(10, gainDb / 20)
    let room = noiseDb.map { noise(count: samples.count, dbfs: $0) }
    return samples.indices.map { index in
      let value = Double(samples[index]) / 32768 * gain + (room?[index] ?? 0)
      return Int16(max(-32768, min(32767, (value * 32768).rounded())))
    }
  }

  struct Event {
    let atMs: Double
    let reading: LevelMeter.Reading
    let isVoice: Bool
    let isMuted: Bool
  }

  /// Feeds `samples` as the engine does: 10 ms deliveries, voice detection per 40 ms chunk, the
  /// meter on every delivery, events paced at about 30 a second. `muted` is a window in ms.
  static func feed(_ samples: [Int16], muted: Range<Double>? = nil) -> [Event] {
    feedWithFloors(samples, muted: muted).events
  }

  static func feedWithFloors(_ samples: [Int16], muted: Range<Double>? = nil) -> (events: [Event], floors: [Double]) {
    let meter = LevelMeter()
    let vad = VoiceActivity()
    var chunker = PcmChunker(chunkSize: 640)
    var pacer = MeterPacer()
    var events: [Event] = []
    let delivery = 160
    var offset = 0
    let hopMs = Double(LevelMeter.hopSize) / 16
    while offset < samples.count {
      let piece = Array(samples[offset..<min(samples.count, offset + delivery)])
      offset += piece.count
      let nowMs = Double(offset) / 16
      for chunk in chunker.append(piece) {
        let fromMs = Double(chunk.start) / 16
        if muted?.contains(fromMs) != true { _ = vad.process(chunk.samples, startSample: chunk.start) }
      }
      let mutedNow = muted?.contains(nowMs) == true
      meter.process(piece, isVoice: vad.isVoicePresent && !mutedNow) { hop in
        muted?.contains(Double(hop) * hopMs) == true
      }
      if pacer.isDue(nowMs: nowMs) {
        events.append(Event(atMs: nowMs, reading: meter.reading, isVoice: vad.isVoicePresent && !mutedNow, isMuted: mutedNow))
      }
    }
    return (events, meter.floors)
  }
}
