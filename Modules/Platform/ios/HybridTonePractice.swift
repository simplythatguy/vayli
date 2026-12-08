import AVFoundation
import NitroModules
import PlatformTone

/// Tone practice: records one attempt, tracks its pitch while it is spoken, and judges each
/// syllable's tone with the shared C++ core (cpp/tone). JS calls return at once; capture, analysis
/// and every piece of attempt state live on `queue`.
final class HybridTonePractice: HybridTonePracticeSpec {
  private let queue = DispatchQueue(label: "ting.platform.tone", qos: .userInitiated)
  private let traceListeners = ListenerSet<ToneTrace>()
  private let stopListeners = ListenerSet<ToneStopReason>()
  private var attempt: ToneRecording?
  private var speaker: TTSpeaker?
  private var liveObserver: UUID?

  override init() throws {
    try super.init()
    liveObserver = LiveSessionWatch.shared.observe { [weak self] active in
      guard active, let self else { return }
      self.queue.async { self.attempt?.fail(RuntimeError("Live listening started")) }
    }
  }

  deinit {
    if let liveObserver { LiveSessionWatch.shared.remove(liveObserver) }
  }

  // MARK: JS API

  var microphoneAccess: MicrophoneAccess { MicrophoneAuthorization.status }

  func requestMicrophoneAccess() throws -> any Promise<Bool> {
    let promise = Promise_bool.pending()
    switch MicrophoneAuthorization.status {
    case .granted: promise.resolve(result: true)
    case .denied: promise.resolve(result: false)
    case .undetermined: MicrophoneAuthorization.request { promise.resolve(result: $0) }
    }
    return promise
  }

  func start(tones: [Double], options: ToneRecordOptions) throws -> any Promise<Void> {
    let promise = Promise_void.pending()
    guard let expected = Self.validate(tones) else {
      promise.reject(error: RuntimeError("Expected 1–\(TT_MAX_SYLLABLES) tones, each 1–5"))
      return promise
    }
    let begin = { [weak self] in
      guard let self else { return }
      self.queue.async {
        do {
          try self.begin(expected, options: options)
          promise.resolve()
        } catch {
          promise.reject(error: error)
        }
      }
    }
    if options.sourceFile != nil { begin(); return promise }
    switch MicrophoneAuthorization.status {
    case .granted: begin()
    case .denied: promise.reject(error: RuntimeError("Microphone access is off"))
    case .undetermined:
      MicrophoneAuthorization.request { granted in
        if granted { begin() } else { promise.reject(error: RuntimeError("Microphone access is off")) }
      }
    }
    return promise
  }

  func finish() throws -> any Promise<ToneAttempt> {
    let calledAt = CACurrentMediaTime()
    let promise = Promise___Platform__ToneAttempt.pending()
    queue.async { [self] in
      guard let current = attempt else {
        promise.reject(error: RuntimeError("No attempt is recording"))
        return
      }
      if let failure = current.failure {
        attempt = nil
        promise.reject(error: failure)
        return
      }
      if current.stopReason == nil { current.stop(.finish) }
      // One more hop so microphone buffers already queued behind this block are analysed too.
      queue.async { [self] in
        var result = current.result ?? current.analyse(speaker: knownSpeaker())
        attempt = nil
        if current.stopReason == .finish { result = result.with(analysisMs: (CACurrentMediaTime() - calledAt) * 1000) }
        learn(from: current)
        promise.resolve(result: result)
        current.releaseSession()
      }
    }
    return promise
  }

  func cancel() throws {
    queue.async { [self] in
      attempt?.stop(.finish)
      attempt?.releaseSession()
      attempt = nil
    }
  }

  func analyzeFile(path: String, tones: [Double]) throws -> any Promise<ToneAttempt> {
    let promise = Promise___Platform__ToneAttempt.pending()
    guard let expected = Self.validate(tones) else {
      promise.reject(error: RuntimeError("Expected 1–\(TT_MAX_SYLLABLES) tones, each 1–5"))
      return promise
    }
    queue.async { [self] in
      do {
        let samples = try ToneFileInput.read(URL(fileURLWithPath: path))
        let started = CACurrentMediaTime()
        let tracker = tt_tracker_create()!
        defer { tt_tracker_destroy(tracker) }
        samples.withUnsafeBufferPointer { tt_tracker_push(tracker, $0.baseAddress, Int32($0.count)) }
        let result = ToneRecording.analyse(tracker: tracker, tones: expected, speaker: knownSpeaker(), stopReason: .finish)
        promise.resolve(result: result.attempt.with(analysisMs: (CACurrentMediaTime() - started) * 1000))
      } catch {
        promise.reject(error: error)
      }
    }
    return promise
  }

  func resetSpeaker() throws {
    queue.async { [self] in
      speaker = tt_speaker_default()
      ToneSpeakerStore.reset()
    }
  }

