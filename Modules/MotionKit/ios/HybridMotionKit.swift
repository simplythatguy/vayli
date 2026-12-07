internal import CoreMotion
internal import NitroModules
internal import UIKit

final class HybridMotionKit: HybridMotionKitSpec {
  private var reduceMotionObserver: NSObjectProtocol?
  private let meter = FrameMeter()
  private let flat = FlatDetector()

  var blurSupported: Bool { LayerBlur.supported }
  var backdropBlurSupported: Bool { LayerBlur.backdropSupported }

  func isReduceMotionEnabled() throws -> Bool {
    UIAccessibility.isReduceMotionEnabled
  }

  func setReduceMotionListener(listener: (any Callback<(Bool), Void>)?) throws {
    if let observer = reduceMotionObserver { NotificationCenter.default.removeObserver(observer) }
    reduceMotionObserver = nil
    guard let listener else { return }
    reduceMotionObserver = NotificationCenter.default.addObserver(
      forName: UIAccessibility.reduceMotionStatusDidChangeNotification, object: nil, queue: .main
    ) { _ in
      listener.callAndForget(UIAccessibility.isReduceMotionEnabled)
    }
  }

  func startFrameMeter() throws {
    meter.start()
  }

  func stopFrameMeter() throws -> FrameStats {
    meter.stop()
  }

  func setAnimationSpeed(speed: Double) throws {
    let value = Float(max(0.01, speed))
    for scene in UIApplication.shared.connectedScenes {
      guard let windows = (scene as? UIWindowScene)?.windows else { continue }
      for window in windows { window.layer.speed = value }
    }
  }

  func isLyingFlat() throws -> Bool {
    flat.isFlat
  }

  func setLyingFlatListener(listener: (any Callback<(Bool), Void>)?) throws {
    if let listener {
      flat.start { listener.callAndForget($0) }
    } else {
      flat.stop()
    }
  }

  deinit {
    if let observer = reduceMotionObserver { NotificationCenter.default.removeObserver(observer) }
    flat.stop()
  }
}

/// "Lying flat and still" from Core Motion's gravity vector, with hysteresis so the transcript size never
/// flickers: flat after 2 s face up (within about 20° of level) with almost no movement; not flat after
/// 0.5 s tilted past about 32° or moving. Samples at 10 Hz on the main queue (a few floats per sample).
final class FlatDetector {
  private let manager = CMMotionManager()
  private var onChange: ((Bool) -> Void)?
  private(set) var isFlat = false
  private var candidateSince: TimeInterval?

  static let enterAfter: TimeInterval = 2.0
  static let leaveAfter: TimeInterval = 0.5

  func start(_ onChange: @escaping (Bool) -> Void) {
    self.onChange = onChange
    guard manager.isDeviceMotionAvailable, !manager.isDeviceMotionActive else { return }
    manager.deviceMotionUpdateInterval = 0.1
    manager.startDeviceMotionUpdates(to: .main) { [weak self] motion, _ in
      guard let self, let motion else { return }
      self.sample(motion, at: motion.timestamp)
    }
  }

  func stop() {
    manager.stopDeviceMotionUpdates()
    onChange = nil
    candidateSince = nil
  }

  private func sample(_ motion: CMDeviceMotion, at time: TimeInterval) {
    let g = motion.gravity
    let a = motion.userAcceleration
    let r = motion.rotationRate
    let moving = (a.x * a.x + a.y * a.y + a.z * a.z).squareRoot()
    let turning = (r.x * r.x + r.y * r.y + r.z * r.z).squareRoot()
    // Face up: gravity points out of the back of the phone (z near -1 g).
    let level = !isFlat ? (g.z < -0.94 && moving < 0.02 && turning < 0.1) : (g.z < -0.85 && moving < 0.08 && turning < 0.5)
    // A sample that disagrees with the current state starts (or continues) a change; one that agrees resets it.
    if level == isFlat {
      candidateSince = nil
      return
    }
    let since = candidateSince ?? time
    candidateSince = since
    if time - since >= (isFlat ? Self.leaveAfter : Self.enterAfter) {
      isFlat = level
      candidateSince = nil
      onChange?(level)
    }
  }
}

/// Main-thread frame pacing from a display link: how often the run loop that renders React and drives
/// gestures missed a display refresh. Core Animation animations run in the render server and are not
/// affected by these misses, but scrolling, gestures and new text are.
final class FrameMeter: NSObject {
  private var link: CADisplayLink?
  private var last: CFTimeInterval = 0
  private var first: CFTimeInterval = 0
  private var expected: CFTimeInterval = 1.0 / 60
  private var intervals: [Double] = []

  func start() {
    link?.invalidate()
    intervals.removeAll(keepingCapacity: true)
    last = 0
    first = 0
    let link = CADisplayLink(target: self, selector: #selector(tick(_:)))
    link.add(to: .main, forMode: .common)
    self.link = link
  }

  @objc private func tick(_ link: CADisplayLink) {
    let now = link.timestamp
    let frame = link.targetTimestamp - link.timestamp
    if frame > 0 { expected = frame }
    if last > 0 {
      intervals.append((now - last) * 1000)
    } else {
      first = now
    }
    last = now
  }

  func stop() -> FrameStats {
    link?.invalidate()
    link = nil
    let expectedMs = expected * 1000
    let sorted = intervals.sorted()
    func percentile(_ p: Double) -> Double {
      guard !sorted.isEmpty else { return 0 }
      let index = min(sorted.count - 1, Int((Double(sorted.count - 1) * p).rounded()))
      return sorted[index]
    }
    var hitches = 0
    var dropped = 0.0
    for interval in intervals where interval > expectedMs * 1.5 {
      hitches += 1
      dropped += (interval / expectedMs).rounded() - 1
    }
    return FrameStats(
      frames: Double(intervals.count),
      durationMs: last > first ? (last - first) * 1000 : 0,
      expectedMs: expectedMs,
      hitches: Double(hitches),
      droppedFrames: dropped,
      longestMs: sorted.last ?? 0,
      p50Ms: percentile(0.5),
      p95Ms: percentile(0.95),
      p99Ms: percentile(0.99)
    )
  }
}
