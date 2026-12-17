import Foundation
import os

/// One Live Translate WebSocket session for one target language.
///
/// Owns reconnection: on an unexpected close it reconnects with backoff, resuming the server
/// session with the latest resumption handle, and holds the audio captured meanwhile (up to
/// `maxPendingMessages`) to send in order once the new connection is set up.
///
/// Rotation (`goAway`; docs/live-engine.md §1, "Connection rotation"; no real `goAway` has been seen yet):
/// - `RotationPlan` decides when to open the replacement (from a handle taken while nothing was in
///   flight, or at the deadline) and when to switch (at a 150 ms pause).
/// - At the switch, new audio goes to the replacement and the old connection is *drained*, not cut:
///   it keeps hearing silence, as when a person stops talking (measured: after `audioStreamEnd` it
///   dropped words it had heard), and keeps delivering the translation it still owes until nothing
///   owed came for `drainQuietMs` (`RotationPlan.owesOutput`: voiced audio, output text, input text
///   not in the target language) or `drainMaxMs` passed. Meanwhile the replacement's events are held
///   back and delivered after the old one's.
/// - The replacement's re-translation of what the old connection already said is dropped
///   (`RotationRepeat`); a piece that may be one waits for what follows, at most `RotationRepeatRule.holdMs`.
/// Every event carries its connection's number (1, 2, … per session) so the engine can log it.
///
/// A reconnect after a dropped connection resumes from the latest handle too, so it is filtered for the same repeat
/// (`RotationRepeat`, from when its setup completes). When the app comes back to the front (`wake`), a reconnect
/// waiting for its backoff opens at once, and a live connection must answer a ping within `wakePingMs` or is replaced
/// at once (a phone that slept can hold a socket that is already dead).
/// All callbacks run on `queue`.
final class TranslateSession: NSObject, URLSessionWebSocketDelegate {
  enum Status: Equatable {
    case connecting
    case ready
    case reconnecting
    case failed(CloseReason)
  }

  let target: String
  var onStatus: ((Status) -> Void)?
  /// An event, when it arrived (ms), and the number of the connection it came from.
  var onEvent: ((ServerEvent, Double, Int) -> Void)?

  private let apiKey: String
  private let queue: DispatchQueue
  private let maxPendingMessages: Int
  private var urlSession: URLSession!
  private var active: URLSessionWebSocketTask?
  private var standby: URLSessionWebSocketTask?
  /// The replaced connection, still delivering the translation of audio sent before the switch.
  private var draining: URLSessionWebSocketTask?
  private var drainStartedMs = 0.0
  private var drainLastEventMs = 0.0
  /// The replacement's events while the old connection drains.
  private var heldBack: [(ServerEvent, Double, Int)] = []
  /// A replacement that is set up, waiting for the speaker's next pause.
  private var waitingReplacement: URLSessionWebSocketTask?
  private var waitingSinceMs = 0.0
  private var plan = RotationPlan()
  private let log = Logger(subsystem: "com.simplythatguy.vayli", category: "session")
  /// One chunk of silence, sent to a draining connection for every chunk of audio (set by the engine).
  var silenceMessage: String?
  /// Nothing owed for this long ends a drain (the model pauses up to ~1 s inside a translation; measured on
  /// 46 probe runs, a 600 ms rule ended 6 of 183 translations early and this one 3 of 172).
  static let drainQuietMs = 1200.0
  /// A drain never lasts longer (the translation finishes 2.6 s p50, 4.8 s at most, after speech stops).
  static let drainMaxMs = 6000.0
  /// Rotations so far, and how many of the replacement's events waited for a drain.
  private(set) var rotations = 0
  private(set) var heldBackEvents = 0
  /// Connection numbers by task, the count so far, and the active connection's output text (for `RotationRepeat`).
  private var connectionNumbers: [Int: Int] = [:]
  private var connectionCount = 0
  private var recentOutput: [(ms: Double, text: String)] = []
  /// When the handle the replacement was opened from arrived, and the filter of its repeat.
  private var replacementHandleMs = -Double.infinity
  private var repeatFilter: RotationRepeat<Delivery>?
  /// An event of the active connection as the filter hands it back: when it arrived, and its connection.
  private typealias Delivery = (event: ServerEvent, receivedMs: Double, connection: Int)
  private var readyTasks: Set<Int> = []
  private var pending: [String] = []
  private var resumptionHandle: String?
  private var attempt = 0
  private var stopped = false
  /// The active connection was opened again from a handle after a drop: its repeat is filtered from its setup.
  private var filtersOnSetup = false
  /// Why the last connection ended, for the reconnect log.
  private var lastEnd = ""
  /// A live connection must answer a ping this fast when the app comes back.
  static let wakePingMs = 1500