  func addOnTraceListener(listener: any Callback<(ToneTrace), Void>) throws -> PlatformSubscription {
    traceListeners.add(listener)
  }

  func addOnStopListener(listener: any Callback<(ToneStopReason), Void>) throws -> PlatformSubscription {
    stopListeners.add(listener)
  }

  // MARK: Recording (on `queue`)

  private static func validate(_ tones: [Double]) -> [Int32]? {
    guard !tones.isEmpty, tones.count <= Int(TT_MAX_SYLLABLES) else { return nil }
    let out = tones.map { Int32($0) }
    return out.allSatisfy({ (1...5).contains($0) }) ? out : nil
  }

  private func knownSpeaker() -> TTSpeaker {
    if let speaker { return speaker }
    let loaded = ToneSpeakerStore.load()
    speaker = loaded
    return loaded
  }

  /// Keeps the voice range learned from an attempt that was clearly heard.
  private func learn(from recording: ToneRecording) {
    guard let after = recording.speakerAfter else { return }
    speaker = after
    ToneSpeakerStore.save(after)
  }

  private func begin(_ tones: [Int32], options: ToneRecordOptions) throws {
    if let current = attempt {
      if current.stopReason == nil { throw RuntimeError("An attempt is already recording") }
      current.releaseSession()
      attempt = nil
    }
    let input: ToneInput
    var ownsSession = false
    if let file = options.sourceFile {
      input = ToneFileInput(path: file, queue: queue)
    } else {
      if LiveSessionWatch.shared.isActive { throw RuntimeError("Live listening holds the microphone") }
      try ToneAudioSession.begin()
      ownsSession = true
      input = ToneMicrophone(queue: queue)
    }
    let recording = ToneRecording(
      tones: tones, input: input, ownsSession: ownsSession, autoStop: options.autoStop, speaker: knownSpeaker(), queue: queue,
      traces: traceListeners, stops: stopListeners)
    do {
      try recording.start()
    } catch {
      recording.releaseSession()
      throw error
    }
    attempt = recording
  }
}

/// One attempt: its tracker, input, stop rules and live traces. Confined to the practice queue.
final class ToneRecording {
  let tones: [Int32]
  private let tracker: OpaquePointer
  private let input: ToneInput
  private let autoStop: Bool
  private let speaker: TTSpeaker
  private let queue: DispatchQueue
  private let traces: ListenerSet<ToneTrace>
  private let stops: ListenerSet<ToneStopReason>
  private var ownsSession: Bool
  private var timer: DispatchSourceTimer?
  private var tracesSent = 0
  private var interruption: NSObjectProtocol?
  private(set) var stopReason: ToneStopReason?
  private(set) var failure: Error?
  private(set) var result: ToneAttempt?
  private(set) var speakerAfter: TTSpeaker?
  private var analysed = false

  init(tones: [Int32], input: ToneInput, ownsSession: Bool, autoStop: Bool, speaker: TTSpeaker, queue: DispatchQueue,
       traces: ListenerSet<ToneTrace>, stops: ListenerSet<ToneStopReason>) {
    self.tones = tones
    tracker = tt_tracker_create()!
    self.input = input
    self.ownsSession = ownsSession
    self.autoStop = autoStop
    self.speaker = speaker
    self.queue = queue
    self.traces = traces
    self.stops = stops
  }

  deinit {
    timer?.cancel()
    if let interruption { NotificationCenter.default.removeObserver(interruption) }
    tt_tracker_destroy(tracker)
  }

  /// Length limit: generous for a learner, bounded so a forgotten attempt ends.
  private var maxMs: Float { min(2500 + 1200 * Float(tones.count), 15_000) }

  func start() throws {
    if ownsSession {
      interruption = NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { [weak self] note in
        guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt, AVAudioSession.InterruptionType(rawValue: raw) == .began else { return }
        self?.queue.async { self?.fail(RuntimeError("Recording was interrupted")) }
      }
    }
    try input.start { [weak self] samples in self?.push(samples) }
    let timer = DispatchSource.makeTimerSource(queue: queue)
    timer.schedule(deadline: .now() + .milliseconds(100), repeating: .milliseconds(100), leeway: .milliseconds(5))
    timer.setEventHandler { [weak self] in self?.check() }
    self.timer = timer
    timer.resume()
  }

  /// Audio still queued when the tap stopped the input belongs to the attempt; nothing after the
  /// analysis or a failure does.
  private func push(_ samples: [Float]) {
    guard result == nil, failure == nil, !analysed else { return }
    samples.withUnsafeBufferPointer { tt_tracker_push(tracker, $0.baseAddress, Int32($0.count)) }
  }

