internal import UIKit

/// A look with every field resolved. Omitted fields of a `MotionLook` are "at rest".
struct Look: Equatable {
  var opacity: Double = 1
  var blur: Double = 0
  var translateX: Double = 0
  var translateY: Double = 0
  var scale: Double = 1
  var reveal: Double = 1

  static let rest = Look()

  init() {}

  init(_ look: MotionLook) {
    opacity = Look.clamp(look.opacity ?? 1)
    blur = max(0, look.blur ?? 0)
    translateX = look.translateX ?? 0
    translateY = look.translateY ?? 0
    scale = look.scale ?? 1
    reveal = Look.clamp(look.reveal ?? 1)
  }

  var transform: CATransform3D {
    var t = CATransform3DMakeTranslation(CGFloat(translateX), CGFloat(translateY), 0)
    if scale != 1 { t = CATransform3DScale(t, CGFloat(scale), CGFloat(scale), 1) }
    return t
  }

  private static func clamp(_ value: Double) -> Double { min(1, max(0, value)) }
}

/// The UIView behind `MotionView`. Every animation is a Core Animation animation on this view's layer
/// (or its mask), so it runs in the render server and keeps its pace while the main thread renders React.
final class MotionLayerView: UIView {
  var entrance: MotionEntrance?
  /// VoiceOver's escape (two-finger scrub) with focus inside this view: UIKit asks the focused element, then each view
  /// that contains it, until one handles it (`Accessibility.setEscape`).
  var onEscape: (() -> Void)?

  private var model = Look.rest
  private var generation = 0
  private var entrancePlayed = false

  // Reveal: a layer mask holding a horizontal gradient "wiper" that slides left to right. Its geometry
  // depends on the width, which NitroUI applies after the view is attached, so a reveal that starts
  // before the first layout waits here for `layoutSubviews` (same frame, same start time).
  private var maskHost: CALayer?
  private var wiper: CAGradientLayer?
  private var pendingReveal: (from: Double, to: Double, timing: MotionTiming, start: CFTimeInterval)?

  /// A scheduled arrival (a said line resolving at its time) whose animations the render server dropped before it was
  /// done; put back on the same clock when the view is in a window again (`resumeArrival`).
  private var dropped: (target: Look, from: Look, timing: MotionTiming, start: CFTimeInterval)?

