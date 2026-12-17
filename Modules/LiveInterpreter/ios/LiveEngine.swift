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
  private let log = Logger(subsystem: "com.simplythatguy.vayli", category: "engine")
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
  /// The owner's places and microphone (`LiveConfig` at start, `setPlaces` while listening), what they resolve to on
  /// this route, and the delivery applied to the audio session and graph.
  private var choice = AudioPlaces.Choice.automatic
  private var placed = AudioPlaces.Outcome.automatic
  private var applied: Delivery?
  /// The microphone recording (the AirPods' only once the audio session confirmed it).
  private var inputInUse: AudioPlaces.Input = .phone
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
  /// Talk-over (§4 "Talk-over"): someone speaking while the loudspeaker plays. The detector, the microphone
  /// path's gate that uses it, and the loudspeaker voices paused for the talker until they stop.
  private var talkOverEnabled = true
  private var talkOver: TalkOverDetector?
  private var captureGate = CaptureGate(detector: nil)
  private var talkOverHeld: Set<String> = []
  private var talkOverCount = 0
  private var talkOverReactions = 0
  /// The route and volume the detector's echo path was learned under (`echoPathKey`).
  private var talkOverKey = ""
  /// A talk-over stretch just ended under the loudspeaker: the voice detector hears the cleaned microphone until it
  /// has closed the talker's utterance (otherwise it would stay open, frozen, until the phone stops).
  private var talkClosing = false
  private var talkOverPausedMs = 0.0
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
  /// Another recorder in the app (tone practice) holds the microphone: nothing is heard or spoken, the
  /// translation sessions stay open (`holdMicrophone`).
  private var micHeld = false
  // Speaker identity (docs/speaker-id.md §7, live-engine §4i): segments out to app-speakerid,
  // decisions back, and E2 (a translation is not voiced to the person who said it).
  static let speakerSegmentNotice = Notification.Name("TingSpeakerSegment")
  static let speakerDecisionNotice = Notification.Name("TingSpeakerDecision")
  /// Calls while the person is still talking: the first 1.5 s, then the first 2.5 s (the module caps
  /// confidence by length below 2 s of speech, so only the second can be sure enough to mute).
  static let earlySamples: [Int64] = [24_000, 40_000]
  private var speakerGate = SpeakerGate(ownerTarget: "en", otherTarget: "zh-Hans")
  private var speakerObserver: NSObjectProtocol?
  /// Calls still to make while the person talks: utterance, and the end of the range to send.
  private var earlyPending: [(id: String, endSample: Int64)] = []
  /// Microphone sample ranges the echo gates covered (the phone's own voice), zeroed in segments.
  private var echoRanges: [Range<Int64>] = []
  private var speakerEvents: [String: SpeakerEvent] = [:]
  private var announcedMutes: Set<String> = []
  private var speakerSegments = 0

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
    audioSession.onRouteChange = { [weak self] reason in self?.routeChanged(reason) }
    motion.onChange = { [weak self] reading in
      guard let self, self.config != nil else { return }
      self.log.info("head motion \(reading.isActive ? "active" : "inactive", privacy: .public), sensor \(String(describing: reading.side), privacy: .public)")
      self.publishRoute()
    }
    audioSession.onInterruptionBegan = { [weak self] in self?.handlePause(.interruptionBegan) }
    audioSession.onInterruptionEnded = { [weak self] shouldResume in self?.handlePause(.interruptionEnded(shouldResume: shouldResume)) }
    audioSession.onAppActive = { [weak self] in
      self?.handlePause(.appBecameActive)
      self?.wakeSessions("app active")
    }
    audioSession.onMediaServicesReset = { [weak self] in self?.graph?.restart() }
    audioSession.onVolumeChange = { [weak self] in
      guard let self, self.talkOver != nil else { return }
      self.echoPathChanged("volume changed")
    }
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
      log.info("route before start (earbuds \(connected, privacy: .public)): \(AudioSessionController.routeLine(), privacy: .public)")
      lastEarbudsConnected = connected
      manualMode = nil
      choice = Self.choice(english: config.englishPlace, chinese: config.chinesePlace, input: config.inputSource, ownerLanguage: config.ownerLanguage)
      // The AirPods' microphone is tried when asked for; the session says whether it records.
      placed = AudioPlaces.resolve(choice, earbudsConnected: connected, airpodsMicAvailable: connected || audioSession.airpodsMicAvailable())
      resolution = resolveMode(manual: nil, earbudsConnected: connected)
      activation = try audioSession.activate(wantsDualRoute: resolution.mode == .earsAndSpeaker, input: placed.input)
      if activation.input != placed.input {
        placed = AudioPlaces.resolve(choice, earbudsConnected: connected, airpodsMicAvailable: false)
        resolution = resolveMode(manual: nil, earbudsConnected: connected)
      }
      inputInUse = activation.input
      applied = Delivery(mode: resolution.mode, places: activePlaces, input: inputInUse)
      log.info("route after activate (mode \(String(describing: self.resolution.mode), privacy: .public), places \(self.describePlaces(), privacy: .public), dual \(activation.isDualRoute, privacy: .public)): \(AudioSessionController.routeLine(), privacy: .public)")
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
    loggedUnplaced = 0
    vad = VoiceActivity()
    meter = LevelMeter()
    meterPacer = MeterPacer()
    meterMuted = false
    lastStillPhone = nil
    chunker = PcmChunker(chunkSize: Int(chunkMs * Double(LiveProtocol.inputSampleRate) / 1000))
    // Always kept: speaker identity reads utterances from it (saveClip still needs enableClipSaving).
    ring = MicRingBuffer(seconds: Self.clipSeconds, sampleRate: LiveProtocol.inputSampleRate)
    speakerGate = SpeakerGate(ownerTarget: config.ownerLanguage.stringValue, otherTarget: config.otherLanguage.stringValue)
    earlyPending = []
    echoRanges = []
    speakerEvents = [:]
    announcedMutes = []
    speakerSegments = 0
    observeSpeakerDecisions()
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
    micHeld = false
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
    talkOver = echoGateEnabled && talkOverEnabled ? TalkOverDetector() : nil
    talkOverKey = echoPathKey()
    if let talkOver, let stored = Self.storedEchoPaths()[talkOverKey] {
      talkOver.restore(stored)
      log.info("talk-over starts from the echo path learned before for \(self.talkOverKey, privacy: .public); it decides once that path fits again")
    }
    captureGate = CaptureGate(detector: talkOver)
    talkOverHeld = []
    talkOverCount = 0
    talkOverReactions = 0
    talkClosing = false
    talkOverPausedMs = 0
    applyPlan(ports: activation.ports, restart: false)
    setState(.connecting, .none, "Opening both sessions")
    if replayOffline {
      log.info("offline replay: no translation sessions")
      return startAudio()
    }
    let pendingLimit = Int(Self.maxGapSeconds * 1000 / chunkMs)
    sessions = [config.ownerLanguage, config.otherLanguage].map { language in
      let session = TranslateSession(target: language.stringValue, apiKey: config.apiKey, queue: queue, maxPendingMessages: pendingLimit)
      session.silenceMessage = LiveProtocol.audioMessage([Int16](repeating: 0, count: chunker.chunkSize))
      session.onStatus = { [weak self, weak session] status in
        guard let self, let session else { return }
        self.sessionStatus(status, of: session)
      }
      session.onEvent = { [weak self, weak session] event, receivedMs, connection in
        guard let self, let session else { return }
        self.serverEvent(event, from: session, connection: connection, receivedMs: receivedMs)
      }
      return session
    }
    sessions.forEach { $0.connect() }
    #if DEBUG
    // Measurement only: `defaults write com.simplythatguy.vayli TingForceRotationAfterMs 14000` replaces both
    // connections that long after start, as the server's goAway does about every 10 minutes.
    let rotateAfterMs = UserDefaults.standard.integer(forKey: "TingForceRotationAfterMs")
    if rotateAfterMs > 0 {
      let rotating = sessions
      queue.asyncAfter(deadline: .now() + .milliseconds(rotateAfterMs)) { [weak self] in
        guard let self, self.sessions.first === rotating.first else { return }
        self.log.info("forcing a connection rotation")
        rotating.forEach { $0.rotateNow() }
      }
    }
    #endif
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
    for (target, voice) in voices {
      voice.onPlayerAudio = { [weak self] pcm, startMs, rate in self?.loudspeakerPlays(pcm, target: target, startMs: startMs, rate: rate) }
    }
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
      speakerVoice?.hold()
      try? audioSession.setSpeakerOverride(false)
      return
    }
    tier = .unavailable
    speakerOnly = true
    tierDetail = "No earbud connected: \(speakerLanguageName) plays from the phone speaker; \(earLanguageName) is captions only"
    try? audioSession.setSpeakerOverride(true)
  }

  /// Debug builds: simulated room echo for replayed input, and an echo-gate switch, for measurements.
  private func configureDebugAids(replaying: Bool) {
    echoGateEnabled = true
    talkOverEnabled = true
    echoSimulator = nil
    #if DEBUG
    let defaults = UserDefaults.standard
    echoGateEnabled = !defaults.bool(forKey: "TingDisableEchoGate")
    // Measurement only: the gate as before talk-over detection (`defaults write com.simplythatguy.vayli TingDisableTalkOver -bool YES`).
    talkOverEnabled = !defaults.bool(forKey: "TingDisableTalkOver")
    let gain = defaults.float(forKey: "TingSimulateEchoGain")
    if replaying && gain > 0 { echoSimulator = EchoSimulator(gain: gain) }
    log.info("echo gate \(self.echoGateEnabled ? "on" : "off"), talk-over \(self.talkOverEnabled ? "on" : "off"), simulated echo gain \(gain)")
    #endif
  }

  /// Maps each voice to output channels for the open ports and publishes the route.
  private func applyPlan(ports: [OutputPlan.Port], restart: Bool) {
    guard let config, let graph else { return }
    let ownerGain = Float(config.ownerGain)
    let otherGain = Float(config.otherGain)
    let newPlan: OutputPlan
    let places = activePlaces
    switch (resolution.mode, tier) {
    case (.earsAndSpeaker, .simultaneous):
      // Made for the earbud voice and the phone voice, then given to the owner's and the other voice.
      let made = OutputPlan.make(ports: ports, requested: .earsAndSpeaker, ownerLeft: true,
                                 ownerGain: ownerOnPhone ? otherGain : ownerGain, otherGain: ownerOnPhone ? ownerGain : otherGain)
      newPlan = ownerOnPhone ? made.swappingVoices() : made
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
      let earOn = tier == .switching || !speakerOnly
      let phoneOn = tier == .switching || speakerOnly
      let ownerOn = ownerOnPhone ? phoneOn : earOn
      let otherOn = ownerOnPhone ? earOn : phoneOn
      newPlan = OutputPlan(channelCount: channels,
                           ownerGains: [Float](repeating: ownerOn ? ownerGain : 0, count: channels),
                           otherGains: [Float](repeating: otherOn ? otherGain : 0, count: channels),
                           activeMode: .earsAndSpeaker, isDualUnavailable: tier == .unavailable)
    default:
      let requested: OutputPlan.Mode = resolution.mode == .bothEars ? .bothEars : .splitEars
      newPlan = OutputPlan.make(ports: ports, requested: requested, ownerLeft: places?.ownerLeft ?? (config.ownerEar == .left),
                                ownerGain: ownerGain, otherGain: otherGain)
    }
    var placedPlan = newPlan
    if let places {
      // One bud's side for the earbud voice of earsAndSpeaker; no sound for a `none` voice.
      let earPlace = ownerOnPhone ? places.other : places.owner
      if resolution.mode == .earsAndSpeaker, earPlace == .leftEar || earPlace == .rightEar {
        placedPlan = placedPlan.keeping(ownerVoice: !ownerOnPhone, toLeft: earPlace == .leftEar, ports: ports)
      }
      placedPlan = placedPlan.muting(owner: places.owner == .none, other: places.other == .none)
    }
    let changed = placedPlan != plan
    plan = placedPlan
    planPorts = ports
    graph.ownerVoice.setGains(placedPlan.ownerGains)
    graph.otherVoice.setGains(placedPlan.otherGains)
    if changed && restart { graph.restart() }
    publishRoute()
  }

  private func publishRoute() {
    // What was asked for: the one-tap mode, else the places' mode (automatic when they cannot play now), else `outputMode`.
    let requested: OutputMode
    if let manualMode {
      requested = Self.outputMode(manualMode)
    } else if !choice.isAutomatic {
      requested = placed.mode.map(Self.outputMode) ?? .auto
    } else {
      requested = config?.outputMode ?? .auto
    }
    let playing = playingPlaces()
    let ownerIsEnglish = config?.ownerLanguage != .zhHans
    let places = AudioRouteReader.Places(
      earbudsConnected: lastEarbudsConnected ?? audioSession.earbudsConnected(), airpodsMicAvailable: audioSession.airpodsMicAvailable(),
      english: Self.place(ownerIsEnglish ? playing.owner : playing.other), chinese: Self.place(ownerIsEnglish ? playing.other : playing.owner),
      input: inputInUse == .airpods ? .airpods : .phone)
    let info = AudioRouteReader.current(plan: plan, isMonoAudioEnabled: audioSession.isMonoAudioEnabled,
                                        tier: tier, tierDetail: tierDetail, switchMs: lastSwitchMs,
                                        resolution: resolution, requested: requested, motion: motion.reading, places: places)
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
    guard tier == .switching, let earVoice, let speakerVoice else { return }
    let nowMs = MonotonicClock.nowMs()
    // A voice paused for a talker waits for them, so it does not hold the output either.
    let speakerPaused = talkOverHeld.contains(speakerTarget ?? "")
    guard let target = switcher.update(nowMs: nowMs,
                                       earbudSpeech: earVoice.hasPendingSpeech(nowMs: nowMs),
                                       speakerSpeech: speakerVoice.hasPendingSpeech(nowMs: nowMs) && !speakerPaused) else { return }
    // The outgoing voice is idle; hold it so anything new waits for its turn.
    (target == .speaker ? earVoice : speakerVoice).hold()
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
    guard let earVoice, let speakerVoice, let target = switcher.pending else { return }
    let ms = switcher.confirm(nowMs: MonotonicClock.nowMs())
    lastSwitchMs = ms
    routeSwitches += 1
    routeSwitchMsMax = max(routeSwitchMsMax, ms)
    switchFailures = 0
    let nowMs = MonotonicClock.nowMs()
    let latency = route?.outputLatencyMs ?? 0
    if target == .speaker {
      let content = speakerVoice.release()
      if content > 0, let speakerTarget {
        echoGates[speakerTarget, default: EchoGate()].addPlayback(startMs: nowMs + latency, endMs: nowMs + latency + content)
      }
    } else {
      earVoice.release()
    }
    log.info("output switched to \(target == .speaker ? "speaker" : "earbud", privacy: .public) in \(Int(ms)) ms")
  }

  private func switchRefused(_ reason: String) {
    guard let earVoice, let speakerVoice else { return }
    let target = switcher.pending
    switcher.cancel()
    switchFailures += 1
    log.info("output switch refused: \(reason, privacy: .public)")
    // Give the output back to the voice that had it.
    if target == .speaker {
      try? audioSession.setSpeakerOverride(false)
      earVoice.release()
    } else {
      speakerVoice.release()
    }
    if switchFailures >= 2 {
      tier = .unavailable
      speakerOnly = false
      tierDetail = "This phone would not switch to its speaker (\(reason)): \(earLanguageName) plays in the earbud; \(speakerLanguageName) is captions only"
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
    log.error("start failed (\(String(describing: issue), privacy: .public)): \(detail, privacy: .public)")
    stopEverything()
    setState(.error, issue, detail)
    finishStart()
  }

  private func stopEverything() {
    micHeld = false
    storeEchoPath()
    _ = captureGate.flush()
    talkOverHeld = []
    announceSession(false)
    if let platformObserver { NotificationCenter.default.removeObserver(platformObserver) }
    platformObserver = nil
    if let speakerObserver { NotificationCenter.default.removeObserver(speakerObserver) }
    speakerObserver = nil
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

  /// `connection`: which of the session's connections sent it (they change at a rotation); logged with the
  /// utterance each transcript was given to, so a late or misplaced line can be traced to its connection.
  private func serverEvent(_ event: ServerEvent, from session: TranslateSession, connection: Int, receivedMs: Double) {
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
        let updates = tracker.translation(text: text, language: language, sessionTarget: session.target, atMs: receivedMs, connection: connection)
        log.info("output \(session.target, privacy: .public) connection \(connection) -> \(updates.map(\.utteranceId).joined(separator: ","), privacy: .public): \(text, privacy: .private)")
        updates.forEach(publish)
        logUnplaced(session: session.target, connection: connection)
        voiceGuard.translation(target: session.target, usable: tracker.lastTranslationUsable, atMs: receivedMs)
      } else if kind == .input {
        if echoGateEnabled, isCaptionEcho(text: text, atMs: receivedMs) {
          return // our own loudspeaker playback, heard by the microphone
        }
        let updates = tracker.source(text: text, language: language, sessionTarget: session.target, atMs: receivedMs, connection: connection)
        let placements = feedSourcePlacements()
        log.info("input \(session.target, privacy: .public) connection \(connection) -> \(placements.isEmpty ? "held" : placements.joined(separator: ","), privacy: .public): \(text, privacy: .private)")
        updates.forEach(publish)
        runGuard(nowMs: receivedMs)
      }
    default:
      break
    }
  }

  /// Source text the tracker placed (a piece, its two parts when it ended one line's sentence and began the next, a held
  /// piece once decided) reaches the reaction guard with its line, in arrival order. Returns the lines, for the log.
  private func feedSourcePlacements() -> [String] {
    tracker.takeSourcePlacements().map { placement in
      if !placement.text.trimmingCharacters(in: .whitespaces).isEmpty {
        voiceGuard.input(session: placement.session, text: placement.text, atMs: placement.atMs, utteranceId: placement.utteranceId)
      }
      return placement.utteranceId
    }
  }

  /// A translation placed on no line (council round 4, P3): one log line each, with the running count, so a device
  /// run shows whether it happens. The tracker says why and whether its voice was heard.
  private var loggedUnplaced = 0
  private func logUnplaced(session: String, connection: Int) {
    guard tracker.unplacedTranslations > loggedUnplaced else { return }
    loggedUnplaced = tracker.unplacedTranslations
    log.info("translation placed on no line (\(self.loggedUnplaced) this run) \(session, privacy: .public) connection \(connection): \(self.tracker.lastUnplaced ?? "", privacy: .public)")
  }

  /// One chunk of translated audio the reaction guard lets through: E2 may hold or drop it
  /// (`SpeakerGate`), else it is scheduled.
  private func play(_ pcm: [Int16], target: String, receivedMs: Double) {
    let utteranceId = tracker.voicedText(sessionTarget: target)?.utteranceId
    let voiced = AudioLevel.voicedSpan(pcm, sampleRate: LiveProtocol.outputSampleRate) != nil
    let step = speakerGate.audio(target: target, utteranceId: utteranceId, pcm: pcm, voiced: voiced, receivedMs: receivedMs)
    scheduleReleases(step.releases)
    switch step.action {
    case .play: schedule(pcm, target: target, receivedMs: receivedMs)
    case .hold: break
    case .drop: if let utteranceId { announceMute(utteranceId) }
    }
  }

  private func scheduleReleases(_ releases: [SpeakerGate.Release]) {
    for release in releases {
      for chunk in release.chunks { schedule(chunk.pcm, target: release.target, receivedMs: chunk.receivedMs) }
    }
  }

  /// Schedules one chunk of translated audio on its voice.
  private func schedule(_ pcm: [Int16], target: String, receivedMs: Double) {
    // A language placed `none`: its text goes on, its voice is not played (nor heard by the echo rules).
    guard !isMuted(target), let voice = voices[target] else { return }
    let voiced = AudioLevel.voicedSpan(pcm, sampleRate: LiveProtocol.outputSampleRate)
    let latency = route?.outputLatencyMs ?? 0
    guard let scheduled = voice.enqueue(pcm, voiced: voiced, outputLatencyMs: latency), let voiced else { return }
    // An echo window only for audio going to the player now: a held voice is not heard (its window is added
    // when it is released), so it must not silence the microphone meanwhile.
    if isSpeakerVoice(target), scheduled.chunkStartMs != nil {
      echoGates[target, default: EchoGate()].addPlayback(startMs: scheduled.voicedStartMs, endMs: scheduled.voicedEndMs)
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
        decision: Self.decision(entry.decision), voice: Self.voice(entry.voice), heldMs: entry.heldMs, timestampMs: nowMs,
        asksQuestion: signals.asksQuestion, speakerId: speakerGate.decision(for: signals.utteranceId)?.speakerId,
        speakerStatus: speakerGate.decision(for: signals.utteranceId)?.status,
        speakerConfidence: speakerGate.decision(for: signals.utteranceId)?.confidence,
        isOwner: speakerGate.decision(for: signals.utteranceId)?.isOwner))
    }
  }

  static func decision(_ decision: ReactionSignals.Decision) -> ReactionDecision {
    switch decision {
    case .pending: return .pending
    // A candidate goes to the app's core as a reaction by behaviour; the core decides it (its form, the meaning
    // check, or rule S7: a turn when there is no check) and answers with `resolveReaction`. Its voice waits for that.
    case .reaction, .candidate: return .reaction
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

  // MARK: Speaker identity (docs/speaker-id.md §7)

  /// Posts one utterance's microphone audio to app-speakerid (in-process; the module copies it and
  /// returns at once). The phone's own voice (echo-gated ranges) is zeroed so it never teaches a voiceprint.
  private func postSpeakerSegment(_ utterance: Utterance, isFinal: Bool, endSample: Int64? = nil) {
    guard let ring, utterance.startSample >= 0 else { return }
    let end = endSample ?? (utterance.endSample >= 0 ? utterance.endSample : capturedSamples)
    let from = max(utterance.startSample, ring.oldestSample)
    guard end > from, var samples = ring.extract(start: from, end: end) else { return }
    for range in echoRanges where range.overlaps(from..<end) {
      let lower = Int(max(range.lowerBound, from) - from)
      let upper = Int(min(range.upperBound, end) - from)
      if lower < upper && upper <= samples.count { for index in lower..<upper { samples[index] = 0 } }
    }
    let to = from + Int64(samples.count)
    // A second voice inside it: a reaction run, or one still pending (4d). Not `turn` (a new turn by
    // the other side, or one person switching language) and not `embedded` (the speaker's own words):
    // measured, counting turns flagged most utterances of bilingual speakers and left them unknown.
    let overlap = voiceGuard.book.entries.contains {
      $0.signals.utteranceId == utterance.id && ($0.decision == .reaction || $0.decision == .candidate || $0.decision == .pending)
    }
    let buds = (route?.budsInEar == .one || route?.budsInEar == .two) && (route?.budsConfidence ?? 0) >= 0.8
    var info: [AnyHashable: Any] = [
      "pcm": samples.withUnsafeBufferPointer { Data(buffer: $0) },
      "startMs": captureTime(of: from), "endMs": captureTime(of: to),
      "utteranceId": utterance.id, "isFinal": isFinal, "overlap": overlap, "budsInEar": buds,
    ]
    if let family = utterance.spokenFamily { info["language"] = family }
    NotificationCenter.default.post(name: Self.speakerSegmentNotice, object: nil, userInfo: info)
    speakerGate.posted(utterance.id, atMs: MonotonicClock.nowMs())
    speakerSegments += 1
  }

  /// `TingSpeakerDecision` arrives on the speaker queue; the engine handles it on its own.
  private func observeSpeakerDecisions() {
    guard speakerObserver == nil else { return }
    speakerObserver = NotificationCenter.default.addObserver(forName: Self.speakerDecisionNotice, object: nil, queue: nil) { [weak self] note in
      guard let info = note.userInfo else { return }
      self?.queue.async { self?.speakerDecided(info) }
    }
  }

  private func speakerDecided(_ info: [AnyHashable: Any]) {
    guard config != nil, let utteranceId = info["utteranceId"] as? String else { return }
    let decision = SpeakerGate.Decision(
      utteranceId: utteranceId, speakerId: info["speakerId"] as? String, ownerId: info["ownerId"] as? String,
      status: info["status"] as? String ?? "unknown", confidence: info["confidence"] as? Double ?? 0,
      ownerConfidence: info["ownerConfidence"] as? Double ?? 0, isOwner: info["isOwner"] as? Bool ?? false,
      isFinal: info["isFinal"] as? Bool ?? true)
    speakerGate.decision(decision)
    let nowMs = MonotonicClock.nowMs()
    // A sure voice separates two people speaking the same language (FloorTracker); an unsure one adds no boundary.
    if let kept = speakerGate.decision(for: utteranceId) {
      let sure = kept.status == "confirmed" && kept.confidence >= SpeakerGate.muteSure
      voiceGuard.floor.voice(utteranceId: utteranceId, speakerId: sure ? kept.speakerId : nil)
    }
    runGuard(nowMs: nowMs)
    let event = SpeakerEvent(
      utteranceId: utteranceId, speakerId: decision.speakerId, likelySpeakerId: info["likelySpeakerId"] as? String,
      ownerId: decision.ownerId, status: decision.status, reason: info["reason"] as? String ?? "",
      confidence: decision.confidence, ownerProbability: info["ownerProbability"] as? Double ?? 0,
      ownerConfidence: decision.ownerConfidence, speechSeconds: info["speechSeconds"] as? Double ?? 0,
      isOwner: decision.isOwner, isFinal: decision.isFinal, revisesEarlier: info["revisesEarlier"] as? Bool ?? false,
      startMs: info["startMs"] as? Double ?? 0, endMs: info["endMs"] as? Double ?? 0,
      mutedVoice: speakerGate.mutedTarget(utteranceId), timestampMs: nowMs)
    speakerEvents[utteranceId] = event
    if speakerEvents.count > 200, let oldest = speakerEvents.min(by: { $0.value.timestampMs < $1.value.timestampMs })?.key { speakerEvents[oldest] = nil }
    if event.mutedVoice != nil { announcedMutes.insert(utteranceId) }
    log.info("speaker \(utteranceId, privacy: .public): \(decision.status, privacy: .public) \(decision.speakerId ?? "-", privacy: .public) conf \(decision.confidence) owner \(decision.isOwner) final \(decision.isFinal) muted \(event.mutedVoice ?? "-", privacy: .public)")
    events.speaker.emit(event)
    scheduleReleases(speakerGate.update(nowMs: nowMs))
  }

  /// The first time a voice is dropped for an utterance whose decision event did not say so yet (the
  /// spoken language became known after it), the event is sent again with `mutedVoice`.
  private func announceMute(_ utteranceId: String) {
    guard !announcedMutes.contains(utteranceId), let event = speakerEvents[utteranceId], let muted = speakerGate.mutedTarget(utteranceId) else { return }
    announcedMutes.insert(utteranceId)
    let again = SpeakerEvent(
      utteranceId: event.utteranceId, speakerId: event.speakerId, likelySpeakerId: event.likelySpeakerId, ownerId: event.ownerId,
      status: event.status, reason: event.reason, confidence: event.confidence, ownerProbability: event.ownerProbability,
      ownerConfidence: event.ownerConfidence, speechSeconds: event.speechSeconds, isOwner: event.isOwner, isFinal: event.isFinal,
      revisesEarlier: event.revisesEarlier, startMs: event.startMs, endMs: event.endMs, mutedVoice: muted,
      timestampMs: MonotonicClock.nowMs())
    log.info("speaker \(utteranceId, privacy: .public): not voicing \(muted, privacy: .public) back to its speaker")
    events.speaker.emit(again)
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

  /// `held`: not active because another recorder in the app holds the microphone; the engine takes the
  /// audio session back when it is released, so that recorder leaves the session active.
  private func announceSession(_ active: Bool, held: Bool = false) {
    guard active != announcedActive else { return }
    announcedActive = active
    NotificationCenter.default.post(name: Self.sessionNotice, object: nil, userInfo: ["active": active, "held": held])
  }

  // MARK: Another recorder in the app (tone practice)

  /// Tone practice needs the microphone for a few seconds. Holding stops hearing and speaking at once
  /// (the voices drop what is queued, the audio graph stops, `TingLiveSessionActive` false with
  /// `held`), and keeps both translation sessions open, so releasing costs no reconnect: the audio
  /// session and graph are rebuilt and listening goes on. Returns whether anything changed (false when
  /// not listening, or already in that state).
  func holdMicrophone(_ hold: Bool) -> Bool {
    guard config != nil, usesMicrophone else { return false }
    if hold {
      guard !micHeld, state == .listening || state == .reconnecting || state == .paused else { return false }
      micHeld = true
      graph?.holdsRestarts = true
      if pausedSinceMs == nil {
        pausedSinceMs = MonotonicClock.nowMs()
        emitMeter(nowMs: MonotonicClock.nowMs(), silent: true)
        graph?.ownerVoice.stop()
        graph?.otherVoice.stop()
        talkOverHeld = []
        graph?.engine.stop()
      } else {
        // Already paused for another app: stop the graph too, so the recorder can take the input.
        graph?.engine.stop()
      }
      announceSession(false, held: true)
      log.info("microphone held by another recorder; sessions stay open")
      setState(.paused, .none, "Tone practice is using the microphone")
      return true
    }
    guard micHeld else { return false }
    micHeld = false
    graph?.holdsRestarts = false
    // Another app took the audio meanwhile: stay paused for it; it resumes by its own rule.
    if pause.isPaused {
      setState(.paused, .otheraudio, "Another app is playing sound")
      return true
    }
    resumeAfterOtherAudio()
    log.info("microphone released; listening again")
    return true
  }

  // MARK: Another app's audio (E3)

  private func handlePause(_ event: AudioPause.Event) {
    guard config != nil, state == .listening || state == .reconnecting || state == .paused else { return }
    let action = pause.handle(event)
    // While another recorder holds the microphone, the engine stays stopped; `AudioPause` remembers
    // whether the other app still has the audio when the hold ends.
    if micHeld { return }
    switch action {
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
    talkOverHeld = []
    graph?.engine.pause()
    announceSession(false)
    let detail = event == .interruptionBegan ? "Another app took the audio" : "Another app is playing sound"
    log.info("paused: \(detail, privacy: .public)")
    setState(.paused, .otheraudio, detail)
  }

  private func resumeAfterOtherAudio() {
    guard let graph else { return }
    // Said first: a recorder finishing at this moment then leaves the audio session active.
    announceSession(true)
    let activation: AudioSessionController.Activation
    do {
      activation = try audioSession.activate(wantsDualRoute: resolution.mode == .earsAndSpeaker, input: applied?.input ?? .phone)
      inputInUse = activation.input
    } catch {
      log.info("resume refused: \(error.localizedDescription, privacy: .public)")
      announceSession(false)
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
      let fromMs = captureTime(of: chunk.start)
      let toMs = captureTime(of: chunk.start + Int64(chunk.samples.count))
      let audible = echoGateEnabled ? speakerPlayback(fromMs: fromMs, toMs: toMs) : []
      // A word Ting itself plays aloud is heard by every session as silence.
      let ownPlayback = echoGateEnabled && platformGate.overlapsPlayback(fromMs: fromMs, toMs: toMs)
      if ownPlayback { platformGatedMs += chunkMs }
      ring?.append(chunk.samples)
      inputLevel = AudioLevel.level(chunk.samples[...])
      let gated = CaptureGate.Chunk(samples: chunk.samples, start: chunk.start, fromMs: fromMs, toMs: toMs, audible: audible, ownPlayback: ownPlayback)
      // A session whose own language is the one playing (or every session, when nothing plays) hears the chunk
      // at once; a session that would translate the phone's voice back waits for the gate's decision (§4).
      let message = LiveProtocol.audioMessage(chunk.samples)
      for session in sessions where gated.isImmediate(for: session.target) { session.send(message) }
      let step = captureGate.push(gated)
      for event in step.events { talkOver(event) }
      for decided in step.decided { deliver(decided) }
    }
    // The early calls, while the person is still talking.
    while let first = earlyPending.first, capturedSamples >= first.endSample {
      earlyPending.removeFirst()
      if let utterance = tracker.utterance(id: first.id), utterance.endSample < 0 { postSpeakerSegment(utterance, isFinal: false, endSample: first.endSample) }
    }
    measure(samples)
    emitLevel(force: false)
  }

  /// A chunk the capture gate has decided: the waiting sessions get it (or silence), and the voice detector,
  /// turn taking and utterances see it unless it is the phone's own voice.
  private func deliver(_ chunk: CaptureGate.Chunk) {
    let silence = LiveProtocol.audioMessage([Int16](repeating: 0, count: chunk.samples.count))
    // A talker over the loudspeaker is heard with the phone's echo subtracted (`CaptureGate.Chunk.heard`).
    let real = LiveProtocol.audioMessage(chunk.heard)
    for session in sessions where !chunk.isImmediate(for: session.target) {
      session.send(chunk.isSilenced(for: session.target) ? silence : real)
    }
    let sentMs = MonotonicClock.nowMs()
    let isEcho = chunk.decision == .echo
    if isEcho {
      speechKnownSinceMs = chunk.toMs
      let range = chunk.start..<(chunk.start + Int64(chunk.samples.count))
      if let last = echoRanges.last, last.upperBound == range.lowerBound {
        echoRanges[echoRanges.count - 1] = last.lowerBound..<range.upperBound
      } else {
        echoRanges.append(range)
      }
      if let oldest = ring?.oldestSample { echoRanges.removeAll { $0.upperBound <= oldest } }
    }
    // While the loudspeaker plays, the detector is frozen: the phone's own voice neither starts
    // nor ends an utterance (measured: feeding it silence split the owner's ongoing sentence,
    // feeding it the echo merged separate ones). Speech over the speaker (`talk`) is heard.
    // After a talker over the speaker it runs on the cleaned microphone until their utterance closes.
    if chunk.decision == .talk { talkClosing = true } else if chunk.decision == .clear || !vad.isSpeaking { talkClosing = false }
    let heard = isEcho ? (talkClosing ? chunk.cleaned : nil) : chunk.heard
    let events = heard.map { vad.process($0, startSample: chunk.start) } ?? []
    // Connection rotation opens and switches at quiet moments (RotationPlan).
    let unvoicedMs = Double(vad.analysedEnd - vad.lastVoicedEnd) / Double(LiveProtocol.inputSampleRate) * 1000
    sessions.forEach { $0.speech(unvoicedMs: unvoicedMs) }
    if !isEcho && vad.isSpeaking {
      turns.heardSpeech(atMs: chunk.toMs)
      lastSpeechMs = chunk.toMs
    }
    for event in events {
      switch event {
      case .onset(let sample):
        let utterance = tracker.speechStarted(atMs: captureTime(of: sample), sentAtMs: sentMs, sample: sample)
        speakerGate.utteranceStarted(utterance.id, atMs: utterance.speechStartMs)
        earlyPending += Self.earlySamples.map { (utterance.id, sample + $0) }
      case .offset(let sample):
        tracker.speechEnded(atMs: captureTime(of: sample), sample: sample)
        if let ended = tracker.utterances.last(where: { $0.endSample == sample }) {
          earlyPending.removeAll { $0.id == ended.id }
          postSpeakerSegment(ended, isFinal: true)
        }
      }
    }
  }

  // MARK: Talk-over

  /// What a voice puts on its player. When that voice is heard from the loudspeaker, the talk-over detector's
  /// reference and the debug echo simulator get it at the time it plays (output latency included).
  private func loudspeakerPlays(_ pcm: [Int16], target: String, startMs: Double, rate: Double) {
    guard isSpeakerVoice(target), talkOver != nil || echoSimulator != nil else { return }
    let floats = pcm.map { Float($0) / 32768 }
    // Played faster than 1× (a backlog draining): the same sound in less time.
    let at16k = StreamResampler(inputRate: Double(LiveProtocol.outputSampleRate) * rate, outputRate: Double(LiveProtocol.inputSampleRate)).process(floats)
    let atMs = startMs + (route?.outputLatencyMs ?? 0)
    talkOver?.reference.add(at16k, startMs: atMs)
    echoSimulator?.add(startMs: atMs, samples: at16k)
  }

  /// Someone talking over the loudspeaker (`CaptureGate`). The sessions hear them, the phone's echo subtracted, from
  /// just before their first word. The phone keeps speaking through a reaction (a stretch that ends within
  /// `CaptureGate.reactionMaxMs`); a reply stops its voice, which keeps what it had not played, from the start of the
  /// syllable it was saying (`TranslationVoice.pause`). The rest plays when the talker has stopped (`resumeAfterTalkOver`).
  private func talkOver(_ event: CaptureGate.Event) {
    let nowMs = MonotonicClock.nowMs()
    switch event {
    case .started(let onset):
      log.info("talk-over: speech over the loudspeaker since \(Int(nowMs - onset.atMs)) ms ago, decided after \(Int(onset.decidedAtMs - onset.atMs)) ms by \(String(format: "%.1f", self.talkOver?.stats.lastOnsetExcessDb ?? 0)) dB; the phone keeps speaking")
    case .reaction(_, let lengthMs):
      talkOverReactions += 1
      log.info("talk-over: a reaction (\(Int(lengthMs)) ms over the loudspeaker, \(self.talkOverReactions) so far); the phone spoke through it")
    case .reply(let onset):
      let stopMs = nowMs + (route?.outputLatencyMs ?? 0)
      var paused: [String] = []
      for (target, voice) in voices where isSpeakerVoice(target) && !talkOverHeld.contains(target) && !voice.isHeld {
        let held = voice.pause()
        echoGates[target]?.close(atMs: stopMs)
        talkOverHeld.insert(target)
        talkOverPausedMs += held
        paused.append("\(target) (\(Int(held)) ms kept, \(Int(voice.lastResumeRepeatMs)) ms of it heard already)")
      }
      talkOver?.reference.cut(afterMs: stopMs)
      echoSimulator?.cut(afterMs: stopMs)
      talkOverCount += 1
      let detector = talkOver?.stats
      log.info("talk-over \(self.talkOverCount): a reply, \(Int(nowMs - onset.atMs)) ms over the loudspeaker; paused \(paused.joined(separator: ", "), privacy: .public); \(Self.describe(detector), privacy: .public)")
    }
  }

  // MARK: The learned echo path, kept per route and volume

  private static let echoPathsKey = "TingTalkOverEchoPaths"

  /// Earbuds connected or not, and the volume in 1/32 steps: what changes the phone's echo at its microphone that
  /// the engine can know (the room and where the phone lies it cannot).
  private func echoPathKey() -> String {
    "\(lastEarbudsConnected == true ? "earbuds" : "speaker") volume \(Int((audioSession.outputVolume * 32).rounded()))"
  }

  private static func storedEchoPaths() -> [String: TalkOverDetector.Snapshot] {
    guard let data = UserDefaults.standard.data(forKey: echoPathsKey) else { return [:] }
    return (try? JSONDecoder().decode([String: TalkOverDetector.Snapshot].self, from: data)) ?? [:]
  }

  /// Keeps what the detector has learned under the key it was learned for (only once it decides).
  private func storeEchoPath() {
    guard let snapshot = talkOver?.snapshot, !talkOverKey.isEmpty else { return }
    var paths = Self.storedEchoPaths()
    paths[talkOverKey] = snapshot
    if let data = try? JSONEncoder().encode(paths) { UserDefaults.standard.set(data, forKey: Self.echoPathsKey) }
  }

  /// The volume or route changed: keep the path learned so far, start from the one learned before for the new
  /// route and volume if there is one (validated before it decides), else learn again.
  private func echoPathChanged(_ why: String) {
    guard let talkOver else { return }
    let key = echoPathKey()
    guard key != talkOverKey else { return }
    storeEchoPath()
    talkOverKey = key
    if let stored = Self.storedEchoPaths()[key] {
      talkOver.restore(stored)
      log.info("\(why, privacy: .public): talk-over starts from the echo path learned before for \(key, privacy: .public)")
    } else {
      talkOver.relearn()
      log.info("\(why, privacy: .public): talk-over learns the echo path again for \(key, privacy: .public)")
    }
  }

  /// The talker has stopped (no speech on the microphone for `TurnTaking.windowMs`): the paused voice plays
  /// the rest. In speaker turns the turn taking releases it, and in the switching tier the output switcher
  /// does once the output is back on the speaker.
  private func resumeAfterTalkOver(nowMs: Double) {
    guard !talkOverHeld.isEmpty, !vad.isSpeaking, nowMs - lastSpeechMs >= TurnTaking.windowMs else { return }
    let latency = route?.outputLatencyMs ?? 0
    for target in talkOverHeld {
      guard let voice = voices[target] else { continue }
      let leftToOthers = resolution.mode == .speakerTurns || (tier == .switching && !(switcher.current == .speaker && switcher.pending == nil))
      if leftToOthers { continue }
      let content = voice.release()
      if content > 0 { echoGates[target, default: EchoGate()].addPlayback(startMs: nowMs + latency, endMs: nowMs + latency + content) }
      log.info("talk-over over: \(target, privacy: .public) plays the \(Int(content)) ms it kept")
    }
    talkOverHeld = []
  }

  /// The detector's numbers in one line (the on-device check reads them).
  static func describe(_ stats: TalkOverDetector.Stats?) -> String {
    guard let stats else { return "detector off" }
    func list(_ values: [Float]) -> String { values.map { $0.isFinite ? String(format: "%.1f", $0) : "-" }.joined(separator: " ") }
    return "echo delay \(stats.delayMs.map { "\(Int($0)) ms" } ?? "not found") (correlation \(String(format: "%.2f", stats.delayCorrelation))), "
      + "bands ready \(stats.readyBands)/6, gain dB [\(list(stats.echoGainDb))], fit dB [\(list(stats.fitDb))], "
      + "threshold dB [\(list(stats.thresholdDb))], closest echo-only frame \(String(format: "%.1f", stats.closestFalseDb)) dB, "
      + "clipped frames \(stats.clippedFrames), onsets \(stats.onsets)"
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
    if isMuted(target) { return false }
    switch resolution.mode {
    case .speakerTurns:
      return true
    case .earsAndSpeaker:
      guard target == speakerTarget else { return false }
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

  /// A source caption whose text is what the loudspeaker voice said, heard back (`EchoText`). Not a time window:
  /// a reply that starts while the phone speaks is someone else's speech and keeps its captions.
  private func isCaptionEcho(text: String, atMs: Double) -> Bool {
    echoText.isEcho(text, atMs: atMs)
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

  /// The owner's one-tap choice while listening (`auto` hands the choice back). It wins over the places until earbuds
  /// connect or disconnect, or `setPlaces` is called.
  func setOutputMode(_ mode: OutputMode) {
    guard config != nil else { return }
    manualMode = Self.requested(mode)
    transition(to: resolveMode(manual: manualMode, earbudsConnected: audioSession.earbudsConnected()))
  }

  /// Where each language plays and which microphone listens, while listening (`LiveInterpreter.setPlaces`).
  func setPlaces(english: Place, chinese: Place, input: InputSource) {
    guard let config else { return }
    choice = Self.choice(english: english, chinese: chinese, input: input, ownerLanguage: config.ownerLanguage)
    manualMode = nil
    let connected = audioSession.earbudsConnected()
    placed = AudioPlaces.resolve(choice, earbudsConnected: connected, airpodsMicAvailable: connected || audioSession.airpodsMicAvailable())
    log.info("places asked: English \(english.stringValue, privacy: .public), Chinese \(chinese.stringValue, privacy: .public), input \(input.stringValue, privacy: .public) → \(self.describePlaces(), privacy: .public)")
    transition(to: resolveMode(manual: nil, earbudsConnected: connected))
  }

  /// What is applied to the audio session and graph: a change of any part is a transition. `owner`/`other`: the
  /// places when they decide (nil when automatic or under a one-tap mode).
  struct Delivery: Equatable {
    let mode: ModeResolver.Mode
    let owner: AudioPlaces.Place?
    let other: AudioPlaces.Place?
    let input: AudioPlaces.Input

    init(mode: ModeResolver.Mode, places: AudioPlaces.Outcome?, input: AudioPlaces.Input) {
      self.mode = mode
      owner = places?.owner
      other = places?.other
      self.input = input
    }

    var ownerOnPhone: Bool { owner == .phone }
  }

  /// The owner's places, when they decide what plays (not automatic, and no one-tap `setOutputMode` over them).
  private var activePlaces: AudioPlaces.Outcome? { manualMode == nil && placed.mode != nil ? placed : nil }
  /// The microphone the places ask for (the phone's under a one-tap mode or automatic).
  private var wantedInput: AudioPlaces.Input { manualMode == nil ? placed.input : .phone }
  /// In `earsAndSpeaker` and `speakerTurns`: the owner's language is the one the phone plays.
  private var ownerOnPhone: Bool { activePlaces?.ownerOnPhone ?? false }
  /// In `earsAndSpeaker`: the language heard from the phone (the other one, unless the owner placed theirs there).
  private var speakerTarget: String? { ownerOnPhone ? config?.ownerLanguage.stringValue : config?.otherLanguage.stringValue }
  private var earVoice: TranslationVoice? { ownerOnPhone ? graph?.otherVoice : graph?.ownerVoice }
  private var speakerVoice: TranslationVoice? { ownerOnPhone ? graph?.ownerVoice : graph?.otherVoice }
  private var speakerLanguageName: String { Self.languageName(speakerTarget) }
  private var earLanguageName: String { Self.languageName(ownerOnPhone ? config?.otherLanguage.stringValue : config?.ownerLanguage.stringValue) }

  static func languageName(_ target: String?) -> String {
    target?.hasPrefix("zh") == true ? "Chinese" : "English"
  }

  /// A language placed `none`.
  private func isMuted(_ target: String) -> Bool {
    guard let places = activePlaces, let config else { return false }
    return target == config.ownerLanguage.stringValue ? places.owner == .none : places.other == .none
  }

  /// The mode for the places (or automatic when they cannot play now), or for `LiveConfig.outputMode` and a one-tap
  /// choice when the places are automatic.
  private func resolveMode(manual: ModeResolver.Mode?, earbudsConnected: Bool) -> ModeResolver.Resolution {
    guard let config else { return resolution }
    guard manual == nil, !choice.isAutomatic else {
      return ModeResolver.resolve(requested: Self.requested(config.outputMode), manual: manual, earbudsConnected: earbudsConnected)
    }
    let auto = ModeResolver.resolve(requested: placed.mode, manual: nil, earbudsConnected: earbudsConnected)
    guard placed.mode != nil else {
      return ModeResolver.Resolution(mode: auto.mode, buds: auto.buds, confidence: auto.confidence, isGuess: auto.isGuess,
                                     reason: placed.note.isEmpty ? auto.reason : "\(placed.note). \(auto.reason)")
    }
    let ears = [placed.owner, placed.other].filter(\.isEar)
    let buds: ModeResolver.Buds
    if !earbudsConnected {
      buds = .none
    } else if ears.contains(.leftEar) && ears.contains(.rightEar) {
      buds = .two
    } else if ears.contains(.leftEar) || ears.contains(.rightEar) {
      buds = .one
    } else {
      buds = .unknown
    }
    return ModeResolver.Resolution(mode: auto.mode, buds: buds, confidence: buds == .unknown ? 0.5 : 1, isGuess: false,
                                   reason: placed.note.isEmpty ? "Chosen by you" : placed.note)
  }

  /// The places in one line, for the log.
  private func describePlaces() -> String {
    guard placed.mode != nil else { return "automatic\(placed.note.isEmpty ? "" : " (\(placed.note))")" }
    return "owner's language \(placed.owner), other \(placed.other), \(placed.input == .airpods ? "AirPods" : "phone") microphone\(placed.note.isEmpty ? "" : " (\(placed.note))")"
  }

  static func choice(english: Place?, chinese: Place?, input: InputSource?, ownerLanguage: LiveLanguage) -> AudioPlaces.Choice {
    let english = place(english)
    let chinese = place(chinese)
    let ownerIsEnglish = ownerLanguage != .zhHans
    return AudioPlaces.Choice(owner: ownerIsEnglish ? english : chinese, other: ownerIsEnglish ? chinese : english,
                              input: input == .airpods ? .airpods : .phone)
  }

  static func place(_ place: Place?) -> AudioPlaces.Place {
    switch place {
    case .leftear?: return .leftEar
    case .rightear?: return .rightEar
    case .bothears?: return .bothEars
    case .phone?: return .phone
    case .none?: return .none
    case .auto?, nil: return .auto
    }
  }

  static func place(_ place: AudioPlaces.Place) -> Place {
    switch place {
    case .leftEar: return .leftear
    case .rightEar: return .rightear
    case .bothEars: return .bothears
    case .phone: return .phone
    case .none: return .none
    case .auto: return .auto
    }
  }

  /// The ports `applyPlan` last planned for.
  private var planPorts: [OutputPlan.Port] = []

  /// Where each voice really plays now (the route event's `englishPlaying` / `chinesePlaying`); never `auto`.
  private func playingPlaces() -> (owner: AudioPlaces.Place, other: AudioPlaces.Place) {
    guard let config, let plan else { return (.none, .none) }
    var owner: AudioPlaces.Place
    var other: AudioPlaces.Place
    switch resolution.mode {
    case .speakerTurns:
      (owner, other) = (.phone, .phone)
    case .earsAndSpeaker:
      let chosenEar = activePlaces.map { ownerOnPhone ? $0.other : $0.owner } ?? .bothEars
      let ear: AudioPlaces.Place = tier == .unavailable && speakerOnly ? .none : chosenEar
      let phone: AudioPlaces.Place = tier == .unavailable && !speakerOnly ? .none : .phone
      (owner, other) = ownerOnPhone ? (phone, ear) : (ear, phone)
    case .splitEars, .bothEars:
      owner = AudioPlaces.playing(plan.ownerGains, ports: planPorts)
      other = AudioPlaces.playing(plan.otherGains, ports: planPorts)
    }
    if isMuted(config.ownerLanguage.stringValue) { owner = .none }
    if isMuted(config.otherLanguage.stringValue) { other = .none }
    return (owner, other)
  }

  /// A voice just given no sound stops at once: what it had queued is dropped (its text stays), and it no longer
  /// counts as the phone's voice for the echo rules.
  private func silenceMuted() {
    for (target, voice) in voices where isMuted(target) {
      voice.stop()
      if graph?.engine.isRunning == true { voice.play() }
      echoGates[target] = nil
      talkOverHeld.remove(target)
    }
  }

  /// Applies a new resolution live: the translation sessions keep running, speech waiting in the
  /// voices is held across the change and played afterwards, audio on the player is re-queued.
  private func transition(to next: ModeResolver.Resolution) {
    let previous = applied
    resolution = next
    let wanted = Delivery(mode: next.mode, places: activePlaces, input: wantedInput)
    guard let graph, wanted != previous else { return publishRoute() }
    applied = wanted
    log.info("output \(String(describing: previous?.mode), privacy: .public) → \(String(describing: next.mode), privacy: .public), places \(self.describePlaces(), privacy: .public): \(next.reason, privacy: .public)")
    silenceMuted()
    if let previous, previous.mode == wanted.mode, previous.input == wanted.input, previous.ownerOnPhone == wanted.ownerOnPhone {
      // The same delivery with other sides or silences: new gains, and the audio on the player re-routed by a restart.
      applyPlan(ports: AudioSessionController.ports(), restart: true)
      if state == .listening { enterListening() }
      return
    }
    graph.ownerVoice.hold()
    graph.otherVoice.hold()
    // The new mode releases both voices by its own rules, a voice paused for a talker included.
    talkOverHeld = []
    switcher = OutputSwitcher()
    try? audioSession.setSpeakerOverride(false)
    let activation: AudioSessionController.Activation
    do {
      activation = try audioSession.activate(wantsDualRoute: next.mode == .earsAndSpeaker, input: wanted.input)
    } catch {
      return fail(.audiodevice, "Audio session: \(error.localizedDescription)")
    }
    inputInUse = activation.input
    if activation.input != wanted.input {
      // The AirPods' microphone was not there after all: the places resolve again with the phone's.
      placed = AudioPlaces.resolve(choice, earbudsConnected: audioSession.earbudsConnected(), airpodsMicAvailable: false)
      resolution = resolveMode(manual: manualMode, earbudsConnected: audioSession.earbudsConnected())
      applied = Delivery(mode: resolution.mode, places: activePlaces, input: inputInUse)
      log.info("the AirPods microphone did not record; places \(self.describePlaces(), privacy: .public)")
    }
    isDualRoute = activation.isDualRoute
    tier = .off
    chooseTier(ports: activation.ports)
    applyPlan(ports: activation.ports, restart: false)
    graph.restart()
    switch resolution.mode {
    case .speakerTurns:
      enterSpeakerTurns()
    case .earsAndSpeaker where tier == .switching:
      earVoice?.release()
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
        pausedMs: self.pausedMs + (self.pausedSinceMs.map { nowMs - $0 } ?? 0),
        rotations: self.sessions.reduce(0) { $0 + $1.rotations },
        heldDroppedMs: self.voices.values.reduce(0) { $0 + $1.pendingDroppedMs },
        speakerMutedMs: self.speakerGate.mutedMs.values.reduce(0, +), speakerHoldMsMax: self.speakerGate.holds.max() ?? 0,
        talkOvers: self.talkOverCount, talkOverPausedMs: self.talkOverPausedMs, talkOver: self.talkOver?.stats)
      self.locked {
        self.playbackValue = total
        self.schedulerLateMaxMs = max(self.schedulerLateMaxMs, late)
        self.countersValue = counters
      }
      self.resumeAfterTalkOver(nowMs: nowMs)
      self.updateSwitching()
      self.updateTurns()
      self.tracker.tick(nowMs: nowMs).forEach(self.publish)
      _ = self.feedSourcePlacements()
      self.logUnplaced(session: "", connection: 0)
      self.runGuard(nowMs: nowMs)
      self.scheduleReleases(self.speakerGate.update(nowMs: nowMs))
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
    if update.role == .source { speakerGate.spokenLanguage(update.utteranceId, family: LanguageFamily.of(update.language)) }
    let speaker = speakerGate.decision(for: update.utteranceId)
    events.transcript.emit(TranscriptEvent(
      utteranceId: update.utteranceId, role: update.role == .source ? .source : .translation,
      session: session, language: update.language, text: update.text, isFinal: update.isFinal,
      timestampMs: update.atMs, speechStartMs: update.speechStartMs, segments: segments,
      speakerId: speaker?.speakerId, speakerStatus: speaker?.status, speakerConfidence: speaker?.confidence, isOwner: speaker?.isOwner))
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

  private func routeChanged(_ reason: String) {
    // A recorder holding the microphone changes the session itself; the release re-plans the route.
    guard config != nil, !micHeld else { return }
    // Earbuds connected or disconnected (seen whatever plays, the engine's own loudspeaker override included), or the
    // AirPods' microphone came or went while it is asked for: the one-tap choice ends and the places or `auto` decide again.
    let connected = audioSession.earbudsConnected()
    let micAvailable = audioSession.airpodsMicAvailable()
    log.info("route changed (\(reason, privacy: .public); earbuds \(connected, privacy: .public), AirPods mic \(micAvailable, privacy: .public), override \(self.audioSession.isSpeakerOverridden, privacy: .public), input \(self.inputInUse == .airpods ? "AirPods" : "phone", privacy: .public)): \(AudioSessionController.routeLine(), privacy: .public)")
    let micChanged = choice.input == .airpods && micAvailable != (inputInUse == .airpods)
    if connected != lastEarbudsConnected || micChanged {
      if connected != lastEarbudsConnected {
        lastEarbudsConnected = connected
        // Another route: the phone's echo path may not be the one learned (its own output switches keep it).
        echoPathChanged("route changed")
        followMotion(earbudsConnected: connected)
        manualMode = nil
      }
      placed = AudioPlaces.resolve(choice, earbudsConnected: connected, airpodsMicAvailable: micAvailable)
      let next = resolveMode(manual: manualMode, earbudsConnected: connected)
      if Delivery(mode: next.mode, places: activePlaces, input: wantedInput) != applied { return transition(to: next) }
      resolution = next
    }
    let ports = AudioSessionController.ports()
    if tier == .switching, switcher.pending != nil, switchLanded(ports: ports) {
      confirmSwitch()
    } else if tier == .switching, switcher.pending == nil, switcher.current == .earbud, !ports.contains(where: { $0.kind == .earbuds }) {
      tier = .unavailable
      speakerOnly = true
      tierDetail = "The earbud disconnected: \(speakerLanguageName) plays from the phone speaker; \(earLanguageName) is captions only"
      speakerVoice?.release()
      try? audioSession.setSpeakerOverride(true)
    } else if tier == .unavailable, resolution.mode == .earsAndSpeaker, ports.contains(where: { $0.kind == .earbuds }) {
      chooseTier(ports: ports)
      if tier == .switching { switcher = OutputSwitcher() }
    }
    // Apple keeps a loudspeaker override "only until the current route changes": the phone places ask for it again.
    let wantsSpeaker = resolution.mode == .speakerTurns || (resolution.mode == .earsAndSpeaker && tier == .unavailable && speakerOnly)
    if wantsSpeaker, !AudioSessionController.ports().contains(where: { $0.kind == .speaker }) {
      log.info("the loudspeaker override ended with the route change; asking for it again")
      try? audioSession.setSpeakerOverride(true)
    }
    applyPlan(ports: AudioSessionController.ports(), restart: true)
    if state == .listening { enterListening() }
  }

  /// The app is in front again (foreground, or the phone unlocked with Ting open): a reconnect waiting for its backoff
  /// happens now, and a connection that may have died while the phone slept proves it is alive (`TranslateSession.wake`).
  private func wakeSessions(_ why: String) {
    guard config != nil else { return }
    sessions.forEach { $0.wake(why) }
  }

  // MARK: Queries

  /// Safe from any thread.
  func latencySummary() -> LatencySummary {
    locked { statsValue.summary(playback: playbackValue, schedulerLateMaxMs: schedulerLateMaxMs, counters: countersValue) }
  }

  /// Safe from any thread; reads the system route when no run has published one.
  func currentRoute() -> AudioRouteInfo {
    if let route { return route }
    let places = AudioRouteReader.Places(earbudsConnected: audioSession.earbudsConnected(), airpodsMicAvailable: audioSession.airpodsMicAvailable(),
                                         english: .none, chinese: .none, input: .phone)
    return AudioRouteReader.current(plan: nil, isMonoAudioEnabled: false, tier: .off, tierDetail: "", switchMs: 0,
                                    resolution: nil, requested: .auto, places: places)
  }

  /// Saved utterance clips: Application Support, which iOS never purges (Caches can be emptied while
  /// saved phrases still point at their clips), excluded from iCloud and device backups, like the
  /// Platform module's audio cache (`AppDirectories.clipCache`).
  static func clipDirectory() throws -> URL {
    let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    var directory = base.appendingPathComponent("TingRecordedClips", isDirectory: true)
    if !FileManager.default.fileExists(atPath: directory.path) {
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try directory.setResourceValues(values)
    }
    return directory
  }

  /// The app's decision about a run (`resolveReaction`), applied at once: a turn's held voice plays now.
  func resolveReaction(reactionId: String, _ resolution: VoiceGuard.Resolution) {
    voiceGuard.resolve(reactionId: reactionId, resolution)
    guard config != nil else { return }
    runGuard(nowMs: MonotonicClock.nowMs())
  }

  /// Deletes the clip `saveClip` wrote for an utterance (its logged line was removed). Nothing to do when there is none.
  func deleteClip(utteranceId: String) throws {
    guard !utteranceId.isEmpty, !utteranceId.contains("/") else { throw RuntimeError("Not an utterance id: \(utteranceId)") }
    let file = try Self.clipDirectory().appendingPathComponent("\(utteranceId).wav")
    guard FileManager.default.fileExists(atPath: file.path) else { return }
    try FileManager.default.removeItem(at: file)
  }

  /// Writes the utterance's microphone audio (with 200 ms before and 300 ms after) as WAV.
  func saveClip(utteranceId: String) throws -> String {
    guard let ring, config?.enableClipSaving == true else { throw RuntimeError("Clip saving is off for this run") }
    guard let utterance = tracker.utterance(id: utteranceId), utterance.startSample >= 0 else {
      throw RuntimeError("Unknown utterance \(utteranceId)")
    }
    let rate = Int64(LiveProtocol.inputSampleRate)
    let end = utterance.endSample >= 0 ? utterance.endSample : capturedSamples
    guard let samples = ring.extract(start: utterance.startSample - rate / 5, end: end + rate * 3 / 10) else {
      throw RuntimeError("Audio for \(utteranceId) is no longer buffered")
    }
    let file = try Self.clipDirectory().appendingPathComponent("\(utteranceId).wav")
    try WavEncoder.encode(samples, sampleRate: LiveProtocol.inputSampleRate).write(to: file, options: .atomic)
    return file.path
  }
}
