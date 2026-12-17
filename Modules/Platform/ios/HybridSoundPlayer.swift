import AVFoundation
import NitroModules

/// One sound at a time. JS calls arrive on the main thread and return at once; audio work runs on
/// `queue`. `PlaybackState` holds the current sound for both sides.
final class HybridSoundPlayer: HybridSoundPlayerSpec {
  private let queue = DispatchQueue(label: "ting.platform.sound", qos: .userInitiated)
  private let state = PlaybackState()
  private let session = PlaybackSession()
  private let voice = VoiceRenderer()
  private let finishedListeners = ListenerSet<PlaybackEnd>()
  private let progressListeners = ListenerSet<PlaybackProgress>()
  private let graph: PlaybackGraph
  private var timer: DispatchSourceTimer?
  private var voiceJob: VoiceJob?

  override init() throws {
    graph = PlaybackGraph(queue: queue)
    try super.init()
    graph.onStopped = { [weak self] in
      guard let self, let id = self.state.endCurrent() else { return }
      self.voice.cancel()
      self.wrapUp(id: id, completed: false)
    }
    // The app makes its player at startup (src/app/services.ts): load the Mandarin voice now, on the player's queue,
    // so the first word played is not about a second late.
    queue.async { [self] in
      guard let mandarin = VoicePicker.best(for: .zhCn) else { return }
      voice.warmUp(voice: mandarin, text: "好")
    }
  }

  // MARK: JS API

  func playFile(path: String, rate: Double, session use: SessionUse) throws -> PlaybackStart {
    try Self.check(rate: rate)
    let file = try AVAudioFile(forReading: URL(fileURLWithPath: path))
    let sourceMs = Double(file.length) / file.processingFormat.sampleRate * 1000
    let durationMs = sourceMs / rate
    let (id, replaced) = state.begin(durationMs: durationMs, estimated: false)
    queue.async { [self] in
      if let replaced { halt(replaced) }
      guard state.isCurrent(id) else { return }
      do {
        try session.begin(use)
        try graph.prepare(format: file.processingFormat, rate: rate)
        graph.schedule(file) { [weak self] in self?.queue.async { self?.complete(id) } }
        graph.play()
        started(id, durationMs: durationMs)
      } catch {
        if state.end(id) { wrapUp(id: id, completed: false) }
      }
    }
    return PlaybackStart(id: Double(id), durationMs: durationMs, estimated: false)
  }

  func speak(text: String, language: SpeechLanguage, rate: Double, session use: SessionUse) throws -> PlaybackStart {
    try Self.check(rate: rate)
    guard let chosen = VoicePicker.best(for: language) else {
      throw RuntimeError("No \(language.stringValue) voice is installed")
    }
    let durationMs = Self.estimateMs(text: text, language: language) / rate
    let (id, replaced) = state.begin(durationMs: durationMs, estimated: true)
    queue.async { [self] in
      if let replaced { halt(replaced) }
      guard state.isCurrent(id) else { return }
      do {
        try session.begin(use)
      } catch {
        if state.end(id) { wrapUp(id: id, completed: false) }
        return
      }
      let job = VoiceJob(id: id)
      voiceJob = job
      voice.render(text: text, voice: chosen, onBuffer: { [weak self] buffer in
        self?.queue.async { self?.voiceBuffer(buffer, job: job, rate: rate) }
      }, onDone: { [weak self] in
        self?.queue.async { self?.voiceRendered(job) }
      })
    }
    return PlaybackStart(id: Double(id), durationMs: durationMs, estimated: true)
  }

  func stop() throws {
    guard let id = state.endCurrent() else { return }
    queue.async { [self] in
      graph.halt()
      voice.cancel()
      wrapUp(id: id, completed: false)
    }
  }

  func getProgress() throws -> PlaybackProgress {
    state.progress(nowMs: PlaybackNotice.nowMs())
  }

  func voiceFor(language: SpeechLanguage) throws -> VoiceInfo? {
    guard let voice = VoicePicker.best(for: language) else { return nil }
    return VoiceInfo(identifier: voice.identifier, name: voice.name, language: voice.language,
                     quality: Double(voice.quality.rawValue))
  }

  func recordOutput(path: String?) throws {
    let graph = self.graph
    try queue.sync { try graph.record(to: path.map { URL(fileURLWithPath: $0) }) }
  }

  func addOnFinishedListener(listener: any Callback<(PlaybackEnd), Void>) throws -> PlatformSubscription {
    finishedListeners.add(listener)
  }

  func addOnProgressListener(listener: any Callback<(PlaybackProgress), Void>) throws -> PlatformSubscription {
    progressListeners.add(listener)
  }

