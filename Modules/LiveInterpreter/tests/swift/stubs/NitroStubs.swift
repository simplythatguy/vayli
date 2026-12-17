// Minimal stand-ins for NitroModules and the Nitrogen-generated types, so the engine files can be
// typechecked on macOS without Xcode. Shapes copied from nitrogen/generated/apple/swift.
import Foundation

public protocol Callback<Arguments, Return>: Sendable {
  associatedtype Arguments
  associatedtype Return
  func callAndForget(_ arguments: Arguments)
}
public struct Callback_void: Callback {
  public typealias Arguments = ()
  public typealias Return = Void
  public init(_ closure: @escaping @Sendable () throws -> Void) {}
  public func callAndForget(_ arguments: ()) {}
}
public struct RuntimeError: Error { public init(_ message: String) {} }
public protocol Promise<T>: Sendable { associatedtype T; func resolve(result: T) }
public extension Promise where T == Void { func resolve() { resolve(result: ()) } }
public final class Promise_void: Promise, @unchecked Sendable {
  public func resolve(result: Void) {}
  public static func pending() -> Promise_void { Promise_void() }
  public static func parallel(_ queue: DispatchQueue, _ run: @escaping @Sendable () throws -> Void) -> Promise_void { Promise_void() }
}
public final class Promise_bool: Promise, @unchecked Sendable {
  public func resolve(result: Bool) {}
  public static func pending() -> Promise_bool { Promise_bool() }
}
public final class Promise_swift__String: Promise, @unchecked Sendable {
  public func resolve(result: String) {}
  public static func parallel(_ queue: DispatchQueue, _ run: @escaping @Sendable () throws -> String) -> Promise_swift__String { Promise_swift__String() }
}
open class HybridLiveInterpreterSpec { public init() throws {} }
extension Promise_bool { public static func parallel(_ queue: DispatchQueue, _ run: @escaping @Sendable () throws -> Bool) -> Promise_bool { Promise_bool() } }