  init(target: String, apiKey: String, queue: DispatchQueue, maxPendingMessages: Int) {
    self.target = target
    self.apiKey = apiKey
    self.queue = queue
    self.maxPendingMessages = maxPendingMessages
    super.init()
    let operations = OperationQueue()
    operations.underlyingQueue = queue
    operations.maxConcurrentOperationCount = 1
    let configuration = URLSessionConfiguration.ephemeral
    configuration.waitsForConnectivity = false
    configuration.timeoutIntervalForRequest = 10
    urlSession = URLSession(configuration: configuration, delegate: self, delegateQueue: operations)
  }

  var isReady: Bool {
    active.map { readyTasks.contains($0.taskIdentifier) } ?? false
  }

  func connect() {
    stopped = false
    onStatus?(.connecting)
    active = openTask()
  }

  /// Sends now when set up, otherwise keeps the message for the next connection. A draining
  /// connection hears silence meanwhile.
  func send(_ message: String) {
    if let draining, let silenceMessage { draining.send(.string(silenceMessage)) { _ in } }
    guard let task = active, readyTasks.contains(task.taskIdentifier) else {
      pending.append(message)
      if pending.count > maxPendingMessages { pending.removeFirst(pending.count - maxPendingMessages) }
      return
    }
    task.send(.string(message)) { _ in }
  }

  func close() {
    stopped = true
    for task in [active, standby, draining, waitingReplacement].compactMap({ $0 }) {
      task.cancel(with: .normalClosure, reason: nil)
    }
    active = nil
    standby = nil
    draining = nil
    waitingReplacement = nil
    heldBack.removeAll()
    pending.removeAll()
    repeatFilter = nil
    recentOutput.removeAll()
    urlSession.invalidateAndCancel()
  }

  private func openTask() -> URLSessionWebSocketTask? {
    guard let url = LiveProtocol.url(apiKey: apiKey) else {
      onStatus?(.failed(.keyRejected))
      return nil
    }
    let task = urlSession.webSocketTask(with: url)
    connectionCount += 1
    connectionNumbers[task.taskIdentifier] = connectionCount
    task.maximumMessageSize = 8 * 1024 * 1024
    task.resume()
    receive(on: task)
    return task
  }

  private func receive(on task: URLSessionWebSocketTask) {
    task.receive { [weak self] result in
      guard let self, !self.stopped else { return }
      guard case .success(let message) = result else { return }
      let receivedMs = MonotonicClock.nowMs()
      let data: Data
      switch message {
      case .data(let bytes): data = bytes
      case .string(let text): data = Data(text.utf8)
      @unknown default: return
      }
      for event in LiveProtocol.parse(data) { self.handle(event, from: task, receivedMs: receivedMs) }
      self.receive(on: task)
    }
  }

  private func handle(_ event: ServerEvent, from task: URLSessionWebSocketTask, receivedMs: Double) {
    switch event {
    case .setupComplete:
      readyTasks.insert(task.taskIdentifier)
      attempt = 0
      if task === active && filtersOnSetup {
        filtersOnSetup = false
        log.info("\(self.target, privacy: .public) reconnected as connection \(self.connectionNumbers[task.taskIdentifier] ?? 0) from a handle; its repeat of the old connection's words is filtered")
        startRepeatFilter(atMs: receivedMs)
      }
      if task === standby {
        standby = nil
        waitingReplacement = task
        waitingSinceMs = receivedMs
        log.info("\(self.target, privacy: .public) rotation: replacement ready")
      }
      if task === active { flushPending(on: task) }
      onStatus?(.ready)
    case .resumption(let handle, let resumable):
      // Only the connection receiving audio has the latest state to resume from.
      if resumable, let handle, task === active {
        resumptionHandle = handle
        plan.handleMs = receivedMs
      }
    case .goAway(let timeLeft):
      log.info("\(self.target, privacy: .public) goAway timeLeft \(timeLeft, privacy: .public)")
      if task === active { plan.request(atMs: receivedMs, timeLeftMs: LiveProtocol.durationMs(timeLeft)) }
    default:
      let connection = connectionNumbers[task.taskIdentifier] ?? 0
      if task === active, Self.isMeaningful(event) { plan.lastOutputMs = receivedMs }
      if task === active, case .transcript(.output, let text, _) = event {
        recentOutput.append((receivedMs, text))
        recentOutput.removeAll { receivedMs - $0.ms > 30_000 }
      }
      if task === draining {
        if RotationPlan.owesOutput(event, target: target) { drainLastEventMs = receivedMs }
        if case .transcript(.output, let text, _) = event { repeatFilter?.oldSaid(text) }
        onEvent?(event, receivedMs, connection)
      } else if draining != nil {
        heldBack.append((event, receivedMs, connection))
        heldBackEvents += 1
      } else {
        deliverFromActive(event, receivedMs: receivedMs, deliverAtMs: receivedMs, connection: connection)
      }
    }
  }

