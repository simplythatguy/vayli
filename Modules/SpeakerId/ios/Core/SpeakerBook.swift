import Foundation

/// Passive speaker identity: online clustering of speaker embeddings into persistent speakers, with
/// no enrollment. Pure and deterministic (no clock, no I/O, no threads): the caller passes the time
/// and owns persistence and queues. Every threshold is in `SpeakerConfig` and was set with
/// tools/speaker-probe (see docs/speaker-id.md).
///
/// Rules:
/// - A segment is matched to the best speaker only when its similarity clears the match threshold for
///   its length and beats the runner-up by a margin. Otherwise it is unknown, never a guess.
/// - A voice clearly unlike everyone becomes a provisional speaker. It is confirmed ("Speaker N") only
///   after `confirmSeconds` of clean speech over at least two segments. Unconfirmed voices expire.
/// - Short, noisy, overlapped or mixed segments neither create nor move a speaker.
/// - Centroids move only on confident matches, by a weight that shrinks as a speaker's history grows.
/// - Each speaker keeps one centroid over everything and one per language; a segment is scored
///   against the best of them, so a person speaking their other language still matches.
/// - The owner is inferred from who speaks English at length (most of all while AirPods are in) and
///   who is present in every session; the owner's own correction always wins.
struct SpeakerBook {
  var config: SpeakerConfig
  /// Population mean embeddings per language. Subtracting the spoken language's mean removes what
  /// every voice has in common in that language, so one person stays one speaker across languages.
  var languageMeans: LanguageMeans?
  private(set) var state: SpeakerBookState
  private var recentByUtterance: [String: Decision] = [:]
  private var recentOrder: [String] = []
  private var nextSegmentId = 1

  init(config: SpeakerConfig = SpeakerConfig(), state: SpeakerBookState = SpeakerBookState()) {
    self.config = config
    self.state = state
  }

  var speakers: [Speaker] { state.speakers }
  var owner: (id: String, confidence: Double)? {
    state.ownerId.map { ($0, state.ownerConfidence) }
  }

  // MARK: Sessions

  /// A listening session begins: counts toward "present in every session" and expires stale
  /// provisional speakers.
  mutating func beginSession(id: String, nowMs: Double) -> [BookEvent] {
    state.sessions += 1
    state.currentSession = id
    var events: [BookEvent] = []
    let stale = state.speakers.filter {
      $0.status == .provisional && nowMs - $0.lastHeardMs > config.provisionalLifetimeMs
    }
    for speaker in stale {
      state.speakers.removeAll { $0.id == speaker.id }
      events.append(.forgotten(speaker.id))
    }
    return events
  }

  // MARK: Segments

  mutating func observe(_ raw: Observation, nowMs: Double) -> (Decision, [BookEvent]) {
    var observation = raw
    if let means = languageMeans {
      observation.embedding = observation.embedding.map { means.compensate($0, language: raw.hints.language) }
      observation.windows = observation.windows.map { means.compensate($0, language: raw.hints.language) }
    }
    let segmentId = nextSegmentId
    nextSegmentId += 1
    var events: [BookEvent] = []
    var decision = classify(observation, segmentId: segmentId)

    if observation.hints.isFinal {
      events += learn(from: observation, decision: &decision, nowMs: nowMs)
      events += mergeCloseSpeakers()
      if let merged = events.compactMap({ event -> String? in
        if case let .merged(from, into) = event, from == decision.speakerId { return into }
        return nil
      }).last {
        decision.speakerId = merged
      }
      events += updateOwner()
    }
    if let id = decision.speakerId, let speaker = state.speakers.first(where: { $0.id == id }) {
      decision.status = speaker.status == .confirmed ? .confirmed : .provisional
      let ownerConfidence = state.ownerId == id ? state.ownerConfidence : 0
      decision.ownerProbability = ownerConfidence * decision.confidence
      // A match to the owner's confirmed voice counts once the owner is known; how sure the match is stays in
      // `confidence`, which each use weighs itself (the mute rule asks for 0.8). Measured (speaker probe, 60
      // households): no roommate segment was matched to the owner's voice once the owner was known (0 of 1,325),
      // while a 0.7 bar here hid 288 of the owner's own segments.
      decision.isOwner = state.ownerId == id && speaker.status == .confirmed
        && ownerConfidence >= config.ownerAssertConfidence
    }
    if let utterance = observation.hints.utteranceId {
      if let earlier = recentByUtterance[utterance], earlier.speakerId != decision.speakerId || earlier.isOwner != decision.isOwner {
        decision.revisesEarlier = true
      }
      remember(decision, utterance: utterance)
    }
    return (decision, events)
  }

