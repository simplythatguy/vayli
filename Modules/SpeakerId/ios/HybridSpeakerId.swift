import Foundation
import NitroModules

/// JS entry point. Every instance talks to the one `SpeakerService`; work runs on its queue and the
/// synchronous getters read its last published state, so the main thread never waits for a model run.
final class HybridSpeakerId: HybridSpeakerIdSpec {
  private let service = SpeakerService.shared
  private static let decisions = SpeakerListenerSet<SpeakerDecision>()
  private static let changes = SpeakerListenerSet<SpeakerChange>()
  private static var wired = false
  private static let wiring = NSLock()

  override init() throws {
    try super.init()
    Self.wiring.lock()
    if !Self.wired {
      Self.wired = true
      service.onDecision = { Self.decisions.emit(Self.convert($0)) }
      service.onEvents = { events in
        let owner = SpeakerService.shared.published()
        for event in events { Self.changes.emit(Self.convert(event, ownerConfidence: owner.ownerConfidence)) }
      }
    }
    Self.wiring.unlock()
  }

  var isAvailable: Bool {
    service.published().stats.isAvailable
  }

  func prepare() throws -> any Promise<SpeakerIdStats> {
    let promise = Promise___SpeakerId__SpeakerIdStats.pending()
    service.prepare { promise.resolve(result: Self.convert($0)) }
    return promise
  }

  func beginSession() throws {
    service.beginSession()
  }

  func addSegment(pcm: ArrayBuffer, startMs: Double, endMs: Double, hints: SegmentHints) throws -> any Promise<SpeakerDecision> {
    let data = pcm.toData(copyIfNeeded: true)
    let samples: [Float] = data.withUnsafeBytes { raw in
      raw.bindMemory(to: Int16.self).map { Float(Int16(littleEndian: $0)) / 32768 }
    }
    return submit(samples: samples, startMs: startMs, endMs: endMs, hints: hints)
  }

  func addSegmentFromFile(path: String, fromMs: Double, toMs: Double, hints: SegmentHints) throws -> any Promise<SpeakerDecision> {
    let all = try WavFile.read(path)
    let from = max(0, min(all.count, Int(fromMs * 16)))
    let to = toMs > fromMs ? max(from, min(all.count, Int(toMs * 16))) : all.count
    return submit(samples: Array(all[from..<to]), startMs: fromMs, endMs: Double(to) / 16, hints: hints)
  }

  private func submit(samples: [Float], startMs: Double, endMs: Double, hints: SegmentHints) -> any Promise<SpeakerDecision> {
    let promise = Promise___SpeakerId__SpeakerDecision.pending()
    let context = SegmentContext(
      utteranceId: hints.utteranceId,
      language: hints.language.map { $0 == .en ? SpokenLanguage.en : SpokenLanguage.zh },
      isFinal: hints.isFinal, overlap: hints.overlap, budsInEar: hints.budsInEar)
    service.enqueue(SpeakerService.Segment(samples: samples, startMs: startMs, endMs: endMs, hints: context) {
      promise.resolve(result: Self.convert($0))
    })
    return promise
  }

  func getSpeakers() throws -> [SpeakerInfo] {
    let state = service.published()
    return state.speakers.map { s in
      let isOwner = s.id == state.ownerId
      return SpeakerInfo(
        id: s.id, number: s.number.map(Double.init), name: s.name,
        status: s.status == .confirmed ? .confirmed : .provisional,
        isOwner: isOwner, ownerConfidence: isOwner ? state.ownerConfidence : 0,
        ownerSource: s.ownerSource == .user ? .user : s.ownerSource == .auto ? .auto : OwnerSource.none,
        englishSeconds: s.heardSeconds["en"] ?? 0, chineseSeconds: s.heardSeconds["zh"] ?? 0,
        totalSeconds: s.heardSeconds.values.reduce(0, +),
        firstHeardAt: s.firstHeardMs, lastHeardAt: s.lastHeardMs)
    }
  }

  func setOwner(speakerId: String?) throws { service.setOwner(speakerId) }
  func rename(speakerId: String, name: String?) throws { service.rename(speakerId, name) }
  func merge(fromId: String, intoId: String) throws { service.merge(fromId, into: intoId) }
  func forget(speakerId: String) throws { service.forget(speakerId) }

  func forgetAll() throws -> any Promise<Void> {
    let promise = Promise_void.pending()
    service.forgetAll { promise.resolve() }
    return promise
  }

  func getStats() throws -> SpeakerIdStats {
    Self.convert(service.published().stats)
  }

  func addOnDecisionListener(listener: any Callback<(SpeakerDecision), Void>) throws -> SpeakerSubscription {
    Self.decisions.add(listener)
  }

  func addOnChangeListener(listener: any Callback<(SpeakerChange), Void>) throws -> SpeakerSubscription {
    Self.changes.add(listener)
  }

  // MARK: Conversion