  /// Delivers an event of the active connection, without the replacement's repeat of the old one's words. The filter
  /// may hold a possible repeat back and hand it back later, in order.
  private func deliverFromActive(_ event: ServerEvent, receivedMs: Double, deliverAtMs: Double, connection: Int) {
    guard var filter = repeatFilter else {
      onEvent?(event, deliverAtMs, connection)
      return
    }
    let released = filter.deliver(event, item: (event, receivedMs, connection), receivedMs: receivedMs, atMs: deliverAtMs)
    keepFilter(filter, connection: connection)
    deliver(released, atMs: deliverAtMs)
  }

  private func deliver(_ released: [Delivery], atMs: Double) {
    for item in released { onEvent?(item.event, max(item.receivedMs, atMs), item.connection) }
  }

  /// Stores the filter, ends it when it is done, and wakes it when what it holds must be decided.
  private func keepFilter(_ filter: RotationRepeat<Delivery>, connection: Int) {
    repeatFilter = filter
    if filter.state == .done {
      repeatFilter = nil
      if filter.droppedPieces > 0 {
        log.info("\(self.target, privacy: .public) rotation: connection \(connection) repeated \(filter.droppedPieces) pieces of the old one's words; dropped with \(Int(filter.droppedVoicedMs)) ms of their voice: \(filter.droppedText, privacy: .private)")
      }
      return
    }
    guard filter.isHolding else { return }
    let waitMs = max(0, filter.deadlineMs - MonotonicClock.nowMs())
    queue.asyncAfter(deadline: .now() + .milliseconds(Int(waitMs.rounded(.up)) + 1)) { [weak self] in
      guard let self, !self.stopped, var filter = self.repeatFilter else { return }
      let nowMs = MonotonicClock.nowMs()
      let released = filter.flush(atMs: nowMs)
      self.repeatFilter = filter
      self.deliver(released, atMs: nowMs)
    }
  }

  /// From a switch, the replacement's repeat of what the old connection said since the replacement's handle is
  /// dropped. One text batch (about 1 s) before the handle is included: its words can belong to the part in flight. The
  /// replacement's own first input piece ends what can be confirmed as a replay (`RotationRepeat`). Anything a previous
  /// filter still holds is delivered first.
  private func startRepeatFilter(atMs: Double) {
    if var previous = repeatFilter { deliver(previous.flush(atMs: .infinity), atMs: atMs) }
    let said = recentOutput.filter { $0.ms >= replacementHandleMs - RotationRepeatRule.batchMs }.map(\.text)
    repeatFilter = RotationRepeat(switchedMs: atMs, oldSaid: said)
    recentOutput.removeAll()
  }

  /// Voiced translated audio or any text; the connection keeps sending silent chunks.
  static func isMeaningful(_ event: ServerEvent) -> Bool {
    switch event {
    case .audio(let pcm): return AudioLevel.voicedSpan(pcm, sampleRate: LiveProtocol.outputSampleRate) != nil
    case .transcript: return true
    default: return false
    }
  }

  /// Opens the active connection again from the latest handle (when there is one; its repeat is then filtered).
  private func reopen() {
    if resumptionHandle != nil {
      replacementHandleMs = plan.handleMs
      filtersOnSetup = true
    }
    active = openTask()
  }

