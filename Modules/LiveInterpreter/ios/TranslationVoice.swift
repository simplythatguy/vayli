import AVFoundation
import os

/// Plays one translation stream (24 kHz mono from one session) onto chosen output channels,
/// gaplessly on one player node: each chunk is scheduled the moment it arrives, behind the audio
/// already queued. `JitterBuffer` decides the cushion, drops and time-stretch. Underruns are
/// counted from real playback-completion callbacks, so they are what the listener heard.
/// Runs on the engine queue; completion callbacks hop back to it once.
final class TranslationVoice {
  struct Scheduled {
    /// Monotonic ms when the first and last voiced samples of the chunk reach the ear
    /// (an estimate while the voice is held for an output switch).
    let voicedStartMs: Double
    let voicedEndMs: Double
    /// When the chunk itself starts playing, before output latency; nil while held.
    let chunkStartMs: Double?
  }

  static let fadeInSamples = 96 // 4 ms at 24 kHz, after a forced hole

  let player = AVAudioPlayerNode()
  let timePitch = AVAudioUnitTimePitch()
  let name: String
  private(set) var format: AVAudioFormat
  private(set) var stats = VoiceStats()

  private let queue: DispatchQueue
  private let log = Logger(subsystem: "com.example.ting", category: "playback")
  private var jitter = JitterBuffer()
  private var gains: [Float] = [1, 1]
  private var rate = 1.0
  /// Monotonic ms when everything scheduled will have played (at the player, before output latency).
  private var playheadMs = 0.0
  private var outstanding = 0
  private var drainedAtMs: Double?
  private var lastArrivalMs: Double?
  private var lastChunkMs = 250.0
  private var speechEndsMs = 0.0
  private var generation = 0
  /// Held for an output switch: audio is kept here, not on the player, so nothing is lost.
  private(set) var isHeld = false
  private var heldBuffers: [AVAudioPCMBuffer] = []
  private var heldMs = 0.0
  private var heldSpeech = false
  /// When the oldest speech now held arrived (turn order in speakerTurns).
  private(set) var heldSpeechSinceMs: Double?
  /// Scheduled buffers not yet played, by serial, so an engine restart can re-queue them.
  private var inFlight: [Int: AVAudioPCMBuffer] = [:]
  private var serial = 0

  init(queue: DispatchQueue, name: String) {
    self.queue = queue
    self.name = name
    #if DEBUG
    // Measurement only: `defaults write com.example.ting TingFixedCushionMs 150` pins the cushion.
    let fixed = UserDefaults.standard.double(forKey: "TingFixedCushionMs")
    if fixed > 0 {
      jitter = JitterBuffer(settings: JitterBuffer.Settings(startMs: fixed, minMs: fixed, maxMs: fixed, growMs: 0, shrinkMs: 0, shrinkAfter: .max))
    }
    #endif
    format = Self.format(channels: 2)
    timePitch.bypass = true
    stats.cushionMs = jitter.cushionMs
  }

  /// Per-hardware-channel gains (from `OutputPlan`). Reconnect after changing the channel count.
  func setGains(_ newGains: [Float]) {
    gains = newGains
    if Int(format.channelCount) != newGains.count { format = Self.format(channels: newGains.count) }
  }

  static func format(channels: Int) -> AVAudioFormat {
    let rate = Double(LiveProtocol.outputSampleRate)
    if channels <= 2 { return AVAudioFormat(standardFormatWithSampleRate: rate, channels: AVAudioChannelCount(max(1, channels)))! }
    let layout = AVAudioChannelLayout(layoutTag: kAudioChannelLayoutTag_DiscreteInOrder | UInt32(channels))!
    return AVAudioFormat(standardFormatWithSampleRate: rate, channelLayout: layout)
  }

  func attach(to engine: AVAudioEngine) {
    engine.attach(player)
    engine.attach(timePitch)
  }

  func connect(in engine: AVAudioEngine) {
    engine.connect(player, to: timePitch, format: format)
    engine.connect(timePitch, to: engine.mainMixerNode, format: format)
  }

  func play() {
    player.play()
  }

  func stop() {
    generation += 1
    player.stop()
    outstanding = 0
    playheadMs = 0
    drainedAtMs = nil
    speechEndsMs = 0
    inFlight.removeAll()
    heldBuffers.removeAll()
    heldMs = 0
    heldSpeech = false
    heldSpeechSinceMs = nil
    isHeld = false
  }

  func isPlayingSpeech(nowMs: Double) -> Bool {
    nowMs < speechEndsMs
  }

  /// Speech is playing, or waiting while held.
  func hasPendingSpeech(nowMs: Double) -> Bool {
    isHeld ? heldSpeech : isPlayingSpeech(nowMs: nowMs)
  }

  /// Keeps new audio off the player until `release`.
  func hold() {
    isHeld = true
  }

  /// Plays everything held, in order. Returns the held content in ms.
  @discardableResult
  func release() -> Double {
    guard isHeld else { return 0 }
    isHeld = false
    let nowMs = MonotonicClock.nowMs()
    let buffers = heldBuffers
    heldBuffers.removeAll()
    for buffer in buffers { enqueue(buffer) }
    let content = heldMs
    playheadMs = nowMs + content
    if heldSpeech { speechEndsMs = max(speechEndsMs, nowMs + content) }
    heldMs = 0
    heldSpeech = false
    heldSpeechSinceMs = nil
    return content
  }