  private static func convert(_ d: Decision) -> SpeakerDecision {
    SpeakerDecision(
      segmentId: Double(d.segmentId), utteranceId: d.utteranceId, startMs: d.startMs, endMs: d.endMs,
      speakerId: d.speakerId, likelySpeakerId: d.likelySpeakerId,
      status: SpeakerDecisionStatus(fromString: d.status.rawValue) ?? .unknown,
      reason: SpeakerDecisionReason(fromString: d.reason.rawValue) ?? .ambiguous,
      confidence: d.confidence, isOwner: d.isOwner, ownerProbability: d.ownerProbability,
      speechSeconds: d.speechSeconds, isFinal: d.isFinal, revisesEarlier: d.revisesEarlier,
      decidedAtMs: ProcessInfo.processInfo.systemUptime * 1000)
  }

  private static func convert(_ e: BookEvent, ownerConfidence: Double) -> SpeakerChange {
    let now = ProcessInfo.processInfo.systemUptime * 1000
    switch e {
    case let .created(id): return SpeakerChange(kind: .created, speakerId: id, intoId: nil, ownerConfidence: 0, timestampMs: now)
    case let .confirmed(id): return SpeakerChange(kind: .confirmed, speakerId: id, intoId: nil, ownerConfidence: 0, timestampMs: now)
    case let .merged(from, into): return SpeakerChange(kind: .merged, speakerId: from, intoId: into, ownerConfidence: 0, timestampMs: now)
    case let .forgotten(id): return SpeakerChange(kind: .forgotten, speakerId: id, intoId: nil, ownerConfidence: 0, timestampMs: now)
    case let .renamed(id): return SpeakerChange(kind: .renamed, speakerId: id, intoId: nil, ownerConfidence: 0, timestampMs: now)
    case let .ownerChanged(id, confidence): return SpeakerChange(kind: .ownerchanged, speakerId: id, intoId: nil, ownerConfidence: confidence, timestampMs: now)
    }
  }

  private static func convert(_ s: SpeakerStatsSnapshot) -> SpeakerIdStats {
    SpeakerIdStats(
      isAvailable: s.isAvailable, unavailableReason: s.unavailableReason, isModelLoaded: s.isModelLoaded,
      modelLoadMs: s.modelLoadMs, modelBytes: s.modelBytes, embeddings: s.embeddings, embedMsP50: s.embedMsP50,
      embedMsP95: s.embedMsP95, segments: s.segments, segmentsDropped: s.segmentsDropped, workerCpuMs: s.workerCpuMs,
      uptimeMs: s.uptimeMs, footprintMb: s.footprintMb, footprintBeforeLoadMb: s.footprintBeforeLoadMb,
      footprintAfterLoadMb: s.footprintAfterLoadMb)
  }
}

/// Additive JS listeners for one event type; emits on the JS thread without waiting.
final class SpeakerListenerSet<Event> {
  private let lock = NSLock()
  private var listeners: [Int: any Callback<Event, Void>] = [:]
  private var nextId = 0

  func add(_ listener: any Callback<Event, Void>) -> SpeakerSubscription {
    lock.lock()
    nextId += 1
    let id = nextId
    listeners[id] = listener
    lock.unlock()
    return SpeakerSubscription(remove: Callback_void { [weak self] in self?.remove(id) })
  }

  func emit(_ event: Event) {
    lock.lock()
    let snapshot = Array(listeners.values)
    lock.unlock()
    for listener in snapshot { listener.callAndForget(event) }
  }

  private func remove(_ id: Int) {
    lock.lock()
    listeners[id] = nil
    lock.unlock()
  }
}

/// 16-bit PCM mono WAV at 16 kHz, as samples in [-1, 1].
enum WavFile {
  static func read(_ path: String) throws -> [Float] {
    let data = try Data(contentsOf: URL(fileURLWithPath: path))
    var offset = 12
    var rate = 0, channels = 0, bits = 0
    while offset + 8 <= data.count {
      let id = String(data: data[offset..<(offset + 4)], encoding: .ascii)
      let size = Int(data[offset + 4]) | Int(data[offset + 5]) << 8 | Int(data[offset + 6]) << 16 | Int(data[offset + 7]) << 24
      let body = offset + 8
      if id == "fmt " {
        channels = Int(data[body + 2]) | Int(data[body + 3]) << 8
        rate = Int(data[body + 4]) | Int(data[body + 5]) << 8 | Int(data[body + 6]) << 16
        bits = Int(data[body + 14]) | Int(data[body + 15]) << 8
      } else if id == "data" {
        guard rate == 16_000, channels == 1, bits == 16 else {
          throw RuntimeError("Expected a 16 kHz mono 16-bit WAV, got \(rate) Hz, \(channels) channels, \(bits) bits")
        }
        let end = min(data.count, body + size)
        return data[body..<end].withUnsafeBytes { raw in
          raw.bindMemory(to: Int16.self).map { Float(Int16(littleEndian: $0)) / 32768 }
        }
      }
      offset = body + size + (size & 1)
    }
    throw RuntimeError("No audio in \(path)")
  }
}
