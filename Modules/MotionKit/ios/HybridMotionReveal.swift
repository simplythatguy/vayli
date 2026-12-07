internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

/// How text arrives (docs/MOTION.md): the children (character or word boxes) are laid out in their final places,
/// and a mask shows them up to a front that flows along the rows. The front is paced like a buffer: its speed
/// follows `backlog / lead` (so a steady stream is shown `lead` seconds behind, and a clump flows in over a few
/// hundred milliseconds), capped, and the speed itself is smoothed so it never jumps or stops dead.
final class RevealView: UIView {
  /// Seconds the front trails a steady stream (the smoothing delay).
  static let lead: Double = 0.22
  /// Fastest flow, in boxes a second (a clump of English words still flows, it does not pop).
  static let maxSpeed: Double = 40
  /// How quickly the speed follows its target (seconds): no step changes in speed.
  static let speedSmoothing: Double = 0.09
  /// The feathered edge, in boxes (a character or a word), clamped in points.
  static let featherBoxes: Double = 1.6

  private let maskLayer = CALayer()
  private var rowLayers: [CALayer] = []
  private let feather = CAGradientLayer()
  private var front: Double = 0
  private var speed: Double = 0
  private var target: Double = 0
  private var link: CADisplayLink?
  private var lastTime: CFTimeInterval = 0
  private var samples: [Double] = []
  private var flowing = false

  override init(frame: CGRect) {
    super.init(frame: frame)
    feather.startPoint = CGPoint(x: 0, y: 0.5)
    feather.endPoint = CGPoint(x: 1, y: 0.5)
    feather.colors = [UIColor.black.cgColor, UIColor.black.withAlphaComponent(0).cgColor]
    maskLayer.addSublayer(feather)
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  func setTarget(_ count: Double, flow: Bool) {
    target = max(0, count)
    // A line that stops being live while its front still flows (its chunk just closed) keeps flowing to the end:
    // nothing pops in. Only a line that was never flowing shows at once.
    flowing = (flow || link != nil) && !UIAccessibility.isReduceMotionEnabled
    if !flowing {
      front = target
      speed = 0
      stop()
    } else {
      // A revision reached text already shown: the front steps back to it, and it flows in again.
      if front > target { front = target }
      if front < target { start() }
    }
    updateMask()
  }

  func takeSamples() -> [Double] {
    defer { samples.removeAll(keepingCapacity: true) }
    return samples
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    updateMask()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil { stop() } else if flowing && front < target { start() }
  }

  private func start() {
    guard link == nil, window != nil else { return }
    let link = CADisplayLink(target: WeakTarget(self), selector: #selector(WeakTarget.tick(_:)))
    link.add(to: .main, forMode: .common)
    self.link = link
    lastTime = 0
  }

  private func stop() {
    link?.invalidate()
    link = nil
  }

  fileprivate func tick(_ link: CADisplayLink) {
    let now = link.targetTimestamp
    let dt = lastTime == 0 ? link.duration : min(0.05, max(0, now - lastTime))
    lastTime = now
    let backlog = target - front
    let wanted = min(Self.maxSpeed, max(0, backlog / Self.lead))
    speed += (wanted - speed) * min(1, dt / Self.speedSmoothing)
    front = min(target, front + speed * dt)
    if target - front < 0.002 && speed < 0.5 {
      front = target
      speed = 0
      stop()
    }
    if samples.count < 30_000 { samples.append(contentsOf: [CACurrentMediaTime(), front, target]) }
    updateMask()
  }

  /// The boxes in reading order, grouped into rows by their top.
  private func rows() -> [[CGRect]] {
    var out: [[CGRect]] = []
    var lastY: CGFloat = .nan
    for sub in subviews where !sub.isHidden {
      let f = sub.frame
      if out.isEmpty || abs(f.minY - lastY) > 1 {
        out.append([f])
        lastY = f.minY
      } else {
        out[out.count - 1].append(f)
      }
    }
    return out
  }

  private func updateMask() {
    let count = subviews.count
    // Everything shown: no mask at all (finished text costs nothing, and hanging punctuation shows).
    if front >= Double(count) || count == 0 {
      if layer.mask != nil { layer.mask = nil }
      return
    }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    if layer.mask !== maskLayer { layer.mask = maskLayer }
    maskLayer.frame = bounds
    let all = rows()
    var index = 0
    var used = 0
    let wide: CGFloat = 80
    var placedFeather = false
    for row in all {
      let first = index
      index += row.count
      let top = row.map(\.minY).min() ?? 0
      let bottom = row.map(\.maxY).max() ?? 0
      if Double(index) <= front {
        // A whole row behind the front: shown, with room either side for hanging punctuation and dots.
        place(&used, CGRect(x: -wide, y: top, width: bounds.width + 2 * wide, height: bottom - top))
        continue
      }
      if Double(first) > front { break }
      // The front's row: shown up to the front, then the feather.
      let i = Int(front.rounded(.down))
      let box = row[i - first]
      let x = box.minX + CGFloat(front - Double(i)) * box.width
      let featherWidth = min(56, max(14, box.width * CGFloat(Self.featherBoxes)))
      place(&used, CGRect(x: -wide, y: top, width: max(0, x - featherWidth + wide), height: bottom - top))
      feather.frame = CGRect(x: x - featherWidth, y: top, width: featherWidth, height: bottom - top)
      placedFeather = true
      break
    }
    feather.isHidden = !placedFeather
    for k in used..<rowLayers.count { rowLayers[k].isHidden = true }
    CATransaction.commit()
  }

  private func place(_ used: inout Int, _ rect: CGRect) {
    if used == rowLayers.count {
      let l = CALayer()
      l.backgroundColor = UIColor.black.cgColor
      maskLayer.insertSublayer(l, below: feather)
      rowLayers.append(l)
    }
    let l = rowLayers[used]
    l.isHidden = false
    l.frame = rect
    used += 1
  }

  deinit {
    link?.invalidate()
  }
}

/// The display link holds its target strongly; this keeps the view free to go.
private final class WeakTarget: NSObject {
  weak var view: RevealView?
  init(_ view: RevealView) { self.view = view }
  @objc func tick(_ link: CADisplayLink) {
    guard let view else {
      link.invalidate()
      return
    }
    view.tick(link)
  }
}

final class HybridMotionReveal: HybridMotionRevealSpec {
  typealias AllowedChildrenType = any View

  let view = RevealView(frame: .zero)
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  func setTarget(count: Double, flow: Bool) throws {
    view.setTarget(count, flow: flow)
  }

  func takeSamples() throws -> [Double] {
    view.takeSamples()
  }
}