  override init(frame: CGRect) {
    super.init(frame: frame)
    NotificationCenter.default.addObserver(self, selector: #selector(resumeArrival), name: UIApplication.willEnterForegroundNotification, object: nil)
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  // MARK: Entrance

  override func accessibilityPerformEscape() -> Bool {
    guard let onEscape else { return super.accessibilityPerformEscape() }
    onEscape()
    return true
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil { resumeArrival() }
    guard window != nil, !entrancePlayed, let entrance else { return }
    entrancePlayed = true
    animate(to: .rest, from: Look(entrance.from), timing: entrance.timing)
  }

  // MARK: Looks

  func setLook(_ look: Look) {
    generation += 1
    arrival = nil
    dropped = nil
    pendingReveal = nil
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    for key in ["motion.opacity", "motion.transform", "motion.blur"] { layer.removeAnimation(forKey: key) }
    wiper?.removeAnimation(forKey: "motion.reveal")
    layer.opacity = Float(look.opacity)
    layer.transform = look.transform
    if look.blur > 0, LayerBlur.install(on: layer) {
      layer.setValue(look.blur, forKeyPath: LayerBlur.keyPath)
    } else {
      LayerBlur.remove(from: layer)
    }
    model = look
    if look.reveal < 1 {
      installMask()
      layoutMask()
    } else {
      removeMask()
    }
    CATransaction.commit()
  }

  func animate(to target: Look, from start: Look?, timing: MotionTiming, at scheduled: CFTimeInterval? = nil) {
    let duration = max(0, timing.duration)
    if duration == 0 {
      setLook(target)
      return
    }
    let from = start ?? presentationLook()
    generation += 1
    let token = generation
    dropped = nil
    let startMedia = scheduled ?? CACurrentMediaTime() + max(0, timing.delay ?? 0)
    let delay = startMedia - CACurrentMediaTime()
    let function = timing.timingFunction
    // An arrival that waits for its time (a said line, an acknowledgement, a speaker name) is hidden in the model
    // until then, not only by the animation's fill: if the render server drops the animation (the row leaves the
    // window, the app goes to the background), it stays hidden instead of showing ahead of its turn, and is put back
    // on the same clock (`settle`, `resumeArrival`).
    let waits = delay > 0 && from.opacity < target.opacity

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    CATransaction.setCompletionBlock { [weak self] in self?.settle(token) }

    func run(_ key: String, _ keyPath: String, _ fromValue: Any, _ toValue: Any, on target: CALayer, hold: Bool = false) {
      let animation = CABasicAnimation(keyPath: keyPath)
      animation.fromValue = fromValue
      animation.toValue = toValue
      animation.duration = duration
      animation.timingFunction = function
      animation.fillMode = hold ? .both : .backwards
      if hold { animation.isRemovedOnCompletion = false }
      if delay > 0 || scheduled != nil { animation.beginTime = target.convertTime(startMedia, from: nil) }
      target.add(animation, forKey: key)
    }

    layer.opacity = Float(waits ? from.opacity : target.opacity)
    if from.opacity != target.opacity {
      run("motion.opacity", "opacity", Float(from.opacity), Float(target.opacity), on: layer, hold: waits)
    } else {
      layer.removeAnimation(forKey: "motion.opacity")
    }
    if waits {
      // At its time it is shown in the model too.
      WordResolve.at(startMedia) { [weak self] in
        guard let self, self.generation == token else { return }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        self.layer.opacity = Float(target.opacity)
        CATransaction.commit()
      }
    }

    layer.transform = target.transform
    if !CATransform3DEqualToTransform(from.transform, target.transform) {
      run("motion.transform", "transform", NSValue(caTransform3D: from.transform), NSValue(caTransform3D: target.transform), on: layer)
    } else {
      layer.removeAnimation(forKey: "motion.transform")
    }

    if from.blur > 0 || target.blur > 0 {
      if LayerBlur.install(on: layer) {
        layer.setValue(target.blur, forKeyPath: LayerBlur.keyPath)
        run("motion.blur", LayerBlur.keyPath, from.blur, target.blur, on: layer)
      }
    } else {
      LayerBlur.remove(from: layer)
    }

    if from.reveal < 1 || target.reveal < 1 {
      installMask()
      pendingReveal = (from.reveal, target.reveal, timing, startMedia)
      layoutMask()
    } else {
      pendingReveal = nil
      removeMask()
    }

    model = target
    if waits { arrival = (target, from, timing, startMedia, token) }
    CATransaction.commit()
  }

  /// The scheduled arrival in flight (see `animate`), to tell a drop from an ending.
  private var arrival: (target: Look, from: Look, timing: MotionTiming, start: CFTimeInterval, token: Int)?

  @objc private func resumeArrival() {
    guard let d = dropped, window != nil else { return }
    dropped = nil
    if CACurrentMediaTime() >= d.start {
      // Its time came while it could not run: it is simply there (one piece, at or after its turn).
      setLook(d.target)
    } else {
      animate(to: d.target, from: d.from, timing: d.timing, at: d.start)
    }
  }

  /// What is on screen now, read from the presentation layer so an interrupted animation retargets
  /// from where it visibly is.
  private func presentationLook() -> Look {
    let shown = layer.presentation() ?? layer
    var look = Look()
    look.opacity = Double(shown.opacity)
    let t = shown.transform
    look.translateX = Double(t.m41)
    look.translateY = Double(t.m42)
    look.scale = Double(t.m11)
    look.blur = LayerBlur.radius(of: shown)
    if let wiper, bounds.width > 0 {
      let travel = travelDistance()
      let x = Double((wiper.presentation() ?? wiper).transform.m41)
      look.reveal = travel > 0 ? min(1, max(0, 1 + x / travel)) : model.reveal
    } else {
      look.reveal = model.reveal
    }
    return look
  }

  /// Drop the filter and mask once the view is at rest, so a resolved view costs nothing to draw.
  private func settle(_ token: Int) {
    guard token == generation else { return }
    if let a = arrival, a.token == token {
      arrival = nil
      if CACurrentMediaTime() < a.start + max(0, a.timing.duration) - 0.005 {
        // Dropped before it was done: hidden until it can run again on its own clock.
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layer.removeAnimation(forKey: "motion.opacity")
        if CACurrentMediaTime() < a.start { layer.opacity = Float(a.from.opacity) }
        CATransaction.commit()
        dropped = (a.target, a.from, a.timing, a.start)
        if window != nil && UIApplication.shared.applicationState != .background { DispatchQueue.main.async { [weak self] in self?.resumeArrival() } }
        return
      }
      layer.removeAnimation(forKey: "motion.opacity")
    }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    if model.blur == 0 { LayerBlur.remove(from: layer) }
    if model.reveal >= 1 && pendingReveal == nil { removeMask() }
    CATransaction.commit()
  }

  // MARK: Cross-fade and wave

  func crossfade(duration: Double, delay: Double) {
    guard duration > 0 else { return }
    let transition = CATransition()
    transition.type = .fade
    transition.duration = duration
    transition.timingFunction = CAMediaTimingFunction(controlPoints: 0.2, 0, 0, 1)
    if delay > 0 {
      transition.beginTime = layer.convertTime(CACurrentMediaTime() + delay, from: nil)
      transition.fillMode = .backwards
    }
    layer.add(transition, forKey: "motion.crossfade")
  }

  func setWave(_ wave: MotionWave?) {
    let children = subviews
    for child in children { child.layer.removeAnimation(forKey: "motion.wave") }
    guard let wave, wave.period > 0, !children.isEmpty else { return }
    let count = Double(children.count)
    // The crest crosses the row in the first 60% of the period, then the row rests before the next pass.
    let travel = wave.period * 0.6
    for (index, child) in children.enumerated() {
      let animation = CAKeyframeAnimation(keyPath: "opacity")
      animation.values = [wave.low, 1, wave.low, wave.low]
      animation.keyTimes = [0, 0.2, 0.45, 1]
      animation.timingFunctions = [
        CAMediaTimingFunction(controlPoints: 0.4, 0, 0.2, 1),
        CAMediaTimingFunction(controlPoints: 0.4, 0, 0.2, 1),
        CAMediaTimingFunction(name: .linear),
      ]
      animation.duration = wave.period
      animation.repeatCount = .infinity
      animation.beginTime = child.layer.convertTime(CACurrentMediaTime(), from: nil) + travel * Double(index) / count
      animation.fillMode = .backwards
      child.layer.add(animation, forKey: "motion.wave")
    }
  }

  // MARK: Reveal mask

  override func layoutSubviews() {
    super.layoutSubviews()
    if maskHost != nil {
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      layoutMask()
      CATransaction.commit()
    }
  }

  private func softEdge(_ width: CGFloat) -> CGFloat { min(40, max(6, width * 0.45)) }
  private func travelDistance() -> Double {
    let w = bounds.width
    return Double(w + softEdge(w))
  }

  private func installMask() {
    guard maskHost == nil else { return }
    let host = CALayer()
    let gradient = CAGradientLayer()
    gradient.startPoint = CGPoint(x: 0, y: 0.5)
    gradient.endPoint = CGPoint(x: 1, y: 0.5)
    gradient.colors = [UIColor.black.cgColor, UIColor.black.cgColor, UIColor.clear.cgColor]
    host.addSublayer(gradient)
    layer.mask = host
    maskHost = host
    wiper = gradient
  }

  private func removeMask() {
    guard maskHost != nil else { return }
    layer.mask = nil
    maskHost = nil
    wiper = nil
  }

  private func layoutMask() {
    guard let host = maskHost, let wiper else { return }
    let width = bounds.width
    // Room above and below for blur spill and round caps.
    let pad: CGFloat = 12
    host.frame = bounds.insetBy(dx: 0, dy: -pad)
    guard width > 0 else {
      // Nothing laid out yet: show nothing until the first layout starts the wipe.
      wiper.frame = .zero
      return
    }
    let soft = softEdge(width)
    let travel = width + soft
    wiper.frame = CGRect(x: 0, y: 0, width: travel, height: host.bounds.height)
    wiper.locations = [0, NSNumber(value: Double(width / travel)), 1]
    let offset = { (p: Double) in -CGFloat(travel) * CGFloat(1 - p) }
    wiper.transform = CATransform3DMakeTranslation(offset(model.reveal), 0, 0)
    guard let pending = pendingReveal else { return }
    pendingReveal = nil
    let animation = CABasicAnimation(keyPath: "transform.translation.x")
    animation.fromValue = offset(pending.from)
    animation.toValue = offset(pending.to)
    animation.duration = pending.timing.duration
    animation.timingFunction = pending.timing.timingFunction
    animation.beginTime = wiper.convertTime(pending.start, from: nil)
    animation.fillMode = .backwards
    let token = generation
    CATransaction.setCompletionBlock { [weak self] in self?.settle(token) }
    wiper.add(animation, forKey: "motion.reveal")
  }
}