  private func classify(_ o: Observation, segmentId: Int) -> Decision {
    var d = Decision(
      segmentId: segmentId, utteranceId: o.hints.utteranceId, startMs: o.startMs, endMs: o.endMs,
      speakerId: nil, likelySpeakerId: nil, status: .unknown, reason: .ambiguous, confidence: 0,
      isOwner: false, ownerProbability: 0, speechSeconds: o.speechSeconds, isFinal: o.hints.isFinal,
      revisesEarlier: false)
    guard let embedding = o.embedding else {
      d.reason = .tooShort
      return d
    }
    let ranked = rank(embedding, language: o.hints.language)
    let best = ranked.first
    let second = ranked.dropFirst().first?.score ?? -1
    let strong = best.map { $0.score >= config.matchThreshold(o.speechSeconds) + config.likelyExtra && $0.score - second >= config.margin }
    if o.hints.overlap {
      d.reason = .overlap
      if strong == true { d.likelySpeakerId = best?.id }
      return d
    }
    if o.speechSeconds < config.minDecideSeconds {
      d.reason = .tooShort
      if strong == true { d.likelySpeakerId = best?.id }
      return d
    }
    if windowsDisagree(o.windows) {
      d.reason = .mixed
      return d
    }
    let threshold = config.matchThreshold(o.speechSeconds)
    if let best, best.score >= threshold, best.score - second >= config.margin {
      d.speakerId = best.id
      d.reason = .match
      d.confidence = confidence(score: best.score, margin: best.score - second, seconds: o.speechSeconds)
      return d
    }
    if best == nil || best!.score < config.newVoiceThreshold {
      d.reason = o.snrDb < config.minSnrDb ? .noisy : .newVoice
      return d
    }
    d.reason = o.snrDb < config.minSnrDb ? .noisy : .ambiguous
    d.likelySpeakerId = strong == true ? best?.id : nil
    return d
  }

  /// Similarity to every speaker: the best of its overall centroid and its per-language centroids
  /// that rest on enough speech; the hinted language's centroid when there is one.
  func rank(_ embedding: [Float], language: SpokenLanguage?) -> [(id: String, score: Float)] {
    state.speakers.map { speaker in
      var score = Vector.dot(embedding, speaker.all.mean)
      for (key, centroid) in speaker.byLanguage where centroid.seconds >= config.languageCentroidSeconds {
        if language == nil || language?.rawValue == key {
          score = max(score, Vector.dot(embedding, centroid.mean))
        }
      }
      return (speaker.id, score)
    }.sorted { $0.score > $1.score }
  }

  /// Two or more windows of one segment confidently matching different speakers: two people in one
  /// segment (a quick exchange with no pause, or overlap the engine did not flag).
  private func windowsDisagree(_ windows: [[Float]]) -> Bool {
    guard windows.count >= 2 else { return false }
    var seen = Set<String>()
    for window in windows {
      let ranked = rank(window, language: nil)
      guard let best = ranked.first else { continue }
      let second = ranked.dropFirst().first?.score ?? -1
      if best.score >= config.windowMatchThreshold && best.score - second >= config.margin {
        seen.insert(best.id)
      }
    }
    return seen.count >= 2
  }

  private func confidence(score: Float, margin: Float, seconds: Double) -> Double {
    let threshold = config.matchThreshold(seconds)
    let byScore = Double((score - threshold) / config.confidentSpan) * 0.5 + 0.5
    let byMargin = Double(margin / (2 * config.margin))
    let byLength = seconds / config.confidentSeconds
    return max(0, min(1, byScore, byMargin, byLength))
  }

  // MARK: Learning

