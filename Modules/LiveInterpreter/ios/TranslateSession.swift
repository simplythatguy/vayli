import Foundation

/// One Live Translate WebSocket session for one target language.
///
/// Owns reconnection: on an unexpected close it reconnects with backoff, resuming the server
/// session with the latest resumption handle, and holds the audio captured meanwhile (up to
/// `maxPendingMessages`) to send in order once the new connection is set up. On `goAway` it
/// opens the replacement connection first and switches when it is ready, so no audio is lost.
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
  var onEvent: ((ServerEvent, Double) -> Void)?

  private let apiKey: String
  private let queue: DispatchQueue
  private let maxPendingMessages: Int
  private var urlSession: URLSession!
  private var active: URLSessionWebSocketTask?
  private var standby: URLSessionWebSocketTask?
  private var readyTasks: Set<Int> = []
  private var pending: [String] = []
  private var resumptionHandle: String?
  private var attempt = 0
  private var stopped = false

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

  /// Sends now when set up, otherwise keeps the message for the next connection.
  func send(_ message: String) {
    guard let task = active, readyTasks.contains(task.taskIdentifier) else {
      pending.append(message)
      if pending.count > maxPendingMessages { pending.removeFirst(pending.count - maxPendingMessages) }
      return
    }
    task.send(.string(message)) { _ in }
  }

  func close() {
    stopped = true
    for task in [active, standby].compactMap({ $0 }) {
      task.cancel(with: .normalClosure, reason: nil)
    }
    active = nil
    standby = nil
    pending.removeAll()
    urlSession.invalidateAndCancel()
  }

  private func openTask() -> URLSessionWebSocketTask? {
    guard let url = LiveProtocol.url(apiKey: apiKey) else {
      onStatus?(.failed(.keyRejected))
      return nil
    }
    let task = urlSession.webSocketTask(with: url)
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
      if task === standby {
        active?.cancel(with: .goingAway, reason: nil)
        active = task
        standby = nil
      }
      if task === active { flushPending(on: task) }
      onStatus?(.ready)
    case .resumption(let handle, let resumable):
      if resumable, let handle { resumptionHandle = handle }
    case .goAway:
      if standby == nil { standby = openTask() }
    default:
      // Audio from a connection being replaced still plays; it covers the switch-over.
      onEvent?(event, receivedMs)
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
    ended(webSocketTask, because: CloseReason.classify(code: closeCode.rawValue, reason: text))
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard let socket = task as? URLSessionWebSocketTask else { return }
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
    if task === standby {
      standby = nil
      return
    }
    guard task === active else { return }
    active = nil
    switch reason {
    case .keyRejected, .server(_, false):
      stopped = true
      onStatus?(.failed(reason))
    case .network, .server(_, true):
      if standby != nil {
        active = standby
        standby = nil
        return
      }
      onStatus?(.reconnecting)
      let delay = Backoff.delay(attempt: attempt, jitter: Double.random(in: 0...1))
      attempt += 1
      queue.asyncAfter(deadline: .now() + delay) { [weak self] in
        guard let self, !self.stopped, self.active == nil else { return }
        self.active = self.openTask()
      }
    }
  }
}
