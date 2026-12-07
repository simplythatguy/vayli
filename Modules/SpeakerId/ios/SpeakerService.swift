import Darwin
import Foundation

/// The one speaker worker in the process. Everything runs on its own serial utility queue, never on
/// the audio thread, the engine's queue or the main thread.
///
/// Input, in-process (no audio through JavaScript):
/// - `TingSpeakerSegment` notifications from the live engine (keys in `SegmentNote`): 16 kHz mono
///   Int16 PCM of one voiced segment with its time range and hints.
/// - `TingLiveSessionActive` (`active: Bool`), which the engine already posts: a session begins; the
///   model is loaded then, before anyone speaks.
/// Output:
/// - `TingSpeakerDecision` notifications for the engine (keys in `DecisionNote`), on this queue.
/// - Decisions and changes to the JS listeners.
final class SpeakerService {
  static let shared = SpeakerService()

  static let segmentNotice = Notification.Name("TingSpeakerSegment")
  static let decisionNotice = Notification.Name("TingSpeakerDecision")
  static let sessionNotice = Notification.Name("TingLiveSessionActive")
  /// Segments waiting beyond this are dropped oldest-first (early ones before final ones).
  static let maxPending = 12

  let queue = DispatchQueue(label: "ting.speakerid", qos: .utility)
  var onDecision: ((Decision) -> Void)?
  var onEvents: (([BookEvent]) -> Void)?

  private var analyzer: SegmentAnalyzer?
  private var book = SpeakerBook()
  private var store: SpeakerStore?
  private var loadError: String?
  private var modelBytes: Int64 = 0
  private var footprintBefore = 0.0
  private var footprintAfter = 0.0
  private var preparedAt: UInt64 = 0
  private var segments = 0
  private var dropped = 0
  private var cpuNanos: UInt64 = 0
  private var saveScheduled = false

  private let publishLock = NSLock()
  private var publishedState = SpeakerBookState()
  private var publishedStats = SpeakerStatsSnapshot(
    isAvailable: true, unavailableReason: nil, isModelLoaded: false, modelLoadMs: 0, modelBytes: 0, embeddings: 0,
    embedMsP50: 0, embedMsP95: 0, segments: 0, segmentsDropped: 0, workerCpuMs: 0, uptimeMs: 0, footprintMb: 0,
    footprintBeforeLoadMb: 0, footprintAfterLoadMb: 0)
  private let pendingLock = NSLock()
  private var pending: [(Segment)] = []
  private var observers: [NSObjectProtocol] = []

  struct Segment {
    var samples: [Float]
    var startMs: Double
    var endMs: Double
    var hints: SegmentContext
    var reply: ((Decision) -> Void)?
  }

  private init() {
    let center = NotificationCenter.default
    observers.append(center.addObserver(forName: Self.segmentNotice, object: nil, queue: nil) { [weak self] note in
      guard let self, let segment = SegmentNote.parse(note.userInfo) else { return }
      self.enqueue(segment)
    })
    observers.append(center.addObserver(forName: Self.sessionNotice, object: nil, queue: nil) { [weak self] note in
      guard let self, note.userInfo?["active"] as? Bool == true else { return }
      self.queue.async { self.beginSessionNow() }
    })
  }

  // MARK: API (any thread)

  func prepare(_ done: @escaping (SpeakerStatsSnapshot) -> Void) {
    queue.async {
      self.loadIfNeeded()
      self.publish()
      done(self.snapshot())
    }
  }

  func beginSession() {
    queue.async { self.beginSessionNow() }
  }

  func enqueue(_ segment: Segment) {
    pendingLock.lock()
    pending.append(segment)
    if pending.count > Self.maxPending {
      let victim = pending.firstIndex { !$0.hints.isFinal } ?? 0
      let removed = pending.remove(at: victim)
      dropped += 1
      pendingLock.unlock()
      removed.reply?(Self.unknown(removed, reason: .ambiguous))
    } else {
      pendingLock.unlock()
    }
    queue.async { self.drainOne() }
  }

  /// The latest published state, readable from the main thread without waiting for the worker.
  func published() -> (speakers: [Speaker], ownerId: String?, ownerConfidence: Double, stats: SpeakerStatsSnapshot) {
    publishLock.lock()
    defer { publishLock.unlock() }
    return (publishedState.speakers, publishedState.ownerId, publishedState.ownerConfidence, publishedStats)
  }

  func setOwner(_ id: String?) { mutate { $0.setOwner(id) } }
  func rename(_ id: String, _ name: String?) { mutate { $0.rename(id, to: name) } }
  func merge(_ from: String, into: String) { mutate { $0.merge(from: from, into: into) } }
  func forget(_ id: String) { mutate { $0.forget(id) } }

  func forgetAll(_ done: @escaping () -> Void) {
    queue.async {
      self.loadIfNeeded()
      let events = self.book.forgetAll()
      self.book.languageMeans = Self.languageMeans()
      self.store?.delete()
      self.publish()
      self.onEvents?(events)
      done()
    }
  }