  /// The app is in front again (foreground, or unlocked with Ting open). A reconnect waiting for its backoff opens now;
  /// a set-up connection must answer a ping within `wakePingMs`, else it is replaced now. A connection still being set
  /// up keeps its own timeout.
  func wake(_ why: String) {
    guard !stopped else { return }
    guard let task = active else {
      log.info("\(self.target, privacy: .public) \(why, privacy: .public): reconnecting now, not after the backoff (attempt \(self.attempt), last end \(self.lastEnd, privacy: .public))")
      attempt = 0
      return reopen()
    }
    guard readyTasks.contains(task.taskIdentifier) else { return }
    let sentMs = MonotonicClock.nowMs()
    var answered = false
    task.sendPing { [weak self] error in
      self?.queue.async {
        answered = true
        guard let self, !self.stopped, self.active === task else { return }
        if let error {
          self.replaceNow(task, because: "\(why): ping failed after \(Int(MonotonicClock.nowMs() - sentMs)) ms (\(error.localizedDescription))")
        } else {
          self.log.info("\(self.target, privacy: .public) \(why, privacy: .public): connection alive, pong in \(Int(MonotonicClock.nowMs() - sentMs)) ms")
        }
      }
    }
    queue.asyncAfter(deadline: .now() + .milliseconds(Self.wakePingMs)) { [weak self] in
      guard let self, !answered, !self.stopped, self.active === task else { return }
      self.replaceNow(task, because: "\(why): no pong in \(Self.wakePingMs) ms")
    }
  }

  /// Drops a connection that is dead without having said so and opens the next one at once.
  private func replaceNow(_ task: URLSessionWebSocketTask, because why: String) {
    lastEnd = why
    log.info("\(self.target, privacy: .public) connection \(self.connectionNumbers[task.taskIdentifier] ?? 0) replaced now: \(why, privacy: .public)")
    readyTasks.remove(task.taskIdentifier)
    active = nil
    task.cancel(with: .goingAway, reason: nil)
    attempt = 0
    onStatus?(.reconnecting)
    reopen()
  }

  static func describe(_ reason: CloseReason) -> String {
    switch reason {
    case .keyRejected: return "key rejected"
    case .network: return "network"
    case .server(let detail, let retryable): return "server \(detail)\(retryable ? "" : ", final")"
    }
  }

  /// Asks for a rotation now, exactly as a `goAway` without `timeLeft` does (debug builds force one).
  func rotateNow() {
    plan.request(atMs: MonotonicClock.nowMs(), timeLeftMs: nil)
  }

  /// The microphone's state, every chunk: opens a due replacement at an idle moment and switches a
  /// ready one at a pause. `unvoicedMs`: since the last voiced frame.
  func speech(unvoicedMs: Double) {
    let nowMs = MonotonicClock.nowMs()
    if let waitingReplacement {
      if RotationPlan.shouldSwitch(nowMs: nowMs, readyMs: waitingSinceMs, unvoicedMs: unvoicedMs) { switchOver(to: waitingReplacement) }
    } else if standby == nil, let active, readyTasks.contains(active.taskIdentifier), plan.shouldOpen(nowMs: nowMs, unvoicedMs: unvoicedMs) {
      let atDeadline = nowMs >= (plan.dueDeadlineMs ?? .infinity)
      log.info("\(self.target, privacy: .public) rotation: opening the replacement \(atDeadline ? "at the deadline" : "at an idle moment", privacy: .public)")
      plan.opened()
      replacementHandleMs = plan.handleMs
      standby = openTask()
    }
  }

  /// New audio goes to the replacement; the old connection drains (see the type doc).
  private func switchOver(to replacement: URLSessionWebSocketTask) {
    rotations += 1
    waitingReplacement = nil
    let from = active.flatMap { connectionNumbers[$0.taskIdentifier] } ?? 0
    log.info("\(self.target, privacy: .public) rotation: switched from connection \(from) to \(self.connectionNumbers[replacement.taskIdentifier] ?? 0); draining the old one")
    startRepeatFilter(atMs: MonotonicClock.nowMs())
    if let draining { finishDrain(draining) }
    plan.lastOutputMs = -.infinity
    plan.handleMs = -.infinity
    if let old = active, readyTasks.contains(old.taskIdentifier) {
      draining = old
      drainStartedMs = MonotonicClock.nowMs()
      drainLastEventMs = drainStartedMs
      scheduleDrainCheck(old)
    } else {
      active?.cancel(with: .goingAway, reason: nil)
    }
    active = replacement
  }