  /// Every 100 ms: send finished syllables' pitch, and stop on silence, no speech or length.
  private func check() {
    guard stopReason == nil else { return }
    var activity = TTActivity()
    tt_tracker_activity(tracker, Int32(tones.count), &activity)
    if tracesSent < tones.count {
      var partial = TTAttempt()
      var known = speaker
      tt_partial(tracker, tones, Int32(tones.count), &known, &partial)
      withUnsafePointer(to: &partial) { attempt in
        while tracesSent < Int(attempt.pointee.count) {
          if let s = tt_attempt_syllable(attempt, Int32(tracesSent)) {
            traces.emit(ToneTrace(index: Double(tracesSent), contour: Self.contour(s)))
          }
          tracesSent += 1
        }
      }
    }
    var reason: ToneStopReason?
    if autoStop, activity.speechStarted != 0, activity.trailingSilenceMs >= tt_trailing_silence_limit_ms(&activity, Int32(tones.count)) {
      reason = .silence
    } else if activity.speechStarted == 0, activity.elapsedMs >= 6000 {
      reason = .nospeech
    } else if activity.elapsedMs >= maxMs {
      reason = .maxlength
    }
    guard let reason else { return }
    stop(reason)
    let started = CACurrentMediaTime()
    result = analyse(speaker: speaker).with(analysisMs: (CACurrentMediaTime() - started) * 1000)
    stops.emit(reason)
    releaseSession()
  }

  func stop(_ reason: ToneStopReason) {
    guard stopReason == nil else { return }
    stopReason = reason
    timer?.cancel()
    timer = nil
    input.stop()
  }

  /// Recording failed (interrupted, live listening took the microphone): the app hears it as a stop, as it hears
  /// silence, and its `finish()` rejects with the error.
  func fail(_ error: Error) {
    guard failure == nil, result == nil else { return }
    failure = error
    stop(.finish)
    releaseSession()
    stops.emit(.finish)
  }

  func releaseSession() {
    if let interruption {
      NotificationCenter.default.removeObserver(interruption)
      self.interruption = nil
    }
    guard ownsSession else { return }
    ownsSession = false
    ToneAudioSession.end()
  }

  func analyse(speaker: TTSpeaker) -> ToneAttempt {
    analysed = true
    let out = Self.analyse(tracker: tracker, tones: tones, speaker: speaker, stopReason: stopReason ?? .finish)
    speakerAfter = out.speakerAfter
    return out.attempt
  }

  static func analyse(tracker: OpaquePointer, tones: [Int32], speaker: TTSpeaker, stopReason: ToneStopReason) -> (attempt: ToneAttempt, speakerAfter: TTSpeaker?) {
    var raw = TTAttempt()
    var known = speaker
    tt_analyze(tracker, tones, Int32(tones.count), &known, &raw)
    let syllables: [ToneSyllable] = withUnsafePointer(to: &raw) { attempt in
      (0..<Int(attempt.pointee.count)).compactMap { i in
        guard let s = tt_attempt_syllable(attempt, Int32(i)) else { return nil }
        let p = s.pointee
        return ToneSyllable(
          expected: Double(p.expected), detected: Double(p.detected), best: Double(p.best), verdict: verdict(p.verdict),
          confidence: Double(p.confidence), probabilities: (1...5).map { Double(tt_syllable_posterior(s, Int32($0))) },
          contour: contour(s), startMs: Double(p.startMs), endMs: Double(p.endMs), voicedMs: Double(p.voicedMs))
      }
    }
    let recordedMs = Double(tt_tracker_frame_count(tracker)) * 10
    let attempt = ToneAttempt(
      syllables: syllables, score: Double(raw.score), syllablesHeard: Double(raw.nucleiHeard), countMismatch: raw.countMismatch != 0,
      nothingHeard: raw.nothingHeard != 0, speechMs: Double(raw.speechEndMs - raw.speechStartMs), recordedMs: recordedMs, analysisMs: 0,
      stopReason: stopReason)
    let learned = raw.nothingHeard == 0 && raw.countMismatch == 0 ? raw.speakerAfter : nil
    return (attempt, learned)
  }

  private static func contour(_ s: UnsafePointer<TTSyllable>) -> [Double] {
    (0..<Int(s.pointee.contourCount)).map { Double(tt_syllable_contour(s, Int32($0))) }
  }

  private static func verdict(_ v: TTVerdict) -> ToneVerdict {
    switch v {
    case TT_VERDICT_MATCH: return .match
    case TT_VERDICT_MISMATCH: return .mismatch
    case TT_VERDICT_UNCLEAR: return .unclear
    default: return .silent
    }
  }
}

private extension ToneAttempt {
  func with(analysisMs: Double) -> ToneAttempt {
    ToneAttempt(
      syllables: syllables, score: score, syllablesHeard: syllablesHeard, countMismatch: countMismatch, nothingHeard: nothingHeard,
      speechMs: speechMs, recordedMs: recordedMs, analysisMs: analysisMs, stopReason: stopReason)
  }
}