  // MARK: Worker (queue)

  private func mutate(_ change: @escaping (inout SpeakerBook) -> [BookEvent]) {
    queue.async {
      self.loadIfNeeded()
      let events = change(&self.book)
      self.publish()
      if !events.isEmpty {
        self.scheduleSave()
        self.onEvents?(events)
      }
    }
  }

  private func beginSessionNow() {
    loadIfNeeded()
    let events = book.beginSession(id: UUID().uuidString, nowMs: Date().timeIntervalSince1970 * 1000)
    scheduleSave()
    publish()
    if !events.isEmpty { onEvents?(events) }
  }

  private func publish() {
    let stats = snapshot()
    publishLock.lock()
    publishedState = book.state
    publishedStats = stats
    publishLock.unlock()
  }

  private func drainOne() {
    pendingLock.lock()
    guard !pending.isEmpty else {
      pendingLock.unlock()
      return
    }
    let segment = pending.removeFirst()
    pendingLock.unlock()
    let cpuStart = clock_gettime_nsec_np(CLOCK_THREAD_CPUTIME_ID)
    defer { cpuNanos += clock_gettime_nsec_np(CLOCK_THREAD_CPUTIME_ID) - cpuStart }
    loadIfNeeded()
    guard let analyzer else {
      segment.reply?(Self.unknown(segment, reason: .ambiguous))
      return
    }
    segments += 1
    let observation: Observation
    do {
      observation = try analyzer.observe(segment.samples[...], startMs: segment.startMs, endMs: segment.endMs, hints: segment.hints)
    } catch {
      segment.reply?(Self.unknown(segment, reason: .ambiguous))
      return
    }
    let (decision, events) = book.observe(observation, nowMs: Date().timeIntervalSince1970 * 1000)
    if segment.hints.isFinal { scheduleSave() }
    publish()
    NotificationCenter.default.post(name: Self.decisionNotice, object: nil, userInfo: DecisionNote.userInfo(decision, ownerId: book.state.ownerId, ownerConfidence: book.state.ownerConfidence))
    segment.reply?(decision)
    onDecision?(decision)
    if !events.isEmpty { onEvents?(events) }
  }

  private func loadIfNeeded() {
    guard analyzer == nil, loadError == nil else { return }
    preparedAt = DispatchTime.now().uptimeNanoseconds
    do {
      let directory = try SpeakerStore.directory()
      let store = SpeakerStore(url: directory.appendingPathComponent("voices.json"))
      self.store = store
      if let saved = store.load() { book = SpeakerBook(state: saved) }
    } catch {
      // Without a place to keep voices, identity still works for this run.
    }
    book.languageMeans = Self.languageMeans()
    guard let url = Self.modelURL() else {
      loadError = "speaker model missing from the app bundle"
      return
    }
    modelBytes = Self.size(of: url)
    footprintBefore = Self.footprintMb()
    do {
      analyzer = SegmentAnalyzer(embedder: try Embedder(compiledModelURL: url))
    } catch {
      loadError = "speaker model failed to load: \(error.localizedDescription)"
    }
    footprintAfter = Self.footprintMb()
  }

  private func scheduleSave() {
    guard !saveScheduled, let store else { return }
    saveScheduled = true
    queue.asyncAfter(deadline: .now() + 2) {
      self.saveScheduled = false
      store.save(self.book.state)
    }
  }

  private func snapshot() -> SpeakerStatsSnapshot {
    let times = (analyzer?.embedMs ?? []).sorted()
    return SpeakerStatsSnapshot(
      isAvailable: loadError == nil,
      unavailableReason: loadError,
      isModelLoaded: analyzer != nil,
      modelLoadMs: analyzer?.embedder.loadMs ?? 0,
      modelBytes: Double(modelBytes),
      embeddings: Double(analyzer?.embeddings ?? 0),
      embedMsP50: times.isEmpty ? 0 : times[times.count / 2],
      embedMsP95: times.isEmpty ? 0 : times[min(times.count - 1, times.count * 95 / 100)],
      segments: Double(segments),
      segmentsDropped: Double(droppedCount()),
      workerCpuMs: Double(cpuNanos) / 1e6,
      uptimeMs: preparedAt == 0 ? 0 : Double(DispatchTime.now().uptimeNanoseconds - preparedAt) / 1e6,
      footprintMb: Self.footprintMb(),
      footprintBeforeLoadMb: footprintBefore,
      footprintAfterLoadMb: footprintAfter)
  }

  private func droppedCount() -> Int {
    pendingLock.lock()
    defer { pendingLock.unlock() }
    return dropped
  }

  private static func unknown(_ s: Segment, reason: DecisionReason) -> Decision {
    Decision(segmentId: 0, utteranceId: s.hints.utteranceId, startMs: s.startMs, endMs: s.endMs, speakerId: nil,
             likelySpeakerId: nil, status: .unknown, reason: reason, confidence: 0, isOwner: false, ownerProbability: 0,
             speechSeconds: 0, isFinal: s.hints.isFinal, revisesEarlier: false)
  }