  private mutating func learn(from o: Observation, decision: inout Decision, nowMs: Double) -> [BookEvent] {
    var events: [BookEvent] = []
    let clean = o.embedding != nil && !o.hints.overlap && o.snrDb >= config.minSnrDb
      && o.speechSeconds >= config.minLearnSeconds && decision.reason != .mixed
    if decision.reason == .newVoice, clean, let embedding = o.embedding {
      let speaker = Speaker(
        id: "spk-\(state.nextId)", embedding: embedding, seconds: o.speechSeconds,
        language: o.hints.language, nowMs: nowMs)
      state.nextId += 1
      state.speakers.append(speaker)
      decision.speakerId = speaker.id
      decision.reason = .newVoice
      decision.confidence = config.newVoiceConfidence
      events.append(.created(speaker.id))
      events += enforceCapacity()
    }
    guard let id = decision.speakerId, let index = state.speakers.firstIndex(where: { $0.id == id }) else {
      return events
    }
    var speaker = state.speakers[index]
    speaker.record(seconds: o.speechSeconds, language: o.hints.language, budsInEar: o.hints.budsInEar,
                   session: state.currentSession, nowMs: nowMs)
    if decision.reason == .match, clean, let embedding = o.embedding,
       decision.confidence >= config.learnConfidence {
      speaker.absorb(embedding, seconds: o.speechSeconds, language: o.hints.language, memorySeconds: config.memorySeconds)
    }
    if speaker.status == .provisional, speaker.cleanSeconds >= config.confirmSeconds,
       speaker.cleanSegments >= config.confirmSegments {
      speaker.status = .confirmed
      speaker.number = state.nextNumber
      state.nextNumber += 1
      events.append(.confirmed(speaker.id))
    }
    state.speakers[index] = speaker
    return events
  }

  private mutating func enforceCapacity() -> [BookEvent] {
    var events: [BookEvent] = []
    while state.speakers.filter({ $0.status == .provisional }).count > config.maxProvisional {
      guard let weakest = state.speakers.filter({ $0.status == .provisional })
        .min(by: { $0.cleanSeconds < $1.cleanSeconds }) else { break }
      state.speakers.removeAll { $0.id == weakest.id }
      events.append(.forgotten(weakest.id))
    }
    return events
  }

  /// Two speakers whose overall centroids have converged are one person heard twice (for example a
  /// provisional speaker made from an unusual first utterance). The one with less speech joins the other.
  private mutating func mergeCloseSpeakers() -> [BookEvent] {
    var events: [BookEvent] = []
    var merged = true
    while merged {
      merged = false
      let list = state.speakers
      search: for a in 0..<list.count {
        for b in (a + 1)..<list.count {
          let x = list[a], y = list[b]
          guard x.cleanSeconds >= config.mergeMinSeconds, y.cleanSeconds >= config.mergeMinSeconds else { continue }
          guard Vector.dot(x.all.mean, y.all.mean) >= config.mergeThreshold else { continue }
          guard !(x.ownerSource == .user && y.ownerSource == .user) else { continue }
          let (from, into) = Self.mergeOrder(x, y)
          events += merge(from: from.id, into: into.id)
          merged = true
          break search
        }
      }
    }
    return events
  }

  private static func mergeOrder(_ x: Speaker, _ y: Speaker) -> (from: Speaker, into: Speaker) {
    if x.ownerSource == .user { return (y, x) }
    if y.ownerSource == .user { return (x, y) }
    if x.status != y.status { return x.status == .confirmed ? (y, x) : (x, y) }
    if x.name != nil, y.name == nil { return (y, x) }
    if y.name != nil, x.name == nil { return (x, y) }
    return x.cleanSeconds >= y.cleanSeconds ? (y, x) : (x, y)
  }

  // MARK: Owner

