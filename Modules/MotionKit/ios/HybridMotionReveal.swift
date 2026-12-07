internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

/// Word reveal for a row of text boxes (docs/MOTION.md, "How text arrives"). The children (one box per Chinese
/// character, laid out by React in their final places) are hidden while the line flows; `reveal` brings a run of boxes
/// (one word) into focus together: opacity and blur on each box's own layer, on the render server's clock, starting
/// at an exact media time so the cadence stays even however busy the main thread is. Nothing moves.
enum WordResolve {
  /// Blur a word starts from, in points.
  static let blur: Double = 5
  /// The arrival curve (`resolve`: legible within a fifth of the duration).
  static let curve = CAMediaTimingFunction(controlPoints: 0.16, 1, 0.3, 1)

  /// Shows `layer` at once, or resolves it from blur and transparency starting at `begin` (media time).
  ///
  /// Never a burst (docs/MOTION.md, "How text arrives"): until `begin` the word is hidden in the layer's model too, not
  /// only by the animation's fill. The render server drops animations when a view leaves the window or the app goes to
  /// the background; a word hidden only by its animation would then show at once, together with every other word
  /// still waiting for its turn (the "rest of the chunk in one frame" of `after3-stream-para-dark`). The animations stay
  /// on until `settle` takes them off, so a late main thread never shows the model mid-resolve.
  static func apply(to layer: CALayer, begin: CFTimeInterval, duration: Double) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    layer.removeAnimation(forKey: "word.opacity")
    layer.removeAnimation(forKey: "word.blur")
    guard duration > 0, !UIAccessibility.isReduceMotionEnabled else {
      layer.opacity = 1
      if LayerBlur.hasBlur(layer) { LayerBlur.remove(from: layer) }
      CATransaction.commit()
      return
    }
    layer.opacity = CACurrentMediaTime() >= begin ? 1 : 0
    let start = layer.convertTime(begin, from: nil)
    let opacity = CABasicAnimation(keyPath: "opacity")
    opacity.fromValue = 0
    opacity.toValue = 1
    opacity.duration = duration
    opacity.timingFunction = curve
    opacity.beginTime = start
    opacity.fillMode = .both
    opacity.isRemovedOnCompletion = false
    layer.add(opacity, forKey: "word.opacity")
    if LayerBlur.install(on: layer) {
      layer.setValue(0, forKeyPath: LayerBlur.keyPath)
      let blur = CABasicAnimation(keyPath: LayerBlur.keyPath)
      blur.fromValue = Self.blur
      blur.toValue = 0
      blur.duration = duration
      blur.timingFunction = curve
      blur.beginTime = start
      blur.fillMode = .both
      blur.isRemovedOnCompletion = false
      layer.add(blur, forKey: "word.blur")
    }
    CATransaction.commit()
  }

  /// The main thread's part, run at or after `begin` and after the resolve: from `begin` the word is shown in the model
  /// too (an animation dropped from then on leaves it in place); once the resolve is over its animations and filter
  /// go. Animations the render server dropped before the word was done are put back on the same clock. Returns
  /// whether the word is at rest.
  @discardableResult
  static func settle(_ layer: CALayer, begin: CFTimeInterval, duration: Double, now: CFTimeInterval) -> Bool {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    defer { CATransaction.commit() }
    if duration <= 0 || now >= begin + duration {
      layer.opacity = 1
      layer.removeAnimation(forKey: "word.opacity")
      layer.removeAnimation(forKey: "word.blur")
      if LayerBlur.hasBlur(layer) { LayerBlur.remove(from: layer) }
      return true
    }
    if layer.animation(forKey: "word.opacity") == nil {
      apply(to: layer, begin: begin, duration: duration)
    } else if now >= begin {
      layer.opacity = 1
    }
    return false
  }

  /// Runs `work` on the main thread at media time `at` (at once when it has passed).
  static func at(_ at: CFTimeInterval, _ work: @escaping () -> Void) {
    DispatchQueue.main.asyncAfter(deadline: .now() + max(0, at - CACurrentMediaTime()), execute: work)
  }
}

final class RevealView: UIView {
  private var flowing = false
  /// Per box: the media time it starts to show (`.infinity`: hidden; `-.infinity`: shown).
  private var shownAt: [CFTimeInterval] = []
  /// Boxes still resolving: when they began and for how long (for `WordResolve.settle`).
  private var resolving: [ObjectIdentifier: (begin: CFTimeInterval, duration: Double)] = [:]
  private var samples: [Double] = []