  /// Before an engine restart: takes the unplayed buffers and resets the player. Returns them and their length in ms.
  func takeInFlight() -> (buffers: [AVAudioPCMBuffer], ms: Double) {
    let buffers = inFlight.sorted { $0.key < $1.key }.map(\.value)
    inFlight.removeAll()
    generation += 1
    player.stop()
    outstanding = 0
    drainedAtMs = nil
    let ms = buffers.reduce(0.0) { $0 + Double($1.frameLength) / format.sampleRate * 1000 }
    return (buffers, ms)
  }

  /// After the restart: plays the taken buffers again, from the start of each.
  func requeue(_ buffers: [AVAudioPCMBuffer]) {
    let nowMs = MonotonicClock.nowMs()
    var content = 0.0
    for buffer in buffers where buffer.format.channelCount == format.channelCount {
      enqueue(buffer)
      content += Double(buffer.frameLength) / format.sampleRate * 1000
    }
    playheadMs = nowMs + content
  }

  /// Schedules a received chunk. Returns when its voiced part will be heard, or nil when the
  /// chunk was dropped or holds no speech.
  func enqueue(_ pcm: [Int16], voiced: Range<Int>?, outputLatencyMs: Double) -> Scheduled? {
    let nowMs = MonotonicClock.nowMs()
    let chunkMs = Double(pcm.count) / Double(LiveProtocol.outputSampleRate) * 1000
    if let last = lastArrivalMs, nowMs - last > lastChunkMs + 50, nowMs - last < JitterBuffer.turnGapMs {
      stats.lateChunks += 1
    }
    lastArrivalMs = nowMs
    lastChunkMs = chunkMs
    let backlogMs = isHeld ? heldMs : (outstanding > 0 ? max(0, playheadMs - nowMs) : 0)
    let silenceMs = isHeld || outstanding > 0 ? 0 : nowMs - (drainedAtMs ?? -1e9)
    switch jitter.decide(backlogMs: backlogMs, isVoiced: voiced != nil, silenceMs: silenceMs) {
    case .drop:
      stats.droppedSilentChunks += 1
      return nil
    case .play(let leadingMs, let newRate, let underrun):
      stats.cushionMs = jitter.cushionMs
      if underrun {
        let gap = silenceMs + leadingMs
        stats.underruns += 1
        stats.gapMsTotal += gap
        if silenceMs < JitterBuffer.jitterGapMs { stats.jitterUnderruns += 1 }
        log.info("underrun \(self.name, privacy: .public) hole \(Int(gap)) ms, cushion now \(Int(self.jitter.cushionMs)) ms")
      }
      setRate(newRate)
      if newRate > 1 { stats.stretchedChunks += 1 }
      let startMs = isHeld ? nowMs + heldMs : (backlogMs > 0 ? playheadMs : nowMs + leadingMs)
      if backlogMs <= 0 && leadingMs > 0 { schedule(silenceMs: leadingMs) }
      schedule(pcm, fadeIn: underrun)
      if isHeld {
        heldMs += (backlogMs <= 0 ? leadingMs : 0) + chunkMs / newRate
        if voiced != nil {
          heldSpeech = true
          if heldSpeechSinceMs == nil { heldSpeechSinceMs = nowMs }
        }
      } else {
        playheadMs = startMs + chunkMs / newRate
      }
      stats.playedMs += chunkMs
      guard let voiced else { return nil }
      let sampleMs = 1000 / Double(LiveProtocol.outputSampleRate) / newRate
      let voicedStart = startMs + Double(voiced.lowerBound) * sampleMs + outputLatencyMs
      let voicedEnd = startMs + Double(voiced.upperBound) * sampleMs + outputLatencyMs
      if !isHeld { speechEndsMs = max(speechEndsMs, voicedEnd) }
      return Scheduled(voicedStartMs: voicedStart, voicedEndMs: voicedEnd, chunkStartMs: isHeld ? nil : startMs)
    }
  }

  private func setRate(_ newRate: Double) {
    if newRate == rate { return }
    rate = newRate
    timePitch.rate = Float(newRate)
    timePitch.bypass = newRate == 1
    log.info("stretch \(self.name, privacy: .public) rate \(newRate)")
  }

  private func schedule(silenceMs: Double) {
    let frames = AVAudioFrameCount(silenceMs / 1000 * format.sampleRate)
    guard frames > 0, let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames) else { return }
    buffer.frameLength = frames
    enqueue(buffer)
  }

  private func schedule(_ pcm: [Int16], fadeIn: Bool) {
    guard !pcm.isEmpty, let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(pcm.count)),
          let channels = buffer.floatChannelData else { return }
    buffer.frameLength = AVAudioFrameCount(pcm.count)
    let routed = StereoRouting.route(pcm, gains: gains)
    for (index, channel) in routed.enumerated() where index < Int(format.channelCount) {
      channel.withUnsafeBufferPointer { channels[index].update(from: $0.baseAddress!, count: pcm.count) }
      if fadeIn {
        for sample in 0..<min(Self.fadeInSamples, pcm.count) {
          channels[index][sample] *= Float(sample) / Float(Self.fadeInSamples)
        }
      }
    }
    enqueue(buffer)
  }

  private func enqueue(_ buffer: AVAudioPCMBuffer) {
    if isHeld {
      heldBuffers.append(buffer)
      return
    }
    outstanding += 1
    serial += 1
    let id = serial
    inFlight[id] = buffer
    let scheduledGeneration = generation
    player.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { [weak self] _ in
      let playedAtMs = MonotonicClock.nowMs()
      self?.queue.async {
        guard let self, self.generation == scheduledGeneration else { return }
        self.inFlight[id] = nil
        self.outstanding = max(0, self.outstanding - 1)
        if self.outstanding == 0 { self.drainedAtMs = playedAtMs }
      }
    }
  }
}