public struct ListenerSubscription { public let remove: any Callback<(), Void>; public init(remove: any Callback<(), Void>) { self.remove = remove } }
public enum Ear { case left, right }
public enum LiveLanguage {
  case en, zhHans
  public init?(fromString string: String) { switch string { case "en": self = .en; case "zh-Hans": self = .zhHans; default: return nil } }
  public var stringValue: String { self == .en ? "en" : "zh-Hans" }
}
public enum LiveState { case idle, connecting, listening, reconnecting, error, paused }
public enum LiveIssue { case none, nokey, microphonepermission, network, keyrejected, audioroute, audiodevice, server, otheraudio }
public enum TranscriptRole { case source, translation }
public enum AudioOutputKind { case airpods, bluetooth, wiredheadphones, speaker, receiver, other, none }
public enum RouteWarning {
  case none, monoaudio, bluetoothhandsfree, notheadphones, monooutput, dualoutputunavailable
  public var stringValue: String { "\(self)" }
}
public enum Place {
  case bothears, auto, leftear, rightear, phone, none
  public var stringValue: String { "\(self)" }
}
public enum InputSource {
  case phone, airpods
  public var stringValue: String { "\(self)" }
}
public struct LiveConfig {
  public let apiKey: String; public let ownerEar: Ear; public let ownerLanguage: LiveLanguage; public let otherLanguage: LiveLanguage
  public let ownerGain: Double; public let otherGain: Double; public let outputMode: OutputMode; public let enableClipSaving: Bool; public let chunkMs: Double
  public let englishPlace: Place?; public let chinesePlace: Place?; public let inputSource: InputSource?
  public let reaction: ReactionConfig?
}
public struct ReactionConfig { public let maxSpeechMs: Double; public let maxZh: Double; public let maxEn: Double; public let gapMs: Double; public let resumeMs: Double; public let silenceMs: Double; public let holdVoice: Bool; public let dropRepeats: Bool }
public struct TranscriptSegment { public init(text: String, language: String, units: Double, startMs: Double, endMs: Double) {} }
public enum ReactionDecision { case pending, reaction, turn, embedded }
public enum ReactionVoice { case none, held, dropped, released }
public struct ReactionEvent { public init(reactionId: String, utteranceId: String, language: String, text: String, holderLanguage: String, startMs: Double, endMs: Double, speechMs: Double, units: Double, isShort: Bool, overlapsHolder: Bool, holderResumed: Bool, afterQuestion: Bool, decision: ReactionDecision, voice: ReactionVoice, heldMs: Double, timestampMs: Double, asksQuestion: Bool?, speakerId: String?, speakerStatus: String?, speakerConfidence: Double?, isOwner: Bool?) {} }
public struct StateEvent { public init(state: LiveState, issue: LiveIssue, detail: String, timestampMs: Double) {} }
public struct TranscriptEvent { public init(utteranceId: String, role: TranscriptRole, session: LiveLanguage, language: String, text: String, isFinal: Bool, timestampMs: Double, speechStartMs: Double, segments: [TranscriptSegment]?, speakerId: String?, speakerStatus: String?, speakerConfidence: Double?, isOwner: Bool?) {} }
public struct LevelEvent { public init(inputLevel: Double, isSpeechDetected: Bool, isOwnerEarPlaying: Bool, isOtherEarPlaying: Bool, timestampMs: Double) {} }
public struct UtteranceTiming { public init(utteranceId: String, sourceLanguage: String, speechStartMs: Double, firstAudioSentMs: Double, firstTranslationReceivedMs: Double, firstTranslationPlayedMs: Double, lagMs: Double) {} }
public struct StageStats { public init(p50: Double, p95: Double) {} }
public struct LatencySummary { public init(samples: Double, capture: StageStats, model: StageStats, playout: StageStats, lag: StageStats, playback: PlaybackStats) {} }
public enum OutputMode { case splitears, bothears, earsandspeaker, speakerturns, auto }
public enum BudsInEar { case none, one, two, unknown }
public enum SpeakerTier { case simultaneous, switching, unavailable, off }
public struct PlaybackStats { public init(minutes: Double, underruns: Double, underrunsPerMinute: Double, jitterUnderruns: Double, gapMsTotal: Double, lateChunks: Double, droppedSilentChunks: Double, stretchedChunks: Double, cushionMs: Double, schedulerLateMaxMs: Double, routeSwitches: Double?, routeSwitchMsMax: Double?, requeuedOnRestartMs: Double?, reactionDroppedMs: Double?, repeatDroppedMs: Double?, platformGatedMs: Double?, pausedMs: Double?, rotations: Double?, heldDroppedMs: Double?, speakerMutedMs: Double?, speakerHoldMsMax: Double?, talkOvers: Double?, talkOverPausedMs: Double?, talkOverReadyBands: Double?, talkOverEchoDelayMs: Double?, talkOverEchoGainDb: Double?, talkOverFitDb: Double?, talkOverClosestFalseDb: Double?, talkOverDetectMs: Double?, talkOverClippedFrames: Double?) {} }
public struct AudioRouteInfo {
  public let warning: RouteWarning; public let outputLatencyMs: Double; public let budsInEar: BudsInEar?; public let budsConfidence: Double?
  public init(output: AudioOutputKind, outputName: String, isStereo: Bool, isMonoAudioEnabled: Bool, outputLatencyMs: Double, warning: RouteWarning, activeMode: OutputMode, isEchoCancelledInput: Bool, speakerTier: SpeakerTier?, speakerTierDetail: String?, routeSwitchMs: Double?, budsInEar: BudsInEar?, budsConfidence: Double?, requestedMode: OutputMode?, isModeGuess: Bool?, modeReason: String?, budSide: Ear?, isHeadMotionActive: Bool?, earbudsConnected: Bool?, airpodsMicAvailable: Bool?, englishPlaying: Place?, chinesePlaying: Place?, inputSource: InputSource?) {
    self.warning = warning; self.outputLatencyMs = outputLatencyMs; self.budsInEar = budsInEar; self.budsConfidence = budsConfidence
  }
}
public struct MeterEvent { public init(bands: [Double], level: Double, isVoice: Bool, isPhoneSpeaking: Bool, timestampMs: Double) {}; var isVoice: Bool { false }; var level: Double { 0 }; var bands: [Double] { [] }; var isPhoneSpeaking: Bool { false } }
public struct VoiceMark { public init(utteranceId: String, language: String, textLength: Double, playAtMs: Double, endMs: Double, isEstimate: Bool) {} }
public struct SpeakerEvent {
  public init(utteranceId: String, speakerId: String?, likelySpeakerId: String?, ownerId: String?, status: String, reason: String, confidence: Double, ownerProbability: Double, ownerConfidence: Double, speechSeconds: Double, isOwner: Bool, isFinal: Bool, revisesEarlier: Bool, startMs: Double, endMs: Double, mutedVoice: String?, timestampMs: Double) {
    self.utteranceId = utteranceId; self.speakerId = speakerId; self.likelySpeakerId = likelySpeakerId; self.ownerId = ownerId; self.status = status; self.reason = reason; self.confidence = confidence; self.ownerProbability = ownerProbability; self.ownerConfidence = ownerConfidence; self.speechSeconds = speechSeconds; self.isOwner = isOwner; self.isFinal = isFinal; self.revisesEarlier = revisesEarlier; self.startMs = startMs; self.endMs = endMs; self.mutedVoice = mutedVoice; self.timestampMs = timestampMs
  }
  var utteranceId: String; var speakerId: String?; var likelySpeakerId: String?; var ownerId: String?; var status: String; var reason: String; var confidence: Double; var ownerProbability: Double; var ownerConfidence: Double; var speechSeconds: Double; var isOwner: Bool; var isFinal: Bool; var revisesEarlier: Bool; var startMs: Double; var endMs: Double; var mutedVoice: String?; var timestampMs: Double
}
