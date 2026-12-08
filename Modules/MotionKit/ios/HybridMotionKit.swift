internal import NitroModules
internal import UIKit

final class HybridMotionKit: HybridMotionKitSpec {
  private var reduceMotionObserver: NSObjectProtocol?
  private var reduceTransparencyObserver: NSObjectProtocol?
  private let meter = FrameMeter()

  override init() throws {
    try super.init()
    TouchSelfTest.scheduleIfAsked()
  }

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

  func isReduceTransparencyEnabled() throws -> Bool {
    UIAccessibility.isReduceTransparencyEnabled
  }

  func setReduceTransparencyListener(listener: (any Callback<(Bool), Void>)?) throws {
    if let observer = reduceTransparencyObserver { NotificationCenter.default.removeObserver(observer) }
    reduceTransparencyObserver = nil
    guard let listener else { return }
    reduceTransparencyObserver = NotificationCenter.default.addObserver(
      forName: UIAccessibility.reduceTransparencyStatusDidChangeNotification, object: nil, queue: .main
    ) { _ in
      listener.callAndForget(UIAccessibility.isReduceTransparencyEnabled)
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

  func crossfadeWindow(timing: MotionTiming) throws {
    // Runs inside the appearance change, before React re-renders: the snapshot is the window as last drawn, in
    // the old colours. It is removed when its fade ends, and never takes touches.
    guard timing.duration > 0 else { return }
    for scene in UIApplication.shared.connectedScenes {
      guard let scene = scene as? UIWindowScene, scene.activationState != .background else { continue }
      for window in scene.windows where !window.isHidden {
        guard let snapshot = window.snapshotView(afterScreenUpdates: false) else { continue }
        snapshot.frame = window.bounds
        snapshot.isUserInteractionEnabled = false
        snapshot.accessibilityElementsHidden = true
        window.addSubview(snapshot)
        CATransaction.begin()
        CATransaction.setCompletionBlock { snapshot.removeFromSuperview() }
        let fade = CABasicAnimation(keyPath: "opacity")
        fade.fromValue = 1
        fade.toValue = 0
        fade.duration = timing.duration
        fade.timingFunction = timing.timingFunction
        fade.fillMode = .forwards
        fade.isRemovedOnCompletion = false
        snapshot.layer.add(fade, forKey: "motion.appearance")
        snapshot.layer.opacity = 0
        CATransaction.commit()
      }
    }
  }

  deinit {
    if let observer = reduceMotionObserver { NotificationCenter.default.removeObserver(observer) }
    if let observer = reduceTransparencyObserver { NotificationCenter.default.removeObserver(observer) }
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
