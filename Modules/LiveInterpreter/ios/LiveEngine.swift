import AVFoundation
import NitroModules
import os

/// Orchestrates one listening run: two translation sessions, the audio graph, utterance
/// tracking, timing and events. Every member is used on `queue` only.
final class LiveEngine {
  static let maxGapSeconds = 8.0
  static let clipSeconds = 120
  static let levelIntervalMs = 66.0
  static let connectTimeoutSeconds = 10.0

  let events: EngineEvents
  private let log = Logger(subsystem: "com.example.ting", category: "engine")
  /// Guards the values JS reads synchronously: state, stats and route.
  private let snapshotLock = NSLock()
  private var stateValue: LiveState = .idle
  private let queue: DispatchQueue
  private let audioSession: AudioSessionController
  private let motion: HeadphoneMotionObserver

  private var config: LiveConfig?
  private var sessions: [TranslateSession] = []
  private var voices: [String: TranslationVoice] = [:]
  private var graph: AudioGraph?
  private var fileInput: FileAudioInput?
  private var tracker = UtteranceTracker(runId: "u")
  private var vad = VoiceActivity()
  private var chunker = PcmChunker(chunkSize: 640)
  private var ring: MicRingBuffer?
  private var statsValue = StageSet()
  private var playbackValue = VoiceStats()
  private var schedulerLateMaxMs = 0.0
  private var countersValue = EngineCounters()
  private var lastTickMs = 0.0
  private var routeValue: AudioRouteInfo?
  private var capturedSamples: Int64 = 0
  private var lastCaptureEndMs = 0.0
  private var lastLevelMs = 0.0
  private var inputLevel = 0.0
  // The listen control's bars (MeterEvent, §4g).
  private var meter = LevelMeter()
  private var meterPacer = MeterPacer()
  private var meterMuted = false
  /// When the last meter event was still: whether the phone was speaking. Nil after a moving one.
  private var lastStillPhone: Bool?
  private var plan: OutputPlan?
  /// Loudspeaker playback windows per voice (by target language), for the echo rules.
  private var echoGates: [String: EchoGate] = [:]
  // Output mode: `auto` resolution, the owner's one-tap override, and speaker turns.
  private var resolution = ModeResolver.resolve(requested: nil, manual: nil, earbudsConnected: false)
  private var manualMode: ModeResolver.Mode?
  private var lastEarbudsConnected: Bool?
  private var turns = TurnTaking()
  private var echoText = EchoText()
  // earsAndSpeaker delivery (see SpeakerTier and docs/live-engine.md §4).
  private var tier: SpeakerTier = .off
  private var tierDetail = ""
  private var isDualRoute = false
  /// In the `unavailable` tier: the one output is the loudspeaker (else the earbud).
  private var speakerOnly = false
  private var switcher = OutputSwitcher()
  private var switchRequest = 0
  private var switchFailures = 0
  private var lastSwitchMs = 0.0
  private var routeSwitches = 0
  private var routeSwitchMsMax = 0.0
  private var requeuedMs = 0.0
  private var echoGateEnabled = true
  /// Debug builds, replay only, with the key `offlineReplayKey`: run the audio path without the
  /// translation sessions, to measure what does not need the service (the meter) without a key.
  private var replayOffline = false
  static let offlineReplayKey = "offline-replay"
  private var echoSimulator: EchoSimulator?
  private var ticker: DispatchSourceTimer?
  private var startCompletion: (() -> Void)?
  private var usesMicrophone = true
  // Not talking over the speaker: reactions and repeats (VoiceGuard), with the microphone's view.
  private var voiceGuard = VoiceGuard(prefix: "u")
  private var lastSpeechMs = -Double.infinity
  /// Voice activity is frozen while the loudspeaker plays; it is trustworthy after this time.
  private var speechKnownSinceMs = 0.0
  // Words and phrases Ting itself plays aloud (Platform's SoundPlayer, `TingPlatformPlayback`).
  private var platformGate = EchoGate()
  private var platformObserver: NSObjectProtocol?
  private var platformGatedMs = 0.0
  /// Another app has the audio (E3).
  private var pause = AudioPause()
  private var pausedSinceMs: Double?
  private var pausedMs = 0.0
  private var tickCount = 0
  private var announcedActive = false

  /// Posted when the live session starts and stops using the audio session, so the Platform
  /// player can choose to share it without asking JavaScript. `userInfo["active"]`: Bool.
  static let sessionNotice = Notification.Name("TingLiveSessionActive")
  /// The Platform player's notice: a word is audible (`docs/platform.md`).
  static let platformNotice = Notification.Name("TingPlatformPlayback")
  /// The player's start estimate can be early or late by a buffer; open the window a little sooner.
  static let platformLeadMs = 100.0

  init(queue: DispatchQueue, events: EngineEvents) {
    self.queue = queue
    self.events = events
    audioSession = AudioSessionController(queue: queue)
    motion = HeadphoneMotionObserver(queue: queue)
    audioSession.onRouteChange = { [weak self] in self?.routeChanged() }
    motion.onChange = { [weak self] reading in
      guard let self, self.config != nil else { return }
      self.log.info("head motion \(reading.isActive ? "active" : "inactive", privacy: .public), sensor \(String(describing: reading.side), privacy: .public)")
      self.publishRoute()
    }
    audioSession.onInterruptionBegan = { [weak self] in self?.handlePause(.interruptionBegan) }
    audioSession.onInterruptionEnded = { [weak self] shouldResume in self?.handlePause(.interruptionEnded(shouldResume: shouldResume)) }
    audioSession.onAppActive = { [weak self] in self?.handlePause(.appBecameActive) }
    audioSession.onMediaServicesReset = { [weak self] in self?.graph?.restart() }
  }

  private func locked<T>(_ body: () -> T) -> T {
    snapshotLock.lock()
    defer { snapshotLock.unlock() }
    return body()
  }

  /// Safe from any thread.
  var state: LiveState { locked { stateValue } }

  private var route: AudioRouteInfo? {
    get { locked { routeValue } }
    set { locked { routeValue = newValue } }
  }

  // MARK: Lifecycle

