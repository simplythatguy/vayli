import Foundation
import NitroModules

/// JS entry point. Every engine operation hops once onto the engine's serial queue; the
/// synchronous getters read lock-protected snapshots.
final class HybridLiveInterpreter: HybridLiveInterpreterSpec {
  private let queue: DispatchQueue
  private let events: EngineEvents
  private let engine: LiveEngine

  override init() throws {
    queue = DispatchQueue(label: "ting.live.engine", qos: .userInteractive)
    events = EngineEvents()
    engine = LiveEngine(queue: queue, events: events)
    try super.init()
  }

  var state: LiveState {
    engine.state
  }

  func start(config: LiveConfig) throws -> any Promise<Void> {
    begin(config: config, filePath: nil)
  }

  func startFromFile(path: String, config: LiveConfig) throws -> any Promise<Void> {
    begin(config: config, filePath: path)
  }

  private func begin(config: LiveConfig, filePath: String?) -> any Promise<Void> {
    let promise = Promise_void.pending()
    let engine = self.engine
    queue.async {
      engine.start(config: config, filePath: filePath) { promise.resolve() }
    }
    return promise
  }

  func setOutputMode(mode: OutputMode) throws {
    let engine = self.engine
    queue.async { engine.setOutputMode(mode) }
  }

  func setPlaces(englishPlace: Place, chinesePlace: Place, inputSource: InputSource) throws {
    let engine = self.engine
    queue.async { engine.setPlaces(english: englishPlace, chinese: chinesePlace, input: inputSource) }
  }

  func stop() throws -> any Promise<Void> {
    let engine = self.engine
    return Promise_void.parallel(queue) { engine.stop() }
  }

  func holdMicrophone(hold: Bool) throws -> any Promise<Bool> {
    let promise = Promise_bool.pending()
    let engine = self.engine
    queue.async { promise.resolve(result: engine.holdMicrophone(hold)) }
    return promise
  }

  func requestMicrophonePermission() throws -> any Promise<Bool> {
    let promise = Promise_bool.pending()
    switch MicrophonePermission.status {
    case .granted: promise.resolve(result: true)
    case .denied: promise.resolve(result: false)
    case .undetermined: MicrophonePermission.request { promise.resolve(result: $0) }
    }
    return promise
  }

  func requestHeadMotionAccess() throws -> any Promise<Bool> {
    let promise = Promise_bool.pending()
    let engine = self.engine
    let queue = self.queue
    HeadphoneMotionObserver.requestAccess { granted in
      if granted { queue.async { engine.motionAccessChanged() } }
      promise.resolve(result: granted)
    }
    return promise
  }

  func saveClip(utteranceId: String) throws -> any Promise<String> {
    let engine = self.engine
    return Promise_swift__String.parallel(queue) { try engine.saveClip(utteranceId: utteranceId) }
  }

  /// On the engine's queue after any `saveClip` called before it, so a clip written for a removed line is deleted.
  func deleteClip(utteranceId: String) throws -> any Promise<Void> {
    let engine = self.engine
    return Promise_void.parallel(queue) { try engine.deleteClip(utteranceId: utteranceId) }
  }

  func resolveReaction(reactionId: String, decision: ReactionOutcome) throws {
    let engine = self.engine
    let resolution: VoiceGuard.Resolution = decision == .reaction ? .reaction : .turn
    queue.async { engine.resolveReaction(reactionId: reactionId, resolution) }
  }

  func getLatencySummary() throws -> LatencySummary {
    engine.latencySummary()
  }

  func getRoute() throws -> AudioRouteInfo {
    engine.currentRoute()
  }

  func addOnStateListener(listener: any Callback<(StateEvent), Void>) throws -> ListenerSubscription {
    events.state.add(listener)
  }

  func addOnTranscriptListener(listener: any Callback<(TranscriptEvent), Void>) throws -> ListenerSubscription {
    events.transcript.add(listener)
  }

  func addOnLevelListener(listener: any Callback<(LevelEvent), Void>) throws -> ListenerSubscription {
    events.level.add(listener)
  }

  func addOnMeterListener(listener: any Callback<(MeterEvent), Void>) throws -> ListenerSubscription {
    events.meter.add(listener)
  }

  func addOnVoiceListener(listener: any Callback<(VoiceMark), Void>) throws -> ListenerSubscription {
    events.voice.add(listener)
  }

  func addOnTimingListener(listener: any Callback<(UtteranceTiming), Void>) throws -> ListenerSubscription {
    events.timing.add(listener)
  }

  func addOnRouteListener(listener: any Callback<(AudioRouteInfo), Void>) throws -> ListenerSubscription {
    events.route.add(listener)
  }

  func addOnReactionListener(listener: any Callback<(ReactionEvent), Void>) throws -> ListenerSubscription {
    events.reaction.add(listener)
  }

  func addOnSpeakerListener(listener: any Callback<(SpeakerEvent), Void>) throws -> ListenerSubscription {
    events.speaker.add(listener)
  }
}
