internal import NitroModules
internal import NitroUIRenderer
internal import NitroLayout
internal import UIKit

/// How text arrives, for a line of English (docs/MOTION.md): the whole string is laid out with TextKit in its final
/// place, and a mask shows it up to a front that flows along its line fragments at a buffered pace. The view measures
/// itself in the layout pass, so it is never drawn at a stale size.
final class FlowTextView: UIView {
  static let lead: Double = 0.22
  static let maxSpeed: Double = 120 // characters a second: a clump still flows
  static let speedSmoothing: Double = 0.09
  static let featherCharacters: CGFloat = 2.2

  private let storage = NSTextStorage()
  private let manager = NSLayoutManager()
  private let container = NSTextContainer(size: .zero)
  private let maskLayer = CALayer()
  private var rowLayers: [CALayer] = []
  private let feather = CAGradientLayer()
  private var front: Double = 0
  private var speed: Double = 0
  private var target: Double = 0
  private var flowing = false
  private var link: CADisplayLink?
  private var lastTime: CFTimeInterval = 0
  private var samples: [Double] = []
  private var fontSize: CGFloat = 17

  override init(frame: CGRect) {
    super.init(frame: frame)
    isOpaque = false
    backgroundColor = .clear
    contentMode = .redraw
    container.lineFragmentPadding = 0
    container.lineBreakMode = .byWordWrapping
    manager.addTextContainer(container)
    storage.addLayoutManager(manager)
    feather.startPoint = CGPoint(x: 0, y: 0.5)
    feather.endPoint = CGPoint(x: 1, y: 0.5)
    feather.colors = [UIColor.black.cgColor, UIColor.black.withAlphaComponent(0).cgColor]
    maskLayer.addSublayer(feather)
    isAccessibilityElement = true
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  func configure(text: String, font: UIFont, lineHeight: CGFloat, color: UIColor, quietFrom: Int, quietColor: UIColor) {
    fontSize = font.pointSize
    let paragraph = NSMutableParagraphStyle()
    paragraph.minimumLineHeight = lineHeight
    paragraph.maximumLineHeight = lineHeight
    paragraph.lineBreakMode = .byWordWrapping
    let attributed = NSMutableAttributedString(string: text, attributes: [.font: font, .foregroundColor: color, .paragraphStyle: paragraph])
    let length = (text as NSString).length
    if quietFrom < length {
      attributed.addAttribute(.foregroundColor, value: quietColor, range: NSRange(location: quietFrom, length: length - quietFrom))
    }
    storage.setAttributedString(attributed)
    accessibilityLabel = text
    setNeedsDisplay()
    updateMask()
  }

  /// The size the text needs at `width`.
  func textSize(width: CGFloat) -> CGSize {
    container.size = CGSize(width: width, height: .greatestFiniteMagnitude)
    manager.ensureLayout(for: container)
    let used = manager.usedRect(for: container)
    return CGSize(width: ceil(used.width), height: ceil(used.height))
  }

  func setTarget(_ count: Double, flow: Bool) {
    target = max(0, count)
    flowing = (flow || link != nil) && !UIAccessibility.isReduceMotionEnabled
    if !flowing {
      front = target
      speed = 0
      stop()
    } else {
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
    if container.size.width != bounds.width {
      container.size = CGSize(width: bounds.width, height: .greatestFiniteMagnitude)
      setNeedsDisplay()
    }
    updateMask()
  }

  override func draw(_ rect: CGRect) {
    let range = manager.glyphRange(for: container)
    manager.drawGlyphs(forGlyphRange: range, at: .zero)
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil { stop() } else if flowing && front < target { start() }
  }

  private func start() {
    guard link == nil, window != nil else { return }
    let link = CADisplayLink(target: FlowTextTarget(self), selector: #selector(FlowTextTarget.tick(_:)))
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
    let wanted = min(Self.maxSpeed, max(0, (target - front) / Self.lead))
    speed += (wanted - speed) * min(1, dt / Self.speedSmoothing)
    front = min(target, front + speed * dt)
    if target - front < 0.01 && speed < 1 {
      front = target
      speed = 0
      stop()
    }
    if samples.count < 30_000 { samples.append(contentsOf: [CACurrentMediaTime(), front, target]) }
    updateMask()
  }

  private func updateMask() {
    let length = storage.length
    if front >= Double(length) || length == 0 {
      if layer.mask != nil { layer.mask = nil }
      return
    }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    if layer.mask !== maskLayer { layer.mask = maskLayer }
    maskLayer.frame = bounds
    let glyphs = manager.glyphRange(for: container)
    let character = min(length - 1, Int(front.rounded(.down)))
    let fraction = CGFloat(front - Double(character))
    let glyph = manager.glyphIndexForCharacter(at: character)
    let box = manager.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: container)
    let frontX = box.minX + fraction * box.width
    let featherWidth = max(12, min(48, fontSize * 0.55 * Self.featherCharacters))
    let wide: CGFloat = 40
    var used = 0
    var placedFeather = false
    manager.enumerateLineFragments(forGlyphRange: glyphs) { rect, _, _, range, stop in
      if NSMaxRange(range) <= glyph {
        self.place(&used, CGRect(x: -wide, y: rect.minY, width: self.bounds.width + 2 * wide, height: rect.height))
      } else if NSLocationInRange(glyph, range) {
        self.place(&used, CGRect(x: -wide, y: rect.minY, width: max(0, frontX - featherWidth + wide), height: rect.height))
        self.feather.frame = CGRect(x: frontX - featherWidth, y: rect.minY, width: featherWidth, height: rect.height)
        placedFeather = true
        stop.pointee = true
      } else {
        stop.pointee = true
      }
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
    rowLayers[used].isHidden = false
    rowLayers[used].frame = rect
    used += 1
  }

  deinit {
    link?.invalidate()
  }
}

private final class FlowTextTarget: NSObject {
  weak var view: FlowTextView?
  init(_ view: FlowTextView) { self.view = view }
  @objc func tick(_ link: CADisplayLink) {
    guard let view else {
      link.invalidate()
      return
    }
    view.tick(link)
  }
}

/// Keeps the measure callback's view alive for as long as the layout node can call it.
private final class TextMeasureContext {
  weak var view: FlowTextView?
  init(_ view: FlowTextView) { self.view = view }
}

final class HybridMotionText: HybridMotionTextSpec {
  typealias AllowedChildrenType = Never

  let view: FlowTextView
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []
  private let measureContext: TextMeasureContext
  private var needsUpdate = true

  override init() throws {
    let textView = FlowTextView(frame: .zero)
    view = textView
    measureContext = TextMeasureContext(textView)
    try super.init()
    let pointer = Unmanaged.passUnretained(measureContext).toOpaque()
    NLSetMeasureCallback(layoutNode.ref, pointer) { pointer, width, widthMode, height, heightMode in
      guard let pointer else { return NLSize(width: 0, height: 0) }
      let context = Unmanaged<TextMeasureContext>.fromOpaque(pointer).takeUnretainedValue()
      let available = widthMode == NLMeasureUndefined ? CGFloat.greatestFiniteMagnitude : CGFloat(width)
      let size = context.view?.textSize(width: available) ?? .zero
      var w = Float(size.width)
      var h = Float(size.height)
      if widthMode == NLMeasureExactly { w = width } else if widthMode == NLMeasureAtMost { w = min(w, width) }
      if heightMode == NLMeasureExactly { h = height } else if heightMode == NLMeasureAtMost { h = min(h, height) }
      return NLSize(width: w, height: h)
    }
  }

  var text: String = "" { didSet { if text != oldValue { needsUpdate = true } } }
  var stableLength: Double = 0
  var flow: Bool = false
  var fontSize: Double = 17 { didSet { if fontSize != oldValue { needsUpdate = true } } }
  var fontWeight: MotionTextWeight = .regular { didSet { if fontWeight != oldValue { needsUpdate = true } } }
  var lineHeight: Double = 22 { didSet { if lineHeight != oldValue { needsUpdate = true } } }
  var color: Double = 0xffffffff { didSet { if color != oldValue { needsUpdate = true } } }
  var quietFrom: Double = .greatestFiniteMagnitude { didSet { if quietFrom != oldValue { needsUpdate = true } } }
  var quietColor: Double = 0xffffffff { didSet { if quietColor != oldValue { needsUpdate = true } } }

  func afterUpdate() throws {
    if needsUpdate {
      needsUpdate = false
      let weight: UIFont.Weight = fontWeight == .bold ? .bold : fontWeight == .semibold ? .semibold : fontWeight == .medium ? .medium : .regular
      let font = UIFont.systemFont(ofSize: CGFloat(fontSize), weight: weight)
      view.configure(
        text: text,
        font: font,
        lineHeight: CGFloat(lineHeight),
        color: UIColor(rgba: UInt32(clamping: Int64(max(0, min(color, 4294967295))))),
        quietFrom: quietFrom.isFinite && quietFrom >= 0 && quietFrom < 1e9 ? Int(quietFrom) : Int.max,
        quietColor: UIColor(rgba: UInt32(clamping: Int64(max(0, min(quietColor, 4294967295)))))
      )
      NLMarkDirty(layoutNode.ref)
    }
    view.setTarget(min(stableLength, 1e9), flow: flow)
  }

  func takeSamples() throws -> [Double] {
    view.takeSamples()
  }
}