  private mutating func updateOwner() -> [BookEvent] {
    let before = (state.ownerId, state.ownerConfidence)
    if let user = state.speakers.first(where: { $0.ownerSource == .user }) {
      state.ownerId = user.id
      state.ownerConfidence = 1
    } else {
      let ranked = state.speakers.filter { $0.status == .confirmed && !$0.notOwner }
        .map { ($0, $0.ownerEvidence) }
        .sorted { $0.1 > $1.1 }
      if let (top, evidence) = ranked.first, evidence >= config.ownerMinEvidenceSeconds {
        // How much English this voice has said, what share of all English heard it is, whether this
        // voice speaks mostly English, and whether it is present in every session.
        let total = ranked.reduce(0) { $0 + $1.1 }
        let amount = 1 - exp(-evidence / config.ownerEvidenceScaleSeconds)
        let share = (evidence / max(total, 1e-9)).squareRoot()
        let speaksEnglish = min(1, max(0, (top.englishShare - 0.3) / 0.4))
        let presence = state.sessions > 0 ? min(1, Double(top.sessionCount) / Double(state.sessions)) : 1
        let confidence = amount * share * speaksEnglish * (0.7 + 0.3 * presence)
        state.ownerId = confidence >= config.ownerMinConfidence ? top.id : nil
        state.ownerConfidence = state.ownerId == nil ? 0 : confidence
      } else {
        state.ownerId = nil
        state.ownerConfidence = 0
      }
    }
    for i in state.speakers.indices where state.speakers[i].ownerSource != .user {
      state.speakers[i].ownerSource = state.speakers[i].id == state.ownerId ? .auto : .none
    }
    if before.0 != state.ownerId || abs(before.1 - state.ownerConfidence) >= 0.1
      || (before.1 < config.ownerAssertConfidence) != (state.ownerConfidence < config.ownerAssertConfidence) {
      return [.ownerChanged(state.ownerId, state.ownerConfidence)]
    }
    return []
  }

  // MARK: The owner's corrections

  /// "This is me" (or `nil`: none of these is me; inference resumes).
  mutating func setOwner(_ id: String?) -> [BookEvent] {
    for i in state.speakers.indices {
      if state.speakers[i].ownerSource == .user { state.speakers[i].ownerSource = .none }
      if let id, state.speakers[i].id == id {
        state.speakers[i].ownerSource = .user
        state.speakers[i].notOwner = false
      } else if id == nil, state.speakers[i].id == state.ownerId {
        state.speakers[i].notOwner = true
      }
    }
    return updateOwner()
  }

  mutating func rename(_ id: String, to name: String?) -> [BookEvent] {
    guard let i = state.speakers.firstIndex(where: { $0.id == id }) else { return [] }
    let trimmed = name?.trimmingCharacters(in: .whitespacesAndNewlines)
    state.speakers[i].name = trimmed?.isEmpty == false ? trimmed : nil
    return [.renamed(id)]
  }

  /// The owner's "these are the same person": `from` joins `into` (voiceprints and history combined).
  mutating func merge(from: String, into: String) -> [BookEvent] {
    guard from != into,
          let f = state.speakers.firstIndex(where: { $0.id == from }),
          let t = state.speakers.firstIndex(where: { $0.id == into }) else { return [] }
    var target = state.speakers[t]
    target.combine(with: state.speakers[f])
    if target.status == .provisional, target.cleanSeconds >= config.confirmSeconds {
      target.status = .confirmed
      target.number = state.nextNumber
      state.nextNumber += 1
    }
    state.speakers[t] = target
    state.speakers.remove(at: f)
    if state.ownerId == from { state.ownerId = into }
    for (key, decision) in recentByUtterance where decision.speakerId == from {
      recentByUtterance[key]?.speakerId = into
    }
    return [.merged(from: from, into: into)] + updateOwner()
  }

  /// Forget one speaker's voiceprint. Their next words start a new provisional speaker.
  mutating func forget(_ id: String) -> [BookEvent] {
    guard state.speakers.contains(where: { $0.id == id }) else { return [] }
    state.speakers.removeAll { $0.id == id }
    return [.forgotten(id)] + updateOwner()
  }

  /// Forget every voiceprint and all counts.
  mutating func forgetAll() -> [BookEvent] {
    let ids = state.speakers.map(\.id)
    state = SpeakerBookState()
    recentByUtterance = [:]
    recentOrder = []
    return ids.map { .forgotten($0) } + [.ownerChanged(nil, 0)]
  }

  private mutating func remember(_ decision: Decision, utterance: String) {
    if recentByUtterance[utterance] == nil { recentOrder.append(utterance) }
    recentByUtterance[utterance] = decision
    if recentOrder.count > 64 {
      recentByUtterance[recentOrder.removeFirst()] = nil
    }
  }
}

// MARK: - Types

enum SpokenLanguage: String, Codable {
  case en
  case zh
}

