import Foundation

/// E2: a translation is not voiced to the person who said it (docs/speaker-id.md §7.6, the same rule
/// as `voicePolicy` in src/speakers/attribution.ts; docs/live-engine.md §4i).
///
/// - A decision only counts when it is sure: `confirmed`, confidence ≥ 0.8, and the owner known with
///   owner confidence ≥ 0.8.
/// - The owner speaking Chinese: the owner's-language voice (English) is not played for that utterance.
/// - Anyone else speaking English: the other voice (Chinese) is not played for that utterance.
/// - Anything less sure, and every other case: both voices play, as before speaker identity.
///
/// Timing: the engine asks at 1.5 s and 2.5 s into an utterance (still talking) and at its end. When a
/// voice's first chunk for an utterance arrives and that voice could be muted, it is held until the
/// utterance has a decision, at most `decisionWaitMs` after the latest call was posted; then it is
/// dropped (sure, muted) or played. An unsure decision releases it at once, except one that already
/// points to a mute (a confirmed owner for the owner's-language voice, a confirmed other voice for the
/// other one; measured: the 1.5 s call rests on about 1 s of speech, and the module caps confidence by
/// length below 2 s, so it is never sure on its own): that keeps it held for the next call, still at most
/// `decisionWaitMs` after it. Nothing is held while the owner is unknown.
/// Pure: the engine feeds it the clock, utterance facts, decisions and audio.
final class SpeakerGate {
  struct Decision: Equatable {
    var utteranceId: String
    var speakerId: String?
    var ownerId: String?
    var status: String
    var confidence: Double
    var ownerConfidence: Double
    var isOwner: Bool
    var isFinal: Bool
  }

  struct Chunk {
    let pcm: [Int16]
    let receivedMs: Double
  }

  struct Release {
    let target: String
    let utteranceId: String
    let chunks: [Chunk]
  }

  enum Action: Equatable { case play, hold, drop }

  static let muteSure = 0.8
  static let ownerKnown = 0.8
  /// The early call is posted this long after speech starts.
  static let earlyAfterMs = 1500.0
  /// Hold at most this long past the moment a segment was posted (embedding and queue: p50 31 ms,
  /// p95 207 ms on the simulator).
  static let decisionWaitMs = 500.0

  /// The owner's-language voice (`en`) and the other voice (`zh-Hans`).
  let ownerTarget: String
  let otherTarget: String
  private(set) var ownerId: String?
  private(set) var ownerConfidence = 0.0
  private var decisions: [String: Decision] = [:]
  private var spoken: [String: String] = [:]
  private var speechStartMs: [String: Double] = [:]
  private var postedMs: [String: Double] = [:]
  private var stash: [String: (utteranceId: String, chunks: [Chunk], sinceMs: Double)] = [:]
  private var order: [String] = []
  /// Translated speech not played because it would have gone back to its speaker, ms, per voice.
  private(set) var mutedMs: [String: Double] = [:]
  /// How long each hold lasted, ms (the delay a hold added to a translation that then played or was dropped).
  private(set) var holds: [Double] = []
  /// Utterances whose voice was muted, per voice.
  private(set) var mutedUtterances: [String: Set<String>] = [:]

  init(ownerTarget: String, otherTarget: String) {
    self.ownerTarget = ownerTarget
    self.otherTarget = otherTarget
  }

  var isOwnerKnown: Bool { ownerId != nil && ownerConfidence >= Self.ownerKnown }

  func utteranceStarted(_ id: String, atMs: Double) {
    speechStartMs[id] = atMs
    order.append(id)
    if order.count > 200 {
      let gone = order.removeFirst()
      decisions[gone] = nil
      spoken[gone] = nil
      speechStartMs[gone] = nil
      postedMs[gone] = nil
    }
  }

  /// A segment of the utterance was posted for a decision.
  func posted(_ id: String, atMs: Double) {
    postedMs[id] = atMs
  }

  /// The utterance's spoken language family (`en` / `zh`), once its source text shows it.
  func spokenLanguage(_ id: String, family: String) {
    spoken[id] = family
  }

  func decision(_ d: Decision) {
    if let earlier = decisions[d.utteranceId], earlier.isFinal, !d.isFinal { return }
    decisions[d.utteranceId] = d
    ownerId = d.ownerId
    ownerConfidence = d.ownerConfidence
  }

  func decision(for id: String) -> Decision? { decisions[id] }

