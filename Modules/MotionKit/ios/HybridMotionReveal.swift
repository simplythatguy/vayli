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
  static func apply(to layer: CALayer, begin: CFTimeInterval, duration: Double) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    layer.removeAnimation(forKey: "word.opacity")
    layer.removeAnimation(forKey: "word.blur")
    layer.opacity = 1
    guard duration > 0, !UIAccessibility.isReduceMotionEnabled else {
      if LayerBlur.hasBlur(layer) { LayerBlur.remove(from: layer) }
      CATransaction.commit()
      return
    }
    let start = layer.convertTime(begin, from: nil)
    let opacity = CABasicAnimation(keyPath: "opacity")
    opacity.fromValue = 0
    opacity.toValue = 1
    opacity.duration = duration
    opacity.timingFunction = curve
    opacity.beginTime = start
    opacity.fillMode = .backwards
    let blurred = LayerBlur.install(on: layer)
    CATransaction.setCompletionBlock { [weak layer] in
      guard let layer, layer.animation(forKey: "word.blur") == nil else { return }
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      LayerBlur.remove(from: layer)
      CATransaction.commit()
    }
    layer.add(opacity, forKey: "word.opacity")
    if blurred {
      layer.setValue(0, forKeyPath: LayerBlur.keyPath)
      let blur = CABasicAnimation(keyPath: LayerBlur.keyPath)
      blur.fromValue = Self.blur
      blur.toValue = 0
      blur.duration = duration
      blur.timingFunction = curve
      blur.beginTime = start
      blur.fillMode = .backwards
      blur.isRemovedOnCompletion = true
      layer.add(blur, forKey: "word.blur")
    }
    CATransaction.commit()
  }
}

final class RevealView: UIView {
  private var flowing = false
  /// Per box: the media time it starts to show (`.infinity`: hidden; `-.infinity`: shown).
  private var shownAt: [CFTimeInterval] = []
  private var samples: [Double] = []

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
    let begin = CACurrentMediaTime() + max(0, delay)
    ensureCount(to)
    let subs = subviews
    for i in from..<to where shownAt[i] == .infinity {
      shownAt[i] = begin
      if i < subs.count { show(subs[i], at: i, begin: begin, duration: delay < 0 ? 0 : duration) }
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
    // The recogniser rewrote a hidden word: indices after it move; hidden stays hidden, shown stays shown.
    if let i = subviews.firstIndex(of: subview), i < shownAt.count {
      shownAt.remove(at: i)
    }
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
    WordResolve.apply(to: sub.layer, begin: begin == 0 ? CACurrentMediaTime() : begin, duration: duration)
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