struct SegmentContext {
  var utteranceId: String?
  var language: SpokenLanguage?
  /// The last call for this utterance; only final segments teach the book.
  var isFinal = true
  /// The engine knows a second voice is in this range (a reaction said over the speaker, two scripts at once).
  var overlap = false
  /// The owner is wearing AirPods.
  var budsInEar = false
}

struct Observation {
  var embedding: [Float]?
  /// Embeddings of about 2 s windows inside a long segment, to notice two people in one segment.
  var windows: [[Float]] = []
  var speechSeconds: Double
  var snrDb: Double
  var startMs: Double
  var endMs: Double
  var hints: SegmentContext
}

enum DecisionStatus: String {
  case confirmed
  case provisional
  case unknown
}

enum DecisionReason: String {
  case match
  case newVoice
  case tooShort
  case overlap
  case noisy
  case ambiguous
  case mixed
}

struct Decision {
  var segmentId: Int
  var utteranceId: String?
  var startMs: Double
  var endMs: Double
  /// nil when unknown.
  var speakerId: String?
  /// When unknown: the speaker it most resembles, if strongly. Never to be shown as an identity.
  var likelySpeakerId: String?
  var status: DecisionStatus
  var reason: DecisionReason
  var confidence: Double
  var isOwner: Bool
  var ownerProbability: Double
  var speechSeconds: Double
  var isFinal: Bool
  /// An earlier decision for the same utterance said something else.
  var revisesEarlier: Bool
}

enum BookEvent: Equatable {
  case created(String)
  case confirmed(String)
  case merged(from: String, into: String)
  case forgotten(String)
  case renamed(String)
  case ownerChanged(String?, Double)
}

struct SpeakerConfig {
  /// Below this much speech a segment is never identified (`tooShort`). Thresholds below are for
  /// language-compensated embeddings (`LanguageMeans`), set on ASCEND with tools/speaker-probe.
  var minDecideSeconds = 0.6
  /// Speech needed before a segment may create or move a speaker.
  var minLearnSeconds = 1.5
  /// Match threshold for long segments, and the extra needed for short ones.
  var matchBase: Float = 0.36
  var matchShortExtra: Float = 0.08
  var shortSeconds = 2.0
  /// The best must beat the runner-up by this much.
  var margin: Float = 0.08
  /// Below this similarity to everyone, a segment is a new voice.
  var newVoiceThreshold: Float = 0.26
  /// `likelySpeakerId` on an unknown segment needs this much more than a match.
  var likelyExtra: Float = 0.1
  var windowMatchThreshold: Float = 0.5
  var windowSeconds = 2.0
  var confidentSpan: Float = 0.2
  var confidentSeconds = 2.0
  var learnConfidence = 0.6
  /// Centroids remember about this many seconds of speech; older speech fades.
  var memorySeconds = 120.0
  var languageCentroidSeconds = 4.0
  var confirmSeconds = 8.0
  var confirmSegments = 2
  var newVoiceConfidence = 0.5
  var mergeThreshold: Float = 0.6
  var mergeMinSeconds = 3.0
  var maxProvisional = 6
  var provisionalLifetimeMs = 14 * 24 * 3600 * 1000.0
  var minSnrDb = 6.0
  /// Owner inference.
  var ownerMinEvidenceSeconds = 10.0
  var ownerEvidenceScaleSeconds = 30.0
  var ownerMinConfidence = 0.3
  /// `isOwner` on a segment needs the owner known this surely (and the segment matched to the owner's voice).
  var ownerAssertConfidence = 0.8

  func matchThreshold(_ seconds: Double) -> Float {
    seconds >= shortSeconds ? matchBase : matchBase + matchShortExtra
  }
}

struct LanguageMeans: Codable, Equatable {
  var en: [Float]
  var zh: [Float]

  func compensate(_ embedding: [Float], language: SpokenLanguage?) -> [Float] {
    let mean: [Float]
    switch language {
    case .en: mean = en
    case .zh: mean = zh
    case nil: mean = zip(en, zh).map { ($0 + $1) / 2 }
    }
    return Vector.normalized(zip(embedding, mean).map { $0 - $1 })
  }
}

struct Centroid: Codable, Equatable {
  var mean: [Float]
  var seconds: Double
}

enum VoiceStatus: String, Codable {
  case provisional
  case confirmed
}

enum OwnerOrigin: String, Codable {
  case none
  case auto
  case user
}