  /// The voice not to play for this utterance, or nil.
  func mutedTarget(_ id: String) -> String? {
    guard let d = decisions[id], let speaker = d.speakerId, d.status == "confirmed", d.confidence >= Self.muteSure,
          let owner = d.ownerId, d.ownerConfidence >= Self.ownerKnown, let family = spoken[id] else { return nil }
    if speaker == owner && d.isOwner && family == "zh" { return ownerTarget }
    if speaker != owner && family == "en" { return otherTarget }
    return nil
  }

  /// Whether this voice could still turn out to be muted for this utterance, so it is worth waiting.
  private func couldMute(_ target: String, _ id: String) -> Bool {
    guard isOwnerKnown, mutedTarget(id) == nil else { return false }
    let languageAllows: Bool
    switch spoken[id] {
    case "en": languageAllows = target == otherTarget
    case "zh": languageAllows = target == ownerTarget
    default: languageAllows = true
    }
    guard languageAllows else { return false }
    guard let d = decisions[id] else { return true }
    // Unsure so far: wait for a surer call only when it already points to this voice's mute.
    guard !d.isFinal, d.status == "confirmed", let speaker = d.speakerId, let owner = d.ownerId else { return false }
    return target == ownerTarget ? speaker == owner : speaker != owner
  }

  private func deadline(_ id: String) -> Double {
    if let posted = postedMs[id] { return posted + Self.decisionWaitMs }
    return (speechStartMs[id] ?? -.infinity) + Self.earlyAfterMs + Self.decisionWaitMs
  }

  /// A later utterance's translation can arrive this soon after it starts (the model's minimum, 1.2 s).
  static let newerTranslationMs = 1200.0

  /// Whether a voiced chunk attributed to `id` may in fact be the translation of a newer utterance: one
  /// that started after it, at least 1.2 s ago (its audio can arrive just before its text does).
  private func mayBeNewer(than id: String, nowMs: Double) -> Bool {
    guard let index = order.lastIndex(of: id) else { return false }
    return order[(index + 1)...].contains { nowMs - (speechStartMs[$0] ?? .infinity) >= Self.newerTranslationMs }
  }

  /// One chunk of translated audio from `target`'s session, belonging to utterance `id` (the
  /// utterance whose translation text it follows; nil when unknown). `voiced`: it holds speech.
  func audio(target: String, utteranceId id: String?, pcm: [Int16], voiced: Bool = true, receivedMs: Double) -> (action: Action, releases: [Release]) {
    var releases: [Release] = []
    if let held = stash[target], held.utteranceId != id {
      // The voice moved on to another utterance: settle the earlier hold now.
      releases += settle(target, nowMs: receivedMs, force: true)
    }
    guard let id else { return (.play, releases) }
    let chunkMs = Double(pcm.count) / Double(LiveProtocol.outputSampleRate) * 1000
    if mutedTarget(id) == target {
      // The session keeps sending silent chunks, still attributed to the muted utterance until the next
      // text: drop them uncounted. Speech is dropped only while it cannot be a newer speaker's.
      guard voiced else { return (.drop, releases) }
      if !mayBeNewer(than: id, nowMs: receivedMs) {
        mutedMs[target, default: 0] += chunkMs
        mutedUtterances[target, default: []].insert(id)
        return (.drop, releases)
      }
      return (.play, releases)
    }
    if stash[target] != nil {
      stash[target]!.chunks.append(Chunk(pcm: pcm, receivedMs: receivedMs))
      return (.hold, releases)
    }
    if couldMute(target, id) && receivedMs < deadline(id) {
      stash[target] = (id, [Chunk(pcm: pcm, receivedMs: receivedMs)], receivedMs)
      return (.hold, releases)
    }
    return (.play, releases)
  }

  /// Settles holds whose utterance now has a decision, or whose wait ran out.
  func update(nowMs: Double) -> [Release] {
    stash.keys.sorted().flatMap { settle($0, nowMs: nowMs, force: false) }
  }

  private func settle(_ target: String, nowMs: Double, force: Bool) -> [Release] {
    guard let held = stash[target] else { return [] }
    let waiting = couldMute(target, held.utteranceId) && nowMs < deadline(held.utteranceId)
    guard force || !waiting else { return [] }
    stash[target] = nil
    holds.append(max(0, nowMs - held.sinceMs))
    if mutedTarget(held.utteranceId) == target {
      let ms = held.chunks.reduce(0.0) { $0 + (AudioLevel.voicedSpan($1.pcm, sampleRate: LiveProtocol.outputSampleRate) == nil ? 0 : Double($1.pcm.count) / Double(LiveProtocol.outputSampleRate) * 1000) }
      mutedMs[target, default: 0] += ms
      mutedUtterances[target, default: []].insert(held.utteranceId)
      return []
    }
    return [Release(target: target, utteranceId: held.utteranceId, chunks: held.chunks)]
  }
}