  func start(config: LiveConfig, filePath: String?, completion: @escaping () -> Void) {
    stopEverything()
    self.config = config
    startCompletion = completion
    usesMicrophone = filePath == nil
    replayOffline = false
    #if DEBUG
    replayOffline = filePath != nil && config.apiKey == Self.offlineReplayKey
    #endif
    if config.apiKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !replayOffline {
      return fail(.nokey, "No API key")
    }
    if usesMicrophone {
      switch MicrophonePermission.status {
      case .granted: break
      case .denied: return fail(.microphonepermission, "Microphone access denied")
      case .undetermined:
        MicrophonePermission.request { [weak self] granted in
          self?.queue.async {
            guard let self, self.config != nil else { return }
            if granted { self.begin(config: config, filePath: filePath) } else { self.fail(.microphonepermission, "Microphone access denied") }
          }
        }
        return
      }
    }
    begin(config: config, filePath: filePath)
  }

  func stop() {
    stopEverything()
    setState(.idle, .none, "Stopped")
  }

  private func begin(config: LiveConfig, filePath: String?) {
    let activation: AudioSessionController.Activation
    do {
      let connected = audioSession.earbudsConnected()
      lastEarbudsConnected = connected
      manualMode = nil
      resolution = ModeResolver.resolve(requested: Self.requested(config.outputMode), manual: nil, earbudsConnected: connected)
      activation = try audioSession.activate(wantsDualRoute: resolution.mode == .earsAndSpeaker)
    } catch {
      return fail(.audiodevice, "Audio session: \(error.localizedDescription)")
    }
    if let filePath {
      do {
        fileInput = try FileAudioInput(path: filePath, queue: queue, chunkMs: chunkMs)
      } catch {
        return fail(.audiodevice, "Replay file: \(error)")
      }
    }
    let runId = String(UUID().uuidString.prefix(8))
    tracker = UtteranceTracker(runId: runId)
    vad = VoiceActivity()
    meter = LevelMeter()
    meterPacer = MeterPacer()
    meterMuted = false
    lastStillPhone = nil
    chunker = PcmChunker(chunkSize: Int(chunkMs * Double(LiveProtocol.inputSampleRate) / 1000))
    ring = config.enableClipSaving ? MicRingBuffer(seconds: Self.clipSeconds, sampleRate: LiveProtocol.inputSampleRate) : nil
    capturedSamples = 0
    echoGates = [:]
    echoText = EchoText()
    turns = TurnTaking()
    voiceGuard = Self.makeGuard(config: config, prefix: runId)
    lastSpeechMs = -Double.infinity
    speechKnownSinceMs = 0
    platformGate = EchoGate()
    platformGatedMs = 0
    pause = AudioPause()
    pausedSinceMs = nil
    pausedMs = 0
    observePlatformPlayback()
    locked {
      statsValue = StageSet()
      playbackValue = VoiceStats()
      schedulerLateMaxMs = 0
      countersValue = EngineCounters()
    }
    buildVoices()
    isDualRoute = activation.isDualRoute
    routeSwitches = 0
    routeSwitchMsMax = 0
    requeuedMs = 0
    lastSwitchMs = 0
    switchFailures = 0
    switcher = OutputSwitcher()
    chooseTier(ports: activation.ports)
    if resolution.mode == .speakerTurns { enterSpeakerTurns() }
    followMotion(earbudsConnected: lastEarbudsConnected ?? false)
    configureDebugAids(replaying: filePath != nil)
    applyPlan(ports: activation.ports, restart: false)
    setState(.connecting, .none, "Opening both sessions")
    if replayOffline {
      log.info("offline replay: no translation sessions")
      return startAudio()
    }
    let pendingLimit = Int(Self.maxGapSeconds * 1000 / chunkMs)
    sessions = [config.ownerLanguage, config.otherLanguage].map { language in
      let session = TranslateSession(target: language.stringValue, apiKey: config.apiKey, queue: queue, maxPendingMessages: pendingLimit)
      session.onStatus = { [weak self, weak session] status in
        guard let self, let session else { return }
        self.sessionStatus(status, of: session)
      }
      session.onEvent = { [weak self, weak session] event, receivedMs in
        guard let self, let session else { return }
        self.serverEvent(event, from: session, receivedMs: receivedMs)
      }
      return session
    }
    sessions.forEach { $0.connect() }
    queue.asyncAfter(deadline: .now() + Self.connectTimeoutSeconds) { [weak self] in
      guard let self, self.state == .connecting else { return }
      self.setState(.reconnecting, .network, "Sessions not ready after \(Int(Self.connectTimeoutSeconds)) s; retrying")
      self.finishStart()
    }
  }

  static func makeGuard(config: LiveConfig, prefix: String) -> VoiceGuard {
    var settings = ReactionSettings.standard
    guard let reaction = config.reaction else { return VoiceGuard(settings: settings, prefix: prefix) }
    settings.maxSpeechMs = reaction.maxSpeechMs
    settings.maxZh = Int(reaction.maxZh)
    settings.maxEn = Int(reaction.maxEn)
    settings.gapMs = reaction.gapMs
    settings.resumeMs = reaction.resumeMs
    settings.silenceMs = reaction.silenceMs
    return VoiceGuard(settings: settings, holdsReactions: reaction.holdVoice, dropsRepeats: reaction.dropRepeats, prefix: prefix)
  }

  private var chunkMs: Double {
    min(100, max(20, config?.chunkMs ?? 40))
  }

  private func buildVoices() {
    guard let config else { return }
    let owner = TranslationVoice(queue: queue, name: config.ownerLanguage.stringValue)
    let other = TranslationVoice(queue: queue, name: config.otherLanguage.stringValue)
    voices = [config.ownerLanguage.stringValue: owner, config.otherLanguage.stringValue: other]
    let graph = AudioGraph(queue: queue, ownerVoice: owner, otherVoice: other)
    if DebugAudioRecorder.isEnabled {
      let recorder = DebugAudioRecorder(runId: String(UUID().uuidString.prefix(8)))
      graph.recorder = recorder
      log.info("recording debug audio to \(recorder.directory.path, privacy: .public)")
    }
    graph.onRestartFailed = { [weak self] error in self?.fail(.audiodevice, "Audio restart: \(error.localizedDescription)") }
    graph.onRestarted = { [weak self] requeued in
      guard let self else { return }
      self.requeuedMs += requeued
      if requeued > 0 { self.log.info("engine restarted; re-queued \(Int(requeued)) ms") }
    }
    self.graph = graph
  }