  override init(frame: CGRect) {
    super.init(frame: frame)
    NotificationCenter.default.addObserver(self, selector: #selector(settleAll), name: UIApplication.willEnterForegroundNotification, object: nil)
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  func setFlow(_ flow: Bool) {
    guard flow != flowing else { return }
    flowing = flow
    if !flow {
      // Everything shows; words still resolving finish their resolve.
      for (i, sub) in subviews.enumerated() where i >= shownAt.count || shownAt[i] == .infinity {
        show(sub, at: i, begin: 0, duration: 0)
      }
    } else {
      hideUnrevealed()
    }
  }

  func reveal(from: Int, to: Int, delay: Double, duration: Double) {
    guard to > from, from >= 0 else { return }
    // A negative delay: the word began that long ago (a row re-created mid-resolve continues on the same clock).
    let begin = CACurrentMediaTime() + delay
    let shownAtOnce = duration <= 0 || delay <= -duration
    ensureCount(to)
    let subs = subviews
    for i in from..<to where shownAt[i] == .infinity {
      shownAt[i] = begin
      if i < subs.count { show(subs[i], at: i, begin: begin, duration: shownAtOnce ? 0 : duration) }
    }
    if samples.count < 30_000 { samples.append(contentsOf: [begin, Double(from), 1]) }
  }

  func takeSamples() -> [Double] {
    defer { samples.removeAll(keepingCapacity: true) }
    return samples
  }

  override func didAddSubview(_ subview: UIView) {
    super.didAddSubview(subview)
    // A box laid out ahead of its word's turn is hidden before its first frame.
    if let i = subviews.firstIndex(of: subview), i < shownAt.count, i < subviews.count - 1 {
      shownAt.insert(.infinity, at: i)
    }
    guard flowing else { return }
    hideUnrevealed()
  }

  override func willRemoveSubview(_ subview: UIView) {
    super.willRemoveSubview(subview)
    resolving[ObjectIdentifier(subview)] = nil
    // The recogniser rewrote a hidden word: indices after it move; hidden stays hidden, shown stays shown.
    if let i = subviews.firstIndex(of: subview), i < shownAt.count {
      shownAt.remove(at: i)
    }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil { settleAll() }
  }

  private func ensureCount(_ n: Int) {
    if shownAt.count < n { shownAt.append(contentsOf: Array(repeating: .infinity, count: n - shownAt.count)) }
  }

  private func hideUnrevealed() {
    let subs = subviews
    ensureCount(subs.count)
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    for (i, sub) in subs.enumerated() where shownAt[i] == .infinity && sub.layer.opacity != 0 {
      sub.layer.removeAnimation(forKey: "word.opacity")
      sub.layer.opacity = 0
    }
    CATransaction.commit()
  }

  private func show(_ sub: UIView, at i: Int, begin: CFTimeInterval, duration: Double) {
    ensureCount(i + 1)
    if shownAt[i] == .infinity { shownAt[i] = -.infinity }
    let start = begin == 0 ? CACurrentMediaTime() : begin
    WordResolve.apply(to: sub.layer, begin: start, duration: duration)
    guard duration > 0 else { return }
    resolving[ObjectIdentifier(sub)] = (start, duration)
    WordResolve.at(start) { [weak self] in self?.settleAll() }
    WordResolve.at(start + duration + 0.02) { [weak self] in self?.settleAll() }
  }

  /// Shows what has begun, puts back resolves the render server dropped, and lets finished ones rest.
  @objc private func settleAll() {
    guard !resolving.isEmpty else { return }
    let now = CACurrentMediaTime()
    for sub in subviews {
      let key = ObjectIdentifier(sub)
      guard let t = resolving[key] else { continue }
      if WordResolve.settle(sub.layer, begin: t.begin, duration: t.duration, now: now) { resolving[key] = nil }
    }
  }
}

final class HybridMotionReveal: HybridMotionRevealSpec {
  typealias AllowedChildrenType = any View

  let view = RevealView(frame: .zero)
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  func setFlow(flow: Bool) throws {
    view.setFlow(flow)
  }

  func reveal(from: Double, to: Double, delay: Double, duration: Double) throws {
    view.reveal(from: Int(from), to: Int(to), delay: delay, duration: duration)
  }

  func takeSamples() throws -> [Double] {
    view.takeSamples()
  }
}
