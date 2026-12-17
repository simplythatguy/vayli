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
  private let log = Logger(subsystem: "com.simplythatguy.vayli", category: "playback")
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
  /// Held (an output switch, a turn in speakerTurns, a mode change): new audio waits in `pending`,
  /// not on the player, so nothing is lost.
  private(set) var isHeld = false
  /// Audio not on the player yet, oldest first: what is held, and a released backlog being fed to
  /// the player. Mono 16-bit, bounded in memory, spilled to a file past 20 s (`HeldAudio`).
  private let pending: HeldAudio
  private var heldMs = 0.0
  private var heldSpeech = false
  /// When the oldest speech now held arrived (turn order in speakerTurns).
  private(set) var heldSpeechSinceMs: Double?
  /// Scheduled items not yet played, by serial, so an engine restart can re-queue them; and when each starts playing
  /// (monotonic ms, before output latency) at what rate.
  private var inFlight: [Int: HeldAudio.Item] = [:]
  private var inFlightTiming: [Int: (startMs: Double, rate: Double)] = [:]
  /// The last item heard to its end, and when it ended: a pause can resume inside it (`ResumePoint`).
  private var lastPlayed: (item: HeldAudio.Item, endMs: Double)?
  /// Of the last pause: how much already heard plays again (back to the start of the syllable it stopped in), ms.
  private(set) var lastResumeRepeatMs = 0.0
  private var serial = 0
  /// Audio on the player not yet played, ms. The pump keeps at most `pumpAheadMs` there.
  private var onPlayerMs = 0.0
  /// More than the 400 ms cushion and the completion callback's latency; bounds the float buffers.
  static let pumpAheadMs = 2000.0
  /// `.dataPlayedBack` on a device. An engine rendering offline (the macOS hold test) never plays
  /// back, so its test uses `.dataRendered`.
  static var completionType: AVAudioPlayerNodeCompletionCallbackType = .dataPlayedBack
  /// Each piece of speech put on the player, with the monotonic ms it starts playing (before output latency) and
  /// the rate it plays at: what this voice really plays, for the talk-over detector's reference and the debug
  /// echo simulator.
  var onPlayerAudio: ((_ pcm: [Int16], _ startMs: Double, _ rate: Double) -> Void)?
  /// When everything now on the player will have played (player clock, before output latency).
  private var playerEndMs = 0.0

  init(queue: DispatchQueue, name: String) {
    self.queue = queue
    self.name = name
    pending = HeldAudio(name: name)
    #if DEBUG
    // Measurement only: `defaults write com.simplythatguy.vayli TingFixedCushionMs 150` pins the cushion.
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
    playerEndMs = 0
    drainedAtMs = nil
    speechEndsMs = 0
    inFlight.removeAll()
    inFlightTiming.removeAll()
    lastPlayed = nil
    onPlayerMs = 0
    pending.removeAll()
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
    let content = heldMs
    playheadMs = nowMs + content
    if heldSpeech { speechEndsMs = max(speechEndsMs, nowMs + content) }
    heldMs = 0
    heldSpeech = false
    heldSpeechSinceMs = nil
    pump()
    return content
  }

  /// Stops what is playing at once and keeps it (someone talks over the loudspeaker): the audio not heard yet goes
  /// back in front of what waits, from the start of the syllable it stopped in (`takeUnplayed`), and the voice is held
  /// until `release`. Returns the held content in ms.
  @discardableResult
  func pause() -> Double {
    let nowMs = MonotonicClock.nowMs()
    let unplayed = takeUnplayed(stoppedAtMs: nowMs)
    lastResumeRepeatMs = unplayed.repeatMs
    isHeld = true
    if !unplayed.items.isEmpty { pending.prepend(unplayed.items) }
    heldMs = pending.durationMs
    if heldMs > 0 {
      heldSpeech = true
      heldSpeechSinceMs = heldSpeechSinceMs ?? nowMs
    }
    speechEndsMs = min(speechEndsMs, nowMs)
    playheadMs = nowMs
    if player.engine?.isRunning == true { player.play() }
    return heldMs
  }

  /// Held audio, ms (for the sustained-session measurement and logs).
  var heldContentMs: Double { heldMs }
  /// PCM bytes of waiting audio in memory, and spilled to the file.
  var pendingMemoryBytes: Int { pending.memoryBytes }
  var pendingSpilledBytes: Int { pending.spilledBytes }
  var pendingDroppedMs: Double { Double(pending.droppedSamples) / Double(LiveProtocol.outputSampleRate) * 1000 }

  /// Takes what is on the player off it and returns what was not heard yet, from the start of the syllable the player
  /// stopped in (`ResumePoint`): nothing already played is played again but that syllable's start (`repeatMs`). For a
  /// pause, and for an engine restart (a route or mode change), whose audio before this re-queued every chunk on the
  /// player from its start, so the listener heard again up to the output latency and the chunk in progress.
  /// `stoppedAtMs`: when the player stopped (monotonic, before output latency).
  func takeUnplayed(stoppedAtMs nowMs: Double) -> (items: [HeldAudio.Item], ms: Double, repeatMs: Double) {
    let timed = inFlight.keys.sorted().map { (item: inFlight[$0]!, timing: inFlightTiming[$0]) }
    _ = takeInFlight()
    // What was played and is on the player, as one line of audio (leading silence as zeros), with the last item heard
    // in front when the first in flight followed it directly; and where in it the voice stopped (by the clock).
    var audio: [Int16] = []
    if let lastPlayed, let firstStart = timed.first?.timing?.startMs, abs(lastPlayed.endMs - firstStart) < 50 {
      audio = [Int16](repeating: 0, count: lastPlayed.item.leadingSilenceSamples) + lastPlayed.item.pcm
    }
    var stop = audio.count
    for entry in timed {
      let samples = [Int16](repeating: 0, count: entry.item.leadingSilenceSamples) + entry.item.pcm
      let elapsed = entry.timing.map { (nowMs - $0.startMs) / 1000 * Double(LiveProtocol.outputSampleRate) * $0.rate } ?? 0
      stop += max(0, min(samples.count, Int(elapsed)))
      audio += samples
    }
    let from = ResumePoint.sample(in: audio, stop: stop, sampleRate: LiveProtocol.outputSampleRate)
    let rate = Double(LiveProtocol.outputSampleRate)
    guard from < audio.count else { return ([], 0, Double(stop - from) / rate * 1000) }
    let rest = Array(audio[from...])
    return ([HeldAudio.Item(leadingSilenceSamples: 0, pcm: rest, fadeIn: true)], Double(rest.count) / rate * 1000,
            Double(stop - from) / rate * 1000)
  }

  /// Before an engine restart: takes the unplayed audio off the player. Returns it and its length in ms.
  func takeInFlight() -> (items: [HeldAudio.Item], ms: Double) {
    let items = inFlight.sorted { $0.key < $1.key }.map(\.value)
    inFlight.removeAll()
    inFlightTiming.removeAll()
    generation += 1
    player.stop()
    outstanding = 0
    onPlayerMs = 0
    playerEndMs = 0
    drainedAtMs = nil
    let ms = Double(items.reduce(0) { $0 + $1.samples }) / Double(LiveProtocol.outputSampleRate) * 1000
    return (items, ms)
  }

  /// After the restart: plays the taken audio again, from the start of each chunk, ahead of
  /// anything waiting, routed for the new channels.
  func requeue(_ items: [HeldAudio.Item]) {
    guard !items.isEmpty else { return pump() }
    let content = Double(items.reduce(0) { $0 + $1.samples }) / Double(LiveProtocol.outputSampleRate) * 1000
    pending.prepend(items)
    if isHeld {
      heldMs += content
    } else {
      playheadMs = max(playheadMs, MonotonicClock.nowMs()) + content
      pump()
    }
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
    let queued = outstanding > 0 || !pending.isEmpty
    let backlogMs = isHeld ? heldMs : (queued ? max(0, playheadMs - nowMs) : 0)
    let silenceMs = isHeld || queued ? 0 : nowMs - (drainedAtMs ?? -1e9)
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
      let leadingSamples = backlogMs <= 0 && leadingMs > 0 ? Int(leadingMs / 1000 * Double(LiveProtocol.outputSampleRate)) : 0
      add(HeldAudio.Item(leadingSilenceSamples: leadingSamples, pcm: pcm, fadeIn: underrun))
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

  /// Into the pending backlog while held or while a backlog is still feeding, else onto the player.
  private func add(_ item: HeldAudio.Item) {
    if isHeld || !pending.isEmpty {
      pending.append(item)
      if !isHeld { pump() }
    } else {
      schedule(item)
    }
  }

  /// Feeds the player from the backlog, keeping at most `pumpAheadMs` on it.
  private func pump() {
    while !isHeld, onPlayerMs < Self.pumpAheadMs, let item = pending.popFirst() {
      schedule(item)
    }
  }

  private func schedule(_ item: HeldAudio.Item) {
    if item.leadingSilenceSamples > 0 {
      let frames = AVAudioFrameCount(item.leadingSilenceSamples)
      if let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames) {
        buffer.frameLength = frames
        put(buffer, item: HeldAudio.Item(leadingSilenceSamples: item.leadingSilenceSamples, pcm: [], fadeIn: false))
      }
    }
    let pcm = item.pcm
    guard !pcm.isEmpty, let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(pcm.count)),
          let channels = buffer.floatChannelData else { return }
    buffer.frameLength = AVAudioFrameCount(pcm.count)
    let routed = StereoRouting.route(pcm, gains: gains)
    for (index, channel) in routed.enumerated() where index < Int(format.channelCount) {
      channel.withUnsafeBufferPointer { channels[index].update(from: $0.baseAddress!, count: pcm.count) }
      if item.fadeIn {
        for sample in 0..<min(Self.fadeInSamples, pcm.count) {
          channels[index][sample] *= Float(sample) / Float(Self.fadeInSamples)
        }
      }
    }
    let startMs = put(buffer, item: HeldAudio.Item(leadingSilenceSamples: 0, pcm: pcm, fadeIn: item.fadeIn))
    onPlayerAudio?(pcm, startMs, rate)
  }

  /// Returns when the buffer starts playing (monotonic ms, before output latency).
  @discardableResult
  private func put(_ buffer: AVAudioPCMBuffer, item: HeldAudio.Item) -> Double {
    let nowMs = MonotonicClock.nowMs()
    let startMs = max(nowMs, playerEndMs)
    playerEndMs = startMs + Double(item.samples) / Double(LiveProtocol.outputSampleRate) * 1000 / rate
    outstanding += 1
    serial += 1
    let id = serial
    inFlight[id] = item
    inFlightTiming[id] = (startMs, rate)
    let ms = Double(item.samples) / Double(LiveProtocol.outputSampleRate) * 1000
    onPlayerMs += ms
    let scheduledGeneration = generation
    player.scheduleBuffer(buffer, completionCallbackType: Self.completionType) { [weak self] _ in
      let playedAtMs = MonotonicClock.nowMs()
      self?.queue.async {
        guard let self, self.generation == scheduledGeneration else { return }
        if let played = self.inFlight[id], let timing = self.inFlightTiming[id] {
          self.lastPlayed = (played, timing.startMs + Double(played.samples) / Double(LiveProtocol.outputSampleRate) * 1000 / timing.rate)
        }
        self.inFlight[id] = nil
        self.inFlightTiming[id] = nil
        self.onPlayerMs = max(0, self.onPlayerMs - ms)
        self.outstanding = max(0, self.outstanding - 1)
        if self.outstanding == 0 && self.pending.isEmpty { self.drainedAtMs = playedAtMs }
        self.pump()
      }
    }
    return startMs
  }
}