  // MARK: Helpers

  static func modelURL() -> URL? {
    let name = "SpeakerEmbedding"
    #if SWIFT_PACKAGE
    if let url = Bundle.module.url(forResource: name, withExtension: "mlmodelc") { return url }
    #endif
    for bundle in [Bundle.main, Bundle(for: SpeakerService.self)] + Bundle.allBundles {
      if let url = bundle.url(forResource: name, withExtension: "mlmodelc") { return url }
    }
    return nil
  }

  static func languageMeans() -> LanguageMeans? {
    var url: URL?
    #if SWIFT_PACKAGE
    url = Bundle.module.url(forResource: "LanguageMeans", withExtension: "json")
    #endif
    url = url ?? Bundle.main.url(forResource: "LanguageMeans", withExtension: "json")
    guard let url, let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(LanguageMeans.self, from: data)
  }

  private static func size(of url: URL) -> Int64 {
    guard let files = FileManager.default.enumerator(at: url, includingPropertiesForKeys: [.fileSizeKey]) else { return 0 }
    var total: Int64 = 0
    for case let file as URL in files {
      total += Int64((try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0)
    }
    return total
  }

  static func footprintMb() -> Double {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
    let result = withUnsafeMutablePointer(to: &info) {
      $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
        task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
      }
    }
    return result == KERN_SUCCESS ? Double(info.phys_footprint) / 1_048_576 : 0
  }
}

struct SpeakerStatsSnapshot {
  var isAvailable: Bool
  var unavailableReason: String?
  var isModelLoaded: Bool
  var modelLoadMs: Double
  var modelBytes: Double
  var embeddings: Double
  var embedMsP50: Double
  var embedMsP95: Double
  var segments: Double
  var segmentsDropped: Double
  var workerCpuMs: Double
  var uptimeMs: Double
  var footprintMb: Double
  var footprintBeforeLoadMb: Double
  var footprintAfterLoadMb: Double
}

/// `TingSpeakerSegment` userInfo, posted by the live engine from its own queue (never the audio thread).
enum SegmentNote {
  /// Data: Int16 little-endian mono PCM at 16 kHz.
  static let pcm = "pcm"
  /// Double, the engine's monotonic milliseconds.
  static let startMs = "startMs"
  static let endMs = "endMs"
  /// String?
  static let utteranceId = "utteranceId"
  /// String?: "en" or "zh".
  static let language = "language"
  /// Bool: false for the early call (first 1.5 s while the person still talks).
  static let isFinal = "isFinal"
  /// Bool
  static let overlap = "overlap"
  /// Bool
  static let budsInEar = "budsInEar"

  static func parse(_ info: [AnyHashable: Any]?) -> SpeakerService.Segment? {
    guard let info, let data = info[pcm] as? Data,
          let start = info[startMs] as? Double, let end = info[endMs] as? Double else { return nil }
    let samples: [Float] = data.withUnsafeBytes { raw in
      raw.bindMemory(to: Int16.self).map { Float(Int16(littleEndian: $0)) / 32768 }
    }
    let hints = SegmentContext(
      utteranceId: info[utteranceId] as? String,
      language: (info[language] as? String).flatMap(SpokenLanguage.init(rawValue:)),
      isFinal: info[isFinal] as? Bool ?? true,
      overlap: info[overlap] as? Bool ?? false,
      budsInEar: info[budsInEar] as? Bool ?? false)
    return SpeakerService.Segment(samples: samples, startMs: start, endMs: end, hints: hints, reply: nil)
  }
}

/// `TingSpeakerDecision` userInfo, posted on the speaker queue after every segment.
enum DecisionNote {
  /// Keys: startMs, endMs (Double); utteranceId, speakerId, likelySpeakerId, ownerId (String, when
  /// known); status, reason (String); confidence, ownerProbability, ownerConfidence, speechSeconds
  /// (Double); isOwner, isFinal, revisesEarlier (Bool).
  static func userInfo(_ d: Decision, ownerId: String?, ownerConfidence: Double) -> [AnyHashable: Any] {
    var info: [AnyHashable: Any] = [
      "ownerConfidence": ownerConfidence,
      "startMs": d.startMs, "endMs": d.endMs, "status": d.status.rawValue, "reason": d.reason.rawValue,
      "confidence": d.confidence, "isOwner": d.isOwner, "ownerProbability": d.ownerProbability,
      "speechSeconds": d.speechSeconds, "isFinal": d.isFinal, "revisesEarlier": d.revisesEarlier,
    ]
    if let u = d.utteranceId { info["utteranceId"] = u }
    if let s = d.speakerId { info["speakerId"] = s }
    if let s = d.likelySpeakerId { info["likelySpeakerId"] = s }
    if let s = ownerId { info["ownerId"] = s }
    return info
  }
}