  private func scheduleDrainCheck(_ task: URLSessionWebSocketTask) {
    queue.asyncAfter(deadline: .now() + .milliseconds(100)) { [weak self] in
      guard let self, !self.stopped, self.draining === task else { return }
      let nowMs = MonotonicClock.nowMs()
      if nowMs - self.drainLastEventMs >= Self.drainQuietMs || nowMs - self.drainStartedMs >= Self.drainMaxMs {
        self.finishDrain(task)
      } else {
        self.scheduleDrainCheck(task)
      }
    }
  }

  /// Closes the drained connection and delivers what the replacement sent meanwhile, in order.
  private func finishDrain(_ task: URLSessionWebSocketTask) {
    guard draining === task else { return }
    draining = nil
    task.cancel(with: .normalClosure, reason: nil)
    let events = heldBack
    heldBack.removeAll()
    let nowMs = MonotonicClock.nowMs()
    log.info("\(self.target, privacy: .public) rotation: drain of connection \(self.connectionNumbers[task.taskIdentifier] ?? 0) ended after \(Int(nowMs - self.drainStartedMs)) ms (last owed event \(Int(self.drainLastEventMs - self.drainStartedMs)) ms after the switch); \(events.count) held-back events delivered")
    for (event, receivedMs, connection) in events {
      deliverFromActive(event, receivedMs: receivedMs, deliverAtMs: max(receivedMs, nowMs), connection: connection)
    }
  }

  private func flushPending(on task: URLSessionWebSocketTask) {
    let messages = pending
    pending.removeAll()
    for message in messages { task.send(.string(message)) { _ in } }
  }

  func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
    webSocketTask.send(.string(LiveProtocol.setupMessage(target: target, resumptionHandle: resumptionHandle))) { _ in }
  }

  func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask,
                  didCloseWith closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) {
    let text = reason.map { String(decoding: $0, as: UTF8.self) } ?? ""
    log.info("\(self.target, privacy: .public) closed by the server: code \(closeCode.rawValue, privacy: .public) \(text, privacy: .public)")
    ended(webSocketTask, because: CloseReason.classify(code: closeCode.rawValue, reason: text))
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard let socket = task as? URLSessionWebSocketTask else { return }
    if let error {
      let closeText = socket.closeReason.map { String(decoding: $0, as: UTF8.self) } ?? ""
      log.info("\(self.target, privacy: .public) connection ended: \(error.localizedDescription, privacy: .public) (close \(socket.closeCode.rawValue, privacy: .public) \(closeText, privacy: .public))")
    }
    if error != nil, socket.closeCode == .invalid {
      ended(socket, because: .network)
    } else if socket.closeCode != .invalid {
      let text = socket.closeReason.map { String(decoding: $0, as: UTF8.self) } ?? ""
      ended(socket, because: CloseReason.classify(code: socket.closeCode.rawValue, reason: text))
    }
  }

  private func ended(_ task: URLSessionWebSocketTask, because reason: CloseReason) {
    readyTasks.remove(task.taskIdentifier)
    if stopped { return }
    if task === draining {
      // The server closed the old connection itself: its translation is complete.
      return finishDrain(task)
    }
    if task === standby {
      standby = nil
      return
    }
    if task === waitingReplacement {
      waitingReplacement = nil
      return
    }
    guard task === active else { return }
    if let waitingReplacement {
      // The old connection closed before a pause came: the replacement takes over at once.
      active = nil
      self.waitingReplacement = nil
      rotations += 1
      active = waitingReplacement
      startRepeatFilter(atMs: MonotonicClock.nowMs())
      flushPending(on: waitingReplacement)
      return
    }
    active = nil
    switch reason {
    case .keyRejected, .server(_, false):
      stopped = true
      onStatus?(.failed(reason))
    case .network, .server(_, true):
      lastEnd = Self.describe(reason)
      if standby != nil {
        // The replacement opened from `replacementHandleMs` takes over: the same repeat as a reconnect.
        active = standby
        standby = nil
        filtersOnSetup = true
        return
      }
      onStatus?(.reconnecting)
      let delay = Backoff.delay(attempt: attempt, jitter: Double.random(in: 0...1))
      log.info("\(self.target, privacy: .public) connection \(self.connectionNumbers[task.taskIdentifier] ?? 0) ended (\(self.lastEnd, privacy: .public)); reconnecting in \(Int(delay * 1000)) ms, attempt \(self.attempt + 1)")
      attempt += 1
      queue.asyncAfter(deadline: .now() + delay) { [weak self] in
        guard let self, !self.stopped, self.active == nil else { return }
        self.reopen()
      }
    }
  }
}