  // MARK: Queue

  /// The output started: the sound is audible after the output latency.
  private func started(_ id: Int, durationMs: Double) {
    let startMs = PlaybackNotice.nowMs() + graph.outputLatency * 1000
    state.markStarted(id, atMs: startMs)
    PlaybackNotice.post(active: true, startMs: startMs, endMs: startMs + durationMs,
                        audibleToMicrophone: PlaybackSession.isAudibleToMicrophone())
    startTimer()
  }

  /// The voice renders at its normal speed; slow plays it through the same time-pitch unit as files,
  /// so 0.65 is exactly 0.65 with the pitch kept. (The utterance's own rate scale is not proportional
  /// to speed and differs per voice: measured 1.20x longer for zh-CN and shorter for en-US at "0.65".)
  private func voiceBuffer(_ buffer: AVAudioPCMBuffer, job: VoiceJob, rate: Double) {
    guard state.isCurrent(job.id) else { return }
    do {
      if !job.started {
        job.sampleRate = buffer.format.sampleRate
        job.rate = rate
        try graph.prepare(format: buffer.format, rate: rate)
      }
      job.frames += AVAudioFramePosition(buffer.frameLength)
      job.queuedBuffers += 1
      graph.schedule(buffer) { [weak self] in
        self?.queue.async {
          job.queuedBuffers -= 1
          if job.isPlayedOut { self?.complete(job.id) }
        }
      }
      if !job.started {
        job.started = true
        graph.play()
        started(job.id, durationMs: state.snapshot()?.durationMs ?? 0)
      }
    } catch {
      voice.cancel()
      if state.end(job.id) { wrapUp(id: job.id, completed: false) }
    }
  }

  /// Rendering finished: the length is now exact.
  private func voiceRendered(_ job: VoiceJob) {
    job.renderingDone = true
    guard state.isCurrent(job.id) else { return }
    state.setDuration(job.id, durationMs: job.renderedMs, estimated: false)
    if let start = state.snapshot()?.startMs {
      PlaybackNotice.post(active: true, startMs: start, endMs: start + job.renderedMs,
                          audibleToMicrophone: PlaybackSession.isAudibleToMicrophone())
    }
    progressListeners.emit(state.progress(nowMs: PlaybackNotice.nowMs()))
    if job.isPlayedOut { complete(job.id) }
  }

  private func complete(_ id: Int) {
    guard state.end(id) else { return }
    graph.halt()
    wrapUp(id: id, completed: true)
  }

  /// A newer play replaced `id`: stop its audio. The session stays for the new sound.
  private func halt(_ id: Int) {
    graph.halt()
    if voiceJob?.id == id { voice.cancel() }
    finished(id, completed: false)
  }

  /// `id` is no longer current: release the session and tell listeners.
  private func wrapUp(id: Int, completed: Bool) {
    if state.snapshot() == nil { session.end() }
    finished(id, completed: completed)
  }

  private func finished(_ id: Int, completed: Bool) {
    if voiceJob?.id == id { voiceJob = nil }
    let now = PlaybackNotice.nowMs()
    PlaybackNotice.post(active: false, startMs: now, endMs: now, audibleToMicrophone: PlaybackSession.isAudibleToMicrophone())
    if state.snapshot() == nil { stopTimer() }
    finishedListeners.emit(PlaybackEnd(id: Double(id), completed: completed, unplayable: false))
  }

  private func startTimer() {
    guard timer == nil else { return }
    let source = DispatchSource.makeTimerSource(queue: queue)
    source.schedule(deadline: .now() + .milliseconds(100), repeating: .milliseconds(100))
    source.setEventHandler { [weak self] in
      guard let self, !self.progressListeners.isEmpty else { return }
      let progress = self.state.progress(nowMs: PlaybackNotice.nowMs())
      if progress.id != 0 { self.progressListeners.emit(progress) }
    }
    source.resume()
    timer = source
  }

  private func stopTimer() {
    timer?.cancel()
    timer = nil
  }

  // MARK: Helpers

  private static func check(rate: Double) throws {
    guard rate.isFinite, rate >= 0.25, rate <= 4 else {
      throw RuntimeError("Rate \(rate) is outside 0.25–4")
    }
  }

  /// Until rendering finishes: about 210 ms per Chinese character, 62 ms per English letter at the
  /// voice's normal rate (measured on the simulator voices; docs/platform.md).
  private static func estimateMs(text: String, language: SpeechLanguage) -> Double {
    let perUnit = language == .zhCn ? 210.0 : 62.0
    return max(300, Double(text.count) * perUnit)
  }
}
