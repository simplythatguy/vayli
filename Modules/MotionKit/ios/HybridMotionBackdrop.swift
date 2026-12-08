internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

/// The UIView behind `MotionBackdrop`: a backdrop layer that blurs what is drawn behind it, and a layer of the
/// page colour over that which dims it (black in dark, white in light: `dimColor`). Both animate in the render server. The blur filter is only installed
/// while the radius is above zero, so a resting backdrop costs one dim layer.
final class BackdropView: UIView {
  override class var layerClass: AnyClass { LayerBlur.backdropLayerClass }

  private let dim = CALayer()
  private let canBlur = LayerBlur.backdropSupported
  private var generation = 0
  private var blurRadius: Double = 0

  override init(frame: CGRect) {
    super.init(frame: frame)
    dim.backgroundColor = UIColor.black.cgColor
    dim.opacity = 0
    layer.addSublayer(dim)
  }

  func setDimColor(_ rgba: UInt32) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    dim.backgroundColor = UIColor(rgba: rgba | 0xff).cgColor
    CATransaction.commit()
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    dim.frame = bounds
    CATransaction.commit()
  }

  func setDepth(blur: Double, dim target: Double, timing: MotionTiming?) {
    generation += 1
    let token = generation
    let radius = canBlur ? max(0, blur) : 0
    let opacity = Float(min(1, max(0, target)))
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    CATransaction.setCompletionBlock { [weak self] in
      guard let self, token == self.generation, self.blurRadius == 0 else { return }
      LayerBlur.remove(from: self.layer)
    }
    let fromRadius = LayerBlur.radius(of: layer.presentation() ?? layer)
    let fromOpacity = (dim.presentation() ?? dim).opacity
    if radius > 0 || fromRadius > 0, canBlur, LayerBlur.install(on: layer, normalizeEdges: true) {
      layer.setValue(radius, forKeyPath: LayerBlur.keyPath)
      if let timing, timing.duration > 0 {
        layer.add(animation(LayerBlur.keyPath, fromRadius, radius, timing), forKey: "motion.blur")
      }
    }
    dim.opacity = opacity
    if let timing, timing.duration > 0 {
      dim.add(animation("opacity", fromOpacity, opacity, timing), forKey: "motion.dim")
    }
    blurRadius = radius
    CATransaction.commit()
  }

  /// The soft scroll edge: one variable blur, `blur` at one edge falling to none across the view (`LayerBlur.edgeRamp`).
  func setEdgeBlur(blur: Double, fromTop: Bool) {
    guard canBlur else { return }
    generation += 1
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    layer.removeAnimation(forKey: "motion.blur")
    if blur > 0, let mask = LayerBlur.edgeRamp(fromTop: fromTop),
       let filter = LayerBlur.makeVariable(radius: blur, mask: mask) {
      layer.filters = [filter]
    } else {
      layer.filters = nil
    }
    blurRadius = 0
    CATransaction.commit()
  }

  private func animation(_ keyPath: String, _ from: Any, _ to: Any, _ timing: MotionTiming) -> CABasicAnimation {
    let animation = CABasicAnimation(keyPath: keyPath)
    animation.fromValue = from
    animation.toValue = to
    animation.duration = timing.duration
    animation.timingFunction = timing.timingFunction
    if let delay = timing.delay, delay > 0 {
      animation.beginTime = layer.convertTime(CACurrentMediaTime() + delay, from: nil)
      animation.fillMode = .backwards
    }
    return animation
  }
}

final class HybridMotionBackdrop: HybridMotionBackdropSpec {
  typealias AllowedChildrenType = any View

  let view = BackdropView(frame: .zero)
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  var dimColor: Double = 0x000000ff {
    didSet { view.setDimColor(UInt32(clamping: Int64(max(0, min(dimColor, 4294967295))))) }
  }

  func setDepth(blur: Double, dim: Double, timing: MotionTiming?) throws {
    view.setDepth(blur: blur, dim: dim, timing: timing)
  }

  func setEdgeBlur(blur: Double, fromTop: Bool) throws {
    view.setEdgeBlur(blur: blur, fromTop: fromTop)
  }
}