struct Speaker: Codable, Equatable {
  var id: String
  var number: Int?
  var name: String?
  var status: VoiceStatus = .provisional
  var all: Centroid
  var byLanguage: [String: Centroid] = [:]
  /// Speech the centroid rests on (clean, confidently matched).
  var cleanSeconds: Double
  var cleanSegments: Int
  /// All speech attributed, by language ("en", "zh", "?").
  var heardSeconds: [String: Double] = [:]
  var englishWithBudsSeconds = 0.0
  var sessionCount = 0
  var lastSession: String?
  var firstHeardMs: Double
  var lastHeardMs: Double
  var ownerSource: OwnerOrigin = .none
  /// The owner said "none of these is me" while this speaker was inferred as the owner.
  var notOwner = false

  init(id: String, embedding: [Float], seconds: Double, language: SpokenLanguage?, nowMs: Double) {
    self.id = id
    all = Centroid(mean: embedding, seconds: seconds)
    if let language { byLanguage[language.rawValue] = Centroid(mean: embedding, seconds: seconds) }
    cleanSeconds = seconds
    cleanSegments = 1
    firstHeardMs = nowMs
    lastHeardMs = nowMs
  }

  var englishShare: Double {
    let en = heardSeconds["en"] ?? 0
    let zh = heardSeconds["zh"] ?? 0
    return en + zh > 0 ? en / (en + zh) : 0
  }

  /// English heard from this speaker, AirPods-in speech counted fully and the rest at half.
  var ownerEvidence: Double {
    let en = heardSeconds["en"] ?? 0
    return englishWithBudsSeconds + 0.5 * max(0, en - englishWithBudsSeconds)
  }

  mutating func record(seconds: Double, language: SpokenLanguage?, budsInEar: Bool, session: String?, nowMs: Double) {
    heardSeconds[language?.rawValue ?? "?", default: 0] += seconds
    if budsInEar, language == .en { englishWithBudsSeconds += seconds }
    if let session, session != lastSession {
      sessionCount += 1
      lastSession = session
    }
    lastHeardMs = nowMs
  }

  /// Moves the centroids toward `embedding` by its share of the remembered speech.
  mutating func absorb(_ embedding: [Float], seconds: Double, language: SpokenLanguage?, memorySeconds: Double) {
    func step(_ c: inout Centroid) {
      let weight = Float(seconds / (min(c.seconds, memorySeconds) + seconds))
      c.mean = Vector.blend(c.mean, embedding, weight)
      c.seconds += seconds
    }
    step(&all)
    if let language {
      if byLanguage[language.rawValue] == nil {
        byLanguage[language.rawValue] = Centroid(mean: embedding, seconds: seconds)
      } else {
        step(&byLanguage[language.rawValue]!)
      }
    }
    cleanSeconds += seconds
    cleanSegments += 1
  }

  mutating func combine(with other: Speaker) {
    func mix(_ a: Centroid, _ b: Centroid) -> Centroid {
      let t = Float(b.seconds / max(a.seconds + b.seconds, 1e-6))
      return Centroid(mean: Vector.blend(a.mean, b.mean, t), seconds: a.seconds + b.seconds)
    }
    all = mix(all, other.all)
    for (key, centroid) in other.byLanguage {
      byLanguage[key] = byLanguage[key].map { mix($0, centroid) } ?? centroid
    }
    cleanSeconds += other.cleanSeconds
    cleanSegments += other.cleanSegments
    for (key, value) in other.heardSeconds { heardSeconds[key, default: 0] += value }
    englishWithBudsSeconds += other.englishWithBudsSeconds
    sessionCount = max(sessionCount, other.sessionCount)
    firstHeardMs = min(firstHeardMs, other.firstHeardMs)
    lastHeardMs = max(lastHeardMs, other.lastHeardMs)
    if name == nil { name = other.name }
    if number == nil { number = other.number }
    if other.ownerSource == .user { ownerSource = .user }
  }
}

/// Everything the book persists. Voiceprints are the centroid vectors: numbers only, no audio.
struct SpeakerBookState: Codable, Equatable {
  var version = 1
  var speakers: [Speaker] = []
  var nextId = 1
  var nextNumber = 1
  var sessions = 0
  var currentSession: String?
  var ownerId: String?
  var ownerConfidence = 0.0
}
