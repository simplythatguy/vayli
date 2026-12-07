import CoreMotion

/// Head-tracking motion from AirPods that support it (AirPods 4, Pro, Max, 3rd generation):
/// motion arrives only while a bud is worn, and `sensorLocation` names the ear of the bud
/// supplying it. That proves "at least one bud is in" and which ear; it does not give the count
/// (with two in, motion comes from one of them). Runs only when Motion access is already granted,
/// so it never prompts on its own. Callbacks run on `queue`.
final class HeadphoneMotionObserver: NSObject, CMHeadphoneMotionManagerDelegate {
  enum Side: Equatable { case left, right }

  struct Reading: Equatable {
    var isActive = false
    var side: Side?
  }

  var onChange: ((Reading) -> Void)?
  private(set) var reading = Reading()
  private let manager = CMHeadphoneMotionManager()
  private let operations = OperationQueue()
  private let queue: DispatchQueue
  private var running = false

  init(queue: DispatchQueue) {
    self.queue = queue
    operations.underlyingQueue = queue
    operations.maxConcurrentOperationCount = 1
    super.init()
    manager.delegate = self
  }

  static var isAuthorized: Bool {
    CMHeadphoneMotionManager.authorizationStatus() == .authorized
  }

  /// Starting motion updates shows the system prompt when access is undetermined.
  static func requestAccess(_ completion: @escaping (Bool) -> Void) {
    switch CMHeadphoneMotionManager.authorizationStatus() {
    case .authorized: return completion(true)
    case .denied, .restricted: return completion(false)
    default: break
    }
    let probe = CMHeadphoneMotionManager()
    probe.startDeviceMotionUpdates(to: OperationQueue()) { _, _ in }
    pollAuthorization(attempt: 0) { granted in
      probe.stopDeviceMotionUpdates()
      completion(granted)
    }
  }

  /// The prompt has no callback; check the decision every 0.5 s for up to a minute.
  private static func pollAuthorization(attempt: Int, _ completion: @escaping (Bool) -> Void) {
    let status = CMHeadphoneMotionManager.authorizationStatus()
    if status == .authorized { return completion(true) }
    if status == .denied || status == .restricted || attempt >= 120 { return completion(false) }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { pollAuthorization(attempt: attempt + 1, completion) }
  }

  func start() {
    guard !running, Self.isAuthorized, manager.isDeviceMotionAvailable else { return }
    running = true
    manager.startDeviceMotionUpdates(to: operations) { [weak self] motion, _ in
      guard let self, let motion else { return }
      let side: Side?
      switch motion.sensorLocation {
      case .headphoneLeft: side = .left
      case .headphoneRight: side = .right
      default: side = nil
      }
      self.update(Reading(isActive: true, side: side))
    }
  }

  func stop() {
    guard running else { return }
    running = false
    manager.stopDeviceMotionUpdates()
    update(Reading())
  }

  func headphoneMotionManagerDidConnect(_ manager: CMHeadphoneMotionManager) {
    queue.async { self.update(Reading(isActive: true, side: self.reading.side)) }
  }

  func headphoneMotionManagerDidDisconnect(_ manager: CMHeadphoneMotionManager) {
    queue.async { self.update(Reading()) }
  }

  private func update(_ next: Reading) {
    guard next != reading else { return }
    reading = next
    onChange?(next)
  }
}