  /// Picks how `earsAndSpeaker` is delivered on this phone and route.
  private func chooseTier(ports: [OutputPlan.Port]) {
    guard resolution.mode == .earsAndSpeaker else {
      tier = .off
      tierDetail = ""
      return
    }
    if isDualRoute {
      tier = .simultaneous
      tierDetail = "Earbud and phone speaker play together"
      return
    }
    if ports.contains(where: { $0.kind == .earbuds }) {
      tier = .switching
      if #available(iOS 26.2, *) {
        tierDetail = "This phone did not open the earbud and the speaker together, so the sound switches between them"
      } else {
        tierDetail = "iOS 26.2 is needed to play to the earbud and the speaker together, so the sound switches between them"
      }
      speakerOnly = false
      graph?.otherVoice.hold()
      try? audioSession.setSpeakerOverride(false)
      return
    }
    tier = .unavailable
    speakerOnly = true
    tierDetail = "No earbud connected: Chinese plays from the phone speaker; English is captions only"
    try? audioSession.setSpeakerOverride(true)
  }

  /// Debug builds: simulated room echo for replayed input, and an echo-gate switch, for measurements.
  private func configureDebugAids(replaying: Bool) {
    echoGateEnabled = true
    echoSimulator = nil
    #if DEBUG
    let defaults = UserDefaults.standard
    echoGateEnabled = !defaults.bool(forKey: "TingDisableEchoGate")
    let gain = defaults.float(forKey: "TingSimulateEchoGain")
    if replaying && gain > 0 { echoSimulator = EchoSimulator(gain: gain) }
    log.info("echo gate \(self.echoGateEnabled ? "on" : "off"), simulated echo gain \(gain)")
    #endif
  }

  /// Maps each voice to output channels for the open ports and publishes the route.
  private func applyPlan(ports: [OutputPlan.Port], restart: Bool) {
    guard let config, let graph else { return }
    let ownerGain = Float(config.ownerGain)
    let otherGain = Float(config.otherGain)
    let newPlan: OutputPlan
    switch (resolution.mode, tier) {
    case (.earsAndSpeaker, .simultaneous):
      newPlan = OutputPlan.make(ports: ports, requested: .earsAndSpeaker, ownerLeft: true, ownerGain: ownerGain, otherGain: otherGain)
    case (.speakerTurns, _):
      // One loudspeaker, one voice at a time (TurnTaking releases them in turn).
      let channels = max(1, ports.reduce(0) { $0 + max(1, $1.channels) })
      newPlan = OutputPlan(channelCount: channels,
                           ownerGains: [Float](repeating: ownerGain, count: channels),
                           otherGains: [Float](repeating: otherGain, count: channels),
                           activeMode: .bothEars, isDualUnavailable: false)
    case (.earsAndSpeaker, _):
      // One output at a time: whichever voice is released plays on all of its channels.
      let channels = max(1, ports.reduce(0) { $0 + max(1, $1.channels) })
      let ownerOn = tier == .switching || !speakerOnly
      let otherOn = tier == .switching || speakerOnly
      newPlan = OutputPlan(channelCount: channels,
                           ownerGains: [Float](repeating: ownerOn ? ownerGain : 0, count: channels),
                           otherGains: [Float](repeating: otherOn ? otherGain : 0, count: channels),
                           activeMode: .earsAndSpeaker, isDualUnavailable: tier == .unavailable)
    default:
      let requested: OutputPlan.Mode = resolution.mode == .bothEars ? .bothEars : .splitEars
      newPlan = OutputPlan.make(ports: ports, requested: requested, ownerLeft: config.ownerEar == .left,
                                ownerGain: ownerGain, otherGain: otherGain)
    }
    let changed = newPlan != plan
    plan = newPlan
    graph.ownerVoice.setGains(newPlan.ownerGains)
    graph.otherVoice.setGains(newPlan.otherGains)
    if changed && restart { graph.restart() }
    publishRoute()
  }

  private func publishRoute() {
    let requested: OutputMode = manualMode.map(Self.outputMode) ?? config?.outputMode ?? .auto
    let info = AudioRouteReader.current(plan: plan, isMonoAudioEnabled: audioSession.isMonoAudioEnabled,
                                        tier: tier, tierDetail: tierDetail, switchMs: lastSwitchMs,
                                        resolution: resolution, requested: requested, motion: motion.reading)
    route = info
    events.route.emit(info)
  }

  static func outputMode(_ mode: ModeResolver.Mode) -> OutputMode {
    switch mode {
    case .splitEars: return .splitears
    case .bothEars: return .bothears
    case .earsAndSpeaker: return .earsandspeaker
    case .speakerTurns: return .speakerturns
    }
  }

  // MARK: Switching tier

  /// Moves the single output to whichever voice has speech waiting (`OutputSwitcher` rules).
  private func updateSwitching() {
    guard tier == .switching, let graph else { return }
    let nowMs = MonotonicClock.nowMs()
    guard let target = switcher.update(nowMs: nowMs,
                                       earbudSpeech: graph.ownerVoice.hasPendingSpeech(nowMs: nowMs),
                                       speakerSpeech: graph.otherVoice.hasPendingSpeech(nowMs: nowMs)) else { return }
    // The outgoing voice is idle; hold it so anything new waits for its turn.
    (target == .speaker ? graph.ownerVoice : graph.otherVoice).hold()
    switchRequest += 1
    let request = switchRequest
    do {
      try audioSession.setSpeakerOverride(target == .speaker)
    } catch {
      return switchRefused("override failed: \(error.localizedDescription)")
    }
    log.info("switching output to \(target == .speaker ? "speaker" : "earbud", privacy: .public)")
    queue.asyncAfter(deadline: .now() + 1.5) { [weak self] in
      guard let self, self.switchRequest == request, self.switcher.pending != nil else { return }
      if self.switchLanded(ports: AudioSessionController.ports()) { self.confirmSwitch() } else { self.switchRefused("no route change within 1.5 s") }
    }
  }

  private func switchLanded(ports: [OutputPlan.Port]) -> Bool {
    guard let target = switcher.pending else { return false }
    let hasSpeaker = ports.contains { $0.kind == .speaker }
    let hasEarbud = ports.contains { $0.kind == .earbuds }
    return target == .speaker ? hasSpeaker && !hasEarbud : hasEarbud
  }

  private func confirmSwitch() {
    guard let graph, let target = switcher.pending else { return }
    let ms = switcher.confirm(nowMs: MonotonicClock.nowMs())
    lastSwitchMs = ms
    routeSwitches += 1
    routeSwitchMsMax = max(routeSwitchMsMax, ms)
    switchFailures = 0
    let nowMs = MonotonicClock.nowMs()
    let latency = route?.outputLatencyMs ?? 0
    if target == .speaker {
      let content = graph.otherVoice.release()
      if content > 0, let other = config?.otherLanguage.stringValue {
        echoGates[other, default: EchoGate()].addPlayback(startMs: nowMs + latency, endMs: nowMs + latency + content)
      }
    } else {
      graph.ownerVoice.release()
    }
    log.info("output switched to \(target == .speaker ? "speaker" : "earbud", privacy: .public) in \(Int(ms)) ms")
  }

  private func switchRefused(_ reason: String) {
    guard let graph else { return }
    let target = switcher.pending
    switcher.cancel()
    switchFailures += 1
    log.info("output switch refused: \(reason, privacy: .public)")
    // Give the output back to the voice that had it.
    if target == .speaker {
      try? audioSession.setSpeakerOverride(false)
      graph.ownerVoice.release()
    } else {
      graph.otherVoice.release()
    }
    if switchFailures >= 2 {
      tier = .unavailable
      speakerOnly = false
      tierDetail = "This phone would not switch to its speaker (\(reason)): English plays in the earbud; Chinese is captions only"
      applyPlan(ports: AudioSessionController.ports(), restart: true)
      if state == .listening { enterListening() }
    }
  }

  /// Both sessions are set up: start the audio so the first chunk goes to warm sockets.
  private func startAudio() {
    guard let graph else { return }
    do {
      if let fileInput {
        try graph.start(microphone: nil)
        fileInput.start(deliver: { [weak self] samples, endMs in self?.captured(samples, endMs: endMs) },
                        finished: { [weak self] in self?.sessions.forEach { $0.send(LiveProtocol.audioStreamEndMessage) } })
      } else {
        try graph.start(microphone: { [weak self] samples, endMs in self?.captured(samples, endMs: endMs) })
      }
    } catch {
      return fail(.audiodevice, "Audio start: \(error.localizedDescription)")
    }
    startTicker()
    enterListening()
    announceSession(true)
    finishStart()
  }

  private func enterListening() {
    let warning = route?.warning ?? RouteWarning.none
    let degraded = warning != .none && resolution.mode != .bothEars && resolution.mode != .speakerTurns
    setState(.listening, degraded ? .audioroute : .none, degraded ? "Route: \(warning.stringValue)" : "Listening")
  }

  private func finishStart() {
    let completion = startCompletion
    startCompletion = nil
    completion?()
  }

  private func fail(_ issue: LiveIssue, _ detail: String) {
    stopEverything()
    setState(.error, issue, detail)
    finishStart()
  }

  private func stopEverything() {
    announceSession(false)
    if let platformObserver { NotificationCenter.default.removeObserver(platformObserver) }
    platformObserver = nil
    motion.stop()
    ticker?.cancel()
    ticker = nil
    fileInput?.stop()
    fileInput = nil
    graph?.stop()
    graph = nil
    sessions.forEach { $0.close() }
    sessions = []
    voices = [:]
    if config != nil { audioSession.deactivate() }
    config = nil
    plan = nil
  }

  private func setState(_ newState: LiveState, _ issue: LiveIssue, _ detail: String) {
    locked { stateValue = newState }
    events.state.emit(StateEvent(state: newState, issue: issue, detail: detail, timestampMs: MonotonicClock.nowMs()))
  }

  // MARK: Sessions

  private func sessionStatus(_ status: TranslateSession.Status, of session: TranslateSession) {
    switch status {
    case .connecting:
      break
    case .ready:
      let allReady = sessions.allSatisfy { $0.isReady }
      if allReady && state == .connecting { startAudio() }
      if allReady && state == .reconnecting {
        if graph?.engine.isRunning == true { enterListening() } else { startAudio() }
      }
    case .reconnecting:
      if state == .listening || state == .connecting {
        setState(.reconnecting, .network, "Session \(session.target) reconnecting")
      }
    case .failed(let reason):
      switch reason {
      case .keyRejected: fail(.keyrejected, "The service rejected the API key")
      case .network: fail(.network, "Network unavailable")
      case .server(let detail, _): fail(.server, detail)
      }
    }
  }

  private func serverEvent(_ event: ServerEvent, from session: TranslateSession, receivedMs: Double) {
    switch event {
    case .audio(let pcm):
      graph?.recorder?.received(pcm, session: session.target)
      let voiced = AudioLevel.voicedSpan(pcm, sampleRate: LiveProtocol.outputSampleRate) != nil
      switch voiceGuard.audio(target: session.target, pcm: pcm, voiced: voiced, receivedMs: receivedMs) {
      case .play: play(pcm, target: session.target, receivedMs: receivedMs)
      case .hold: break
      case .drop: if voiced { log.debug("dropped \(session.target, privacy: .public) audio: \(self.voiceGuard.lastReason, privacy: .public)") }
      }
    case .transcript(let kind, let text, let language):
      if kind == .output {
        if isSpeakerVoice(session.target) { echoText.played(text, atMs: receivedMs) }
        voiceGuard.output(target: session.target, text: text, atMs: receivedMs)
        tracker.translation(text: text, language: language, sessionTarget: session.target, atMs: receivedMs).forEach(publish)
        voiceGuard.translation(target: session.target, usable: tracker.lastTranslationUsable, atMs: receivedMs)
      } else if kind == .input {
        if echoGateEnabled, isCaptionEcho(text: text, language: language, atMs: receivedMs) {
          return // our own loudspeaker playback, heard by the microphone
        }
        let update = tracker.source(text: text, language: language, sessionTarget: session.target, atMs: receivedMs)
        let cleaned = TranscriptCleaner.clean(text)
        if !cleaned.trimmingCharacters(in: .whitespaces).isEmpty {
          voiceGuard.input(session: session.target, text: cleaned, atMs: receivedMs, utteranceId: tracker.lastSourceUtteranceId)
        }
        if let update { publish(update) }
        runGuard(nowMs: receivedMs)
      }
    default:
      break
    }
  }

  /// Schedules one chunk of translated audio on its voice (now, or when the guard releases it).
  private func play(_ pcm: [Int16], target: String, receivedMs: Double) {
    guard let voice = voices[target] else { return }
    let voiced = AudioLevel.voicedSpan(pcm, sampleRate: LiveProtocol.outputSampleRate)
    let latency = route?.outputLatencyMs ?? 0
    guard let scheduled = voice.enqueue(pcm, voiced: voiced, outputLatencyMs: latency), let voiced else { return }
    if isSpeakerVoice(target) {
      echoGates[target, default: EchoGate()].addPlayback(startMs: scheduled.voicedStartMs, endMs: scheduled.voicedEndMs)
      if let echo = echoSimulator, let chunkStart = scheduled.chunkStartMs {
        let floats = pcm.map { Float($0) / 32768 }
        let at16k = StreamResampler(inputRate: Double(LiveProtocol.outputSampleRate), outputRate: Double(LiveProtocol.inputSampleRate)).process(floats)
        echo.add(startMs: chunkStart + latency, samples: at16k)
      }
    }
    updateSwitching()
    updateTurns()
    let voicedReceivedMs = receivedMs + Double(voiced.lowerBound) / Double(LiveProtocol.outputSampleRate) * 1000
    if let record = tracker.translationAudio(sessionTarget: target, receivedMs: voicedReceivedMs, playedMs: scheduled.voicedStartMs) {
      recordTiming(record)
    }
    if let text = tracker.voicedText(sessionTarget: target) {
      events.voice.emit(VoiceMark(utteranceId: text.utteranceId, language: target, textLength: Double(text.textLength),
                                  playAtMs: scheduled.voicedStartMs, endMs: scheduled.voicedEndMs, isEstimate: scheduled.chunkStartMs == nil))
    }
  }

  /// Re-decides reactions; plays what was held for a turn; tells JS what changed.
  private func runGuard(nowMs: Double) {
    for release in voiceGuard.update(nowMs: nowMs, lastSpeechMs: lastSpeechMs, speechKnownSinceMs: speechKnownSinceMs) {
      log.info("reaction \(release.reactionId, privacy: .public) was a turn: playing \(release.chunks.count) held chunks of \(release.target, privacy: .public)")
      for chunk in release.chunks { play(chunk.pcm, target: release.target, receivedMs: chunk.receivedMs) }
    }
    for entry in voiceGuard.book.takeChanged() {
      let signals = entry.signals
      log.info("reaction \(entry.id, privacy: .public) \(String(describing: entry.decision), privacy: .public), voice \(String(describing: entry.voice), privacy: .public) held \(Int(entry.heldMs)) ms: \(signals.text, privacy: .private)")
      events.reaction.emit(ReactionEvent(
        reactionId: entry.id, utteranceId: signals.utteranceId, language: signals.family, text: signals.text,
        holderLanguage: signals.holderFamily, startMs: signals.startMs, endMs: signals.endMs, speechMs: signals.speechMs,
        units: Double(signals.units), isShort: signals.isShort, overlapsHolder: signals.overlapsHolder,
        holderResumed: signals.holderResumed, afterQuestion: signals.afterQuestion,
        decision: Self.decision(entry.decision), voice: Self.voice(entry.voice), heldMs: entry.heldMs, timestampMs: nowMs))
    }
  }

  static func decision(_ decision: ReactionSignals.Decision) -> ReactionDecision {
    switch decision {
    case .pending: return .pending
    case .reaction: return .reaction
    case .turn: return .turn
    case .embedded: return .embedded
    }
  }

  static func voice(_ voice: ReactionBook.Voice) -> ReactionVoice {
    switch voice {
    case .none: return .none
    case .held: return .held
    case .dropped: return .dropped
    case .released: return .released
    }
  }

  // MARK: Ting's own words played aloud

  /// Words and phrases played by the Platform player: while one is audible from the loudspeaker,
  /// every session hears silence and voice activity is frozen, so it is never transcribed,
  /// translated or logged. Through earbuds the microphone cannot hear it, and nothing changes.
  private func observePlatformPlayback() {
    guard platformObserver == nil else { return }
    platformObserver = NotificationCenter.default.addObserver(forName: Self.platformNotice, object: nil, queue: nil) { [weak self] note in
      guard let info = note.userInfo, let active = info["active"] as? Bool,
            let startMs = info["startMs"] as? Double, let endMs = info["endMs"] as? Double else { return }
      let audible = info["audibleToMicrophone"] as? Bool ?? true
      self?.queue.async { self?.platformPlayback(active: active, startMs: startMs, endMs: endMs, audible: audible) }
    }
  }

  private func platformPlayback(active: Bool, startMs: Double, endMs: Double, audible: Bool) {
    guard config != nil else { return }
    if active {
      guard audible else { return }
      platformGate.addPlayback(startMs: startMs - Self.platformLeadMs, endMs: endMs)
      log.info("own playback audible \(Int(endMs - startMs)) ms: sessions hear silence")
    } else {
      platformGate.close(atMs: endMs)
    }
  }

  private func announceSession(_ active: Bool) {
    guard active != announcedActive else { return }
    announcedActive = active
    NotificationCenter.default.post(name: Self.sessionNotice, object: nil, userInfo: ["active": active])
  }

  // MARK: Another app's audio (E3)

  private func handlePause(_ event: AudioPause.Event) {
    guard config != nil, state == .listening || state == .reconnecting || state == .paused else { return }
    switch pause.handle(event) {
    case .none: break
    case .pause: pauseForOtherAudio(event)
    case .resume: resumeAfterOtherAudio()
    }
  }

  /// Stops hearing and speaking; the translation sessions stay open. Translations queued before the
  /// pause are dropped: by the time listening resumes they are stale.
  private func pauseForOtherAudio(_ event: AudioPause.Event) {
    pausedSinceMs = MonotonicClock.nowMs()
    emitMeter(nowMs: MonotonicClock.nowMs(), silent: true)
    graph?.ownerVoice.stop()
    graph?.otherVoice.stop()
    graph?.engine.pause()
    announceSession(false)
    let detail = event == .interruptionBegan ? "Another app took the audio" : "Another app is playing sound"
    log.info("paused: \(detail, privacy: .public)")
    setState(.paused, .otheraudio, detail)
  }

  private func resumeAfterOtherAudio() {
    guard let graph else { return }
    let activation: AudioSessionController.Activation
    do {
      activation = try audioSession.activate(wantsDualRoute: resolution.mode == .earsAndSpeaker)
    } catch {
      log.info("resume refused: \(error.localizedDescription, privacy: .public)")
      pause.resumeFailed()
      return
    }
    if let since = pausedSinceMs { pausedMs += MonotonicClock.nowMs() - since }
    pausedSinceMs = nil
    isDualRoute = activation.isDualRoute
    tier = .off
    switcher = OutputSwitcher()
    chooseTier(ports: activation.ports)
    applyPlan(ports: activation.ports, restart: false)
    graph.restart()
    if resolution.mode == .speakerTurns { enterSpeakerTurns() }
    announceSession(true)
    log.info("resumed after another app's audio")
    enterListening()
  }

  // MARK: Audio in

  private func captured(_ input: [Int16], endMs: Double) {
    guard !sessions.isEmpty || replayOffline, pausedSinceMs == nil else { return }
    var samples = input
    echoSimulator?.mix(into: &samples, endMs: endMs)
    capturedSamples += Int64(samples.count)
    lastCaptureEndMs = endMs
    for chunk in chunker.append(samples) {
      let message = LiveProtocol.audioMessage(chunk.samples)
      let fromMs = captureTime(of: chunk.start)
      let toMs = captureTime(of: chunk.start + Int64(chunk.samples.count))
      let audible = echoGateEnabled ? speakerPlayback(fromMs: fromMs, toMs: toMs) : []
      // A word Ting itself plays aloud is heard by every session as silence.
      let ownPlayback = echoGateEnabled && platformGate.overlapsPlayback(fromMs: fromMs, toMs: toMs)
      let isEcho = !audible.isEmpty || ownPlayback
      if ownPlayback { platformGatedMs += chunkMs }
      if isEcho { speechKnownSinceMs = toMs }
      let sentMs = MonotonicClock.nowMs()
      for session in sessions {
        // A session would translate the loudspeaker's playback of the other language back (into
        // the owner's ear, or out of the speaker again): while it is audible, that session hears
        // silence instead. The session whose own language is playing keeps the real audio, so
        // the person can keep talking; its translation of same-language echo is silent anyway.
        if ownPlayback || audible.contains(where: { $0 != session.target }) {
          session.send(LiveProtocol.audioMessage([Int16](repeating: 0, count: chunk.samples.count)))
        } else {
          session.send(message)
        }
      }
      ring?.append(chunk.samples)
      inputLevel = AudioLevel.level(chunk.samples[...])
      // While the loudspeaker plays, the detector is frozen: the phone's own voice neither starts
      // nor ends an utterance (measured: feeding it silence split the owner's ongoing sentence,
      // feeding it the echo merged separate ones).
      let events = isEcho ? [] : vad.process(chunk.samples, startSample: chunk.start)
      if !isEcho && vad.isSpeaking {
        turns.heardSpeech(atMs: toMs)
        lastSpeechMs = toMs
      }
      for event in events {
        switch event {
        case .onset(let sample):
          if !isEcho { tracker.speechStarted(atMs: captureTime(of: sample), sentAtMs: sentMs, sample: sample) }
        case .offset(let sample):
          tracker.speechEnded(atMs: captureTime(of: sample), sample: sample)
        }
      }
    }
    measure(samples)
    emitLevel(force: false)
  }

  /// The listen control's meter: every 16 ms hop of what the microphone heard, muted while the phone
  /// itself speaks from the loudspeaker (the echo gate's windows and words Ting plays aloud).
  private func measure(_ samples: [Int16]) {
    let hopMs = Double(LevelMeter.hopSize) / Double(LiveProtocol.inputSampleRate) * 1000
    var muted = meterMuted
    meter.process(samples, isVoice: vad.isVoicePresent) { hop in
      let fromMs = captureTime(of: Int64(hop * LevelMeter.hopSize))
      let toMs = fromMs + hopMs
      muted = echoGateEnabled && (!speakerPlayback(fromMs: fromMs, toMs: toMs).isEmpty || platformGate.overlapsPlayback(fromMs: fromMs, toMs: toMs))
      return muted
    }
    meterMuted = muted
    let nowMs = MonotonicClock.nowMs()
    if meterPacer.isDue(nowMs: nowMs) { emitMeter(nowMs: nowMs) }
  }

  /// Sends the meter's reading; a silent reading is sent once, not 30 times a second.
  private func emitMeter(nowMs: Double, silent: Bool = false) {
    let reading = silent ? LevelMeter.Reading(bands: [0, 0, 0, 0, 0], level: 0) : meter.reading
    let event = MeterEvent(bands: reading.bands, level: reading.level, isVoice: !silent && !meterMuted && vad.isVoicePresent,
                           isPhoneSpeaking: !silent && meterMuted, timestampMs: nowMs)
    let still = !event.isVoice && event.level == 0 && event.bands.allSatisfy { $0 == 0 }
    if still && lastStillPhone == event.isPhoneSpeaking { return }
    lastStillPhone = still ? event.isPhoneSpeaking : nil
    events.meter.emit(event)
  }

  /// Whether this voice is heard from the phone's loudspeaker: both in `speakerTurns`; in
  /// `earsAndSpeaker` the other-language voice (unless the only output left is the earbud).
  private func isSpeakerVoice(_ target: String) -> Bool {
    switch resolution.mode {
    case .speakerTurns:
      return true
    case .earsAndSpeaker:
      guard target == config?.otherLanguage.stringValue else { return false }
      return tier == .simultaneous || tier == .switching || (tier == .unavailable && speakerOnly)
    default:
      return false
    }
  }

  /// Target languages of the voices audible from the loudspeaker during a capture window.
  private func speakerPlayback(fromMs: Double, toMs: Double) -> [String] {
    echoGates.compactMap { target, gate in
      isSpeakerVoice(target) && gate.overlapsPlayback(fromMs: fromMs, toMs: toMs) ? target : nil
    }
  }

  /// A source caption in the language the loudspeaker was just playing is the echo of it.
  private func isCaptionEcho(text: String, language: String, atMs: Double) -> Bool {
    let family = ScriptFamily.of(text).languageFamily ?? LanguageFamily.of(language)
    if echoText.isEcho(text, atMs: atMs) { return true }
    return echoGates.contains { target, gate in
      isSpeakerVoice(target) && LanguageFamily.of(target) == family && gate.coversCaption(atMs: atMs)
    }
  }

  // MARK: Output modes

  static func requested(_ mode: OutputMode) -> ModeResolver.Mode? {
    switch mode {
    case .auto: return nil
    case .splitears: return .splitEars
    case .bothears: return .bothEars
    case .earsandspeaker: return .earsAndSpeaker
    case .speakerturns: return .speakerTurns
    }
  }

  /// The owner's one-tap choice while listening (`auto` hands the choice back).
  func setOutputMode(_ mode: OutputMode) {
    guard let config else { return }
    manualMode = Self.requested(mode)
    let next = ModeResolver.resolve(requested: Self.requested(config.outputMode), manual: manualMode,
                                    earbudsConnected: audioSession.earbudsConnected())
    transition(to: next)
  }

  /// Applies a new resolution live: the translation sessions keep running, speech waiting in the
  /// voices is held across the change and played afterwards, audio on the player is re-queued.
  private func transition(to next: ModeResolver.Resolution) {
    let previous = resolution.mode
    resolution = next
    guard let graph, next.mode != previous else { return publishRoute() }
    log.info("output mode \(String(describing: previous), privacy: .public) → \(String(describing: next.mode), privacy: .public): \(next.reason, privacy: .public)")
    graph.ownerVoice.hold()
    graph.otherVoice.hold()
    switcher = OutputSwitcher()
    try? audioSession.setSpeakerOverride(false)
    let activation: AudioSessionController.Activation
    do {
      activation = try audioSession.activate(wantsDualRoute: next.mode == .earsAndSpeaker)
    } catch {
      return fail(.audiodevice, "Audio session: \(error.localizedDescription)")
    }
    isDualRoute = activation.isDualRoute
    tier = .off
    chooseTier(ports: activation.ports)
    applyPlan(ports: activation.ports, restart: false)
    graph.restart()
    switch next.mode {
    case .speakerTurns:
      enterSpeakerTurns()
    case .earsAndSpeaker where tier == .switching:
      graph.ownerVoice.release()
    default:
      graph.ownerVoice.release()
      graph.otherVoice.release()
    }
    if state == .listening { enterListening() }
  }

  /// Head motion only matters while earbuds are connected.
  private func followMotion(earbudsConnected: Bool) {
    if earbudsConnected { motion.start() } else { motion.stop() }
  }

  /// After the owner granted Motion access while listening.
  func motionAccessChanged() {
    followMotion(earbudsConnected: lastEarbudsConnected ?? false)
  }

  /// No earbuds: the loudspeaker (not the receiver) plays both voices, each held until its turn.
  private func enterSpeakerTurns() {
    try? audioSession.setSpeakerOverride(true)
    graph?.ownerVoice.hold()
    graph?.otherVoice.hold()
  }

  /// speakerTurns: hold translations while someone talks; then play the oldest waiting one.
  private func updateTurns() {
    guard resolution.mode == .speakerTurns, let graph, let config else { return }
    let nowMs = MonotonicClock.nowMs()
    let voices = [(config.ownerLanguage.stringValue, graph.ownerVoice), (config.otherLanguage.stringValue, graph.otherVoice)]
    let turnActive = turns.isTurnActive(nowMs: nowMs)
    for (_, voice) in voices where turnActive && !voice.isPlayingSpeech(nowMs: nowMs) {
      voice.hold()
    }
    let anyPlaying = voices.contains { $0.1.isPlayingSpeech(nowMs: nowMs) }
    let held = voices.filter { $0.1.isHeld }.map { (name: $0.0, speechSinceMs: $0.1.heldSpeechSinceMs) }
    guard let name = TurnTaking.next(nowMs: nowMs, turnActive: turnActive, anyPlaying: anyPlaying, held: held),
          let voice = voices.first(where: { $0.0 == name })?.1 else { return }
    let content = voice.release()
    let latency = route?.outputLatencyMs ?? 0
    echoGates[name, default: EchoGate()].addPlayback(startMs: nowMs + latency, endMs: nowMs + latency + content)
    // Hold the other voice again so only one plays at a time.
    voices.first { $0.0 != name }?.1.hold()
    log.info("turn over; playing \(name, privacy: .public) (\(Int(content)) ms waited)")
  }

  /// Monotonic ms when a microphone sample was captured.
  private func captureTime(of sample: Int64) -> Double {
    lastCaptureEndMs - Double(capturedSamples - sample) / Double(LiveProtocol.inputSampleRate) * 1000
  }

  // MARK: Out

  private func startTicker() {
    let timer = DispatchSource.makeTimerSource(queue: queue)
    timer.schedule(deadline: .now() + .milliseconds(100), repeating: .milliseconds(100))
    lastTickMs = MonotonicClock.nowMs() + 100
    timer.setEventHandler { [weak self] in
      guard let self else { return }
      let nowMs = MonotonicClock.nowMs()
      let late = max(0, nowMs - self.lastTickMs - 100)
      self.lastTickMs = nowMs
      let total = self.voices.values.reduce(VoiceStats()) { $0 + $1.stats }
      let counters = EngineCounters(
        switches: self.routeSwitches, switchMsMax: self.routeSwitchMsMax, requeuedMs: self.requeuedMs,
        reactionDroppedMs: self.voiceGuard.reactionDroppedMs.values.reduce(0, +),
        repeatDroppedMs: self.voiceGuard.repeatDroppedMs.values.reduce(0, +),
        platformGatedMs: self.platformGatedMs,
        pausedMs: self.pausedMs + (self.pausedSinceMs.map { nowMs - $0 } ?? 0))
      self.locked {
        self.playbackValue = total
        self.schedulerLateMaxMs = max(self.schedulerLateMaxMs, late)
        self.countersValue = counters
      }
      self.updateSwitching()
      self.updateTurns()
      self.tracker.tick(nowMs: nowMs).forEach(self.publish)
      self.runGuard(nowMs: nowMs)
      self.tickCount += 1
      if self.tickCount % 5 == 0, self.usesMicrophone {
        self.handlePause(.otherAudio(playing: AudioSessionController.isOtherAudioPlaying, atMs: nowMs))
      }
      self.emitLevel(force: false)
    }
    ticker = timer
    timer.resume()
  }

  private func emitLevel(force: Bool) {
    let nowMs = MonotonicClock.nowMs()
    guard force || nowMs - lastLevelMs >= Self.levelIntervalMs, let config else { return }
    lastLevelMs = nowMs
    let owner = voices[config.ownerLanguage.stringValue]?.isPlayingSpeech(nowMs: nowMs) ?? false
    let other = voices[config.otherLanguage.stringValue]?.isPlayingSpeech(nowMs: nowMs) ?? false
    events.level.emit(LevelEvent(inputLevel: inputLevel, isSpeechDetected: vad.isSpeaking,
                                 isOwnerEarPlaying: owner, isOtherEarPlaying: other, timestampMs: nowMs))
  }

  private func publish(_ update: TranscriptUpdate) {
    let session = LiveLanguage(fromString: update.sessionTarget) ?? .en
    let segments = update.role == .source
      ? update.segments.map { TranscriptSegment(text: $0.text, language: $0.family, units: Double($0.units), startMs: $0.startMs, endMs: $0.endMs) }
      : nil
    events.transcript.emit(TranscriptEvent(
      utteranceId: update.utteranceId, role: update.role == .source ? .source : .translation,
      session: session, language: update.language, text: update.text, isFinal: update.isFinal,
      timestampMs: update.atMs, speechStartMs: update.speechStartMs, segments: segments))
  }

  private func recordTiming(_ record: TimingRecord) {
    locked { statsValue.add(record) }
    log.info("utterance \(record.utteranceId, privacy: .public) capture \(Int(record.firstAudioSentMs - record.speechStartMs)) model \(Int(record.firstTranslationReceivedMs - record.firstAudioSentMs)) playout \(Int(record.firstTranslationPlayedMs - record.firstTranslationReceivedMs)) lag \(Int(record.firstTranslationPlayedMs - record.speechStartMs)) ms")
    events.timing.emit(UtteranceTiming(
      utteranceId: record.utteranceId, sourceLanguage: record.sourceLanguage, speechStartMs: record.speechStartMs,
      firstAudioSentMs: record.firstAudioSentMs, firstTranslationReceivedMs: record.firstTranslationReceivedMs,
      firstTranslationPlayedMs: record.firstTranslationPlayedMs,
      lagMs: record.firstTranslationPlayedMs - record.speechStartMs))
  }

  private func routeChanged() {
    guard let config else { return }
    // Earbuds connected or disconnected: the owner's manual choice ends and `auto` decides again.
    let connected = audioSession.earbudsConnected()
    if connected != lastEarbudsConnected {
      lastEarbudsConnected = connected
      followMotion(earbudsConnected: connected)
      manualMode = nil
      let next = ModeResolver.resolve(requested: Self.requested(config.outputMode), manual: nil, earbudsConnected: connected)
      if next.mode != resolution.mode { return transition(to: next) }
      resolution = next
    }
    let ports = AudioSessionController.ports()
    if tier == .switching, switcher.pending != nil, switchLanded(ports: ports) {
      confirmSwitch()
    } else if tier == .switching, switcher.pending == nil, switcher.current == .earbud, !ports.contains(where: { $0.kind == .earbuds }) {
      tier = .unavailable
      speakerOnly = true
      tierDetail = "The earbud disconnected: Chinese plays from the phone speaker; English is captions only"
      graph?.otherVoice.release()
      try? audioSession.setSpeakerOverride(true)
    } else if tier == .unavailable, resolution.mode == .earsAndSpeaker, ports.contains(where: { $0.kind == .earbuds }) {
      chooseTier(ports: ports)
      if tier == .switching { switcher = OutputSwitcher() }
    }
    applyPlan(ports: AudioSessionController.ports(), restart: true)
    if state == .listening { enterListening() }
  }

  // MARK: Queries

  /// Safe from any thread.
  func latencySummary() -> LatencySummary {
    locked { statsValue.summary(playback: playbackValue, schedulerLateMaxMs: schedulerLateMaxMs, counters: countersValue) }
  }

  /// Safe from any thread; reads the system route when no run has published one.
  func currentRoute() -> AudioRouteInfo {
    route ?? AudioRouteReader.current(plan: nil, isMonoAudioEnabled: false, tier: .off, tierDetail: "", switchMs: 0,
                                      resolution: nil, requested: .auto)
  }

  /// Writes the utterance's microphone audio (with 200 ms before and 300 ms after) as WAV.
  func saveClip(utteranceId: String) throws -> String {
    guard let ring else { throw RuntimeError("Clip saving is off for this run") }
    guard let utterance = tracker.utterance(id: utteranceId), utterance.startSample >= 0 else {
      throw RuntimeError("Unknown utterance \(utteranceId)")
    }
    let rate = Int64(LiveProtocol.inputSampleRate)
    let end = utterance.endSample >= 0 ? utterance.endSample : capturedSamples
    guard let samples = ring.extract(start: utterance.startSample - rate / 5, end: end + rate * 3 / 10) else {
      throw RuntimeError("Audio for \(utteranceId) is no longer buffered")
    }
    let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("clips", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let file = directory.appendingPathComponent("\(utteranceId).wav")
    try WavEncoder.encode(samples, sampleRate: LiveProtocol.inputSampleRate).write(to: file, options: .atomic)
    return file.path
  }
}
