internal import NitroModules
internal import NitroUIRenderer
internal import NitroLayout
internal import UIKit

/// How text arrives, for a line of English (docs/MOTION.md): the whole known text is laid out with TextKit in its final
/// place, and words come into focus one at a time, each in place (blur and opacity together, no movement), at the
/// media time the app scheduled. A word at rest is drawn in the view's own backing store; only a word that is
/// resolving has a layer of its own (its glyphs drawn once into an image), so a finished line costs one draw.
final class FlowTextView: UIView {
  private let storage = NSTextStorage()
  private let manager = NSLayoutManager()
  private let container = NSTextContainer(size: .zero)
  private var fontSize: CGFloat = 17
  private var flowing = false

  /// The text's words (`/\S+\s*/`) as UTF-16 ranges, with their texts.
  private var words: [(range: NSRange, text: String)] = []
  /// Per word: when it starts to show (media time); missing = hidden.
  private var begins: [Int: CFTimeInterval] = [:]
  private var durations: [Int: Double] = [:]
  /// Words drawn in the backing store (at rest): the first `restCount`.
  private var restCount = 0
  /// Words resolving, each on its own layer.
  private var resolving: [Int: CALayer] = [:]
  /// Words handed after their start (a row re-created mid-resolve): they continue on their clock, never re-paced.
  private var continuing: Set<Int> = []
  /// Words that have been drawn (on a layer or in the backing store): only a word never drawn can be paced.
  private var drawn: Set<Int> = []
  /// The latest start given to a word of this line, for pacing a word that missed its start.
  private var lastStart: CFTimeInterval = -.infinity
  /// The least gap between two words that missed their starts (`transcript.cadence.catchUpMs`).
  private static let catchUp: CFTimeInterval = 0.12
  private var samples: [Double] = []
  private var laidOutWidth: CGFloat = -1

  override init(frame: CGRect) {
    super.init(frame: frame)
    isOpaque = false
    backgroundColor = .clear
    // The text is drawn from the top-left and redrawn whenever the width changes (layoutSubviews). With `.redraw` the
    // old backing store was stretched to the new bounds for the frame before the redraw landed: a new English line's
    // one squashed first frame in Release. Pinned, a stale frame can only be the same glyphs at the same size.
    contentMode = .topLeft
    container.lineFragmentPadding = 0
    container.lineBreakMode = .byWordWrapping
    manager.addTextContainer(container)
    storage.addLayoutManager(manager)
    isAccessibilityElement = true
    // Back from the background: resolves the render server dropped meanwhile are put back on their clock.
    NotificationCenter.default.addObserver(self, selector: #selector(resume), name: UIApplication.willEnterForegroundNotification, object: nil)
  }

  @objc private func resume() {
    setNeedsLayout()
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  // MARK: Text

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
    let oldText = storage.string
    let oldWords = words
    let sameText = oldText == text
    // A word on screen whose text changed (the stream revised it): out, then in with its new text. The space after a
    // word is not part of it (it arrives with the next word), and a word whose time has not come changes unseen.
    var rewritten: [(index: Int, image: CALayer)] = []
    if !sameText && laidOutWidth > 0 {
      let newWords = Self.split(text)
      let now = CACurrentMediaTime()
      for (i, old) in oldWords.enumerated() where isVisible(i, at: now) {
        let next = i < newWords.count ? newWords[i].text.trimmingCharacters(in: .whitespacesAndNewlines) : nil
        if next != old.text.trimmingCharacters(in: .whitespacesAndNewlines), let snapshot = makeLayer(for: i) {
          rewritten.append((i, snapshot))
        }
      }
    }
    storage.setAttributedString(attributed)
    words = Self.split(text)
    accessibilityLabel = text
    if sameText {
      // Only the ink changed (a chunk stepping down in tone): the glyphs are the same, so a cross-fade is allowed.
      let fade = CATransition()
      fade.type = .fade
      fade.duration = 0.2
      fade.timingFunction = CAMediaTimingFunction(controlPoints: 0.2, 0, 0, 1)
      layer.add(fade, forKey: "text.ink")
      for (i, l) in resolving { l.contents = image(for: i)?.cgImage }
    }
    if !rewritten.isEmpty {
      let now = CACurrentMediaTime()
      for (i, snapshot) in rewritten {
        samples.append(contentsOf: [now, Double(i), 2])
        layer.addSublayer(snapshot)
        let out = CABasicAnimation(keyPath: "opacity")
        out.fromValue = 1
        out.toValue = 0
        out.duration = 0.14
        out.timingFunction = CAMediaTimingFunction(controlPoints: 0.4, 0, 1, 1)
        snapshot.opacity = 0
        CATransaction.begin()
        CATransaction.setCompletionBlock { snapshot.removeFromSuperlayer() }
        snapshot.add(out, forKey: "word.out")
        CATransaction.commit()
        // The new text resolves once the old is gone.
        begins[i] = now + 0.14
        durations[i] = 0.24
        resolving[i]?.removeFromSuperlayer()
        resolving[i] = nil
        restCount = min(restCount, i)
      }
    }
    restCount = min(restCount, words.count)
    setNeedsDisplay()
    setNeedsLayout()
  }

  /// The size the text needs at `width`.
  func textSize(width: CGFloat) -> CGSize {
    container.size = CGSize(width: width, height: .greatestFiniteMagnitude)
    manager.ensureLayout(for: container)
    let used = manager.usedRect(for: container)
    return CGSize(width: ceil(used.width), height: ceil(used.height))
  }

  // MARK: Words

  func setFlow(_ flow: Bool) {
    guard flow != flowing else { return }
    flowing = flow
    if !flow {
      // Everything shows; words already resolving finish their resolve.
      let now = CACurrentMediaTime()
      for i in 0..<words.count where begins[i] == nil {
        begins[i] = now - 10
        durations[i] = 0
      }
    }
    setNeedsLayout()
    setNeedsDisplay()
  }

  func reveal(_ index: Int, delay: Double, duration: Double) {
    guard index >= 0, begins[index] == nil else { return }
    // A negative delay: the word began that long ago (a row re-created mid-resolve continues on the same clock).
    let begin = CACurrentMediaTime() + delay
    begins[index] = begin
    durations[index] = duration <= 0 || delay <= -duration || UIAccessibility.isReduceMotionEnabled ? 0 : duration
    if delay < 0 { continuing.insert(index) }
    if samples.count < 30_000 { samples.append(contentsOf: [begin, Double(index), 1]) }
    // The word's resolve is handed to the render server now, on its own clock, when the line is laid out: waiting for
    // the next layout pass would let a busy main thread hold several words past their starts and show them together.
    if laidOutWidth > 0 && laidOutWidth == bounds.width { schedule() } else { setNeedsLayout() }
  }

  func takeSamples() -> [Double] {
    defer { samples.removeAll(keepingCapacity: true) }
    return samples
  }

  private func isVisible(_ i: Int, at now: CFTimeInterval) -> Bool {
    guard flowing else { return true }
    guard let begin = begins[i] else { return false }
    return begin <= now
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if container.size.width != bounds.width || laidOutWidth != bounds.width {
      container.size = CGSize(width: bounds.width, height: .greatestFiniteMagnitude)
      manager.ensureLayout(for: container)
      if laidOutWidth >= 0 && laidOutWidth != bounds.width {
        for (i, l) in resolving { l.frame = frame(for: i) }
      }
      laidOutWidth = bounds.width
      setNeedsDisplay()
    }
    guard bounds.width > 0 else { return }
    schedule()
  }

  /// Gives each scheduled word its layer and moves finished words into the backing store. A word waiting for its turn
  /// is hidden in its layer's model, not only by its animation (`WordResolve`), so nothing that drops animations (the
  /// row leaving the window, the app in the background) can show the words still queued all at once; each pass here
  /// also puts back a dropped resolve on its own clock.
  private func schedule() {
    let now = CACurrentMediaTime()
    var changedRest = false
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    for i in 0..<words.count {
      // A line that is not flowing shows every word at once. `setFlow(false)` only fills in starts when a line stops
      // flowing; a line that never flowed (History, a fixture, a turn the stager passes through) has none, and was drawn
      // empty (round 1 re-shoot: the English lines were missing on every static Live and History turn).
      guard var begin = begins[i] ?? (flowing ? nil : now - 10) else { continue }
      let duration = durations[i] ?? 0
      // Never several at once: a word that missed its start before it was ever drawn (the line was laid out late, the
      // main thread was busy) takes the next free slot after the words before it, instead of showing with them.
      if flowing && duration > 0 && i >= restCount && resolving[i] == nil && !continuing.contains(i) && !drawn.contains(i) && begin < now - 0.05 {
        begin = max(now, lastStart + Self.catchUp)
        begins[i] = begin
      }
      let done = !flowing || duration == 0 || now >= begin + duration
      if done && i == restCount {
        drawn.insert(i)
        restCount += 1
        changedRest = true
        resolving[i]?.removeFromSuperlayer()
        resolving[i] = nil
        // Later words that are also done join in the same pass.
        continue
      }
      if i < restCount { continue }
      if let l = resolving[i] {
        if flowing && duration > 0 { WordResolve.settle(l, begin: begin, duration: duration, now: now) }
        continue
      }
      guard let l = makeLayer(for: i) else { continue }
      layer.addSublayer(l)
      resolving[i] = l
      drawn.insert(i)
      lastStart = max(lastStart, begin)
      guard !done else { continue }
      WordResolve.apply(to: l, begin: begin, duration: duration)
      // At its turn the word is shown in the model too; when it is at rest, it folds into the backing store.
      if begin > now { WordResolve.at(begin) { [weak self] in self?.setNeedsLayout() } }
      WordResolve.at(begin + duration + 0.02) { [weak self] in self?.setNeedsLayout() }
    }
    CATransaction.commit()
    if changedRest { setNeedsDisplay() }
  }

  override func draw(_ rect: CGRect) {
    guard restCount > 0 else { return }
    let end = restCount >= words.count ? storage.length : words[restCount].range.location
    guard end > 0 else { return }
    let glyphs = manager.glyphRange(forCharacterRange: NSRange(location: 0, length: end), actualCharacterRange: nil)
    manager.drawGlyphs(forGlyphRange: glyphs, at: .zero)
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil { setNeedsLayout() }
  }

  // MARK: Word layers

  private static let bleed: CGFloat = 12

  private func frame(for i: Int) -> CGRect {
    guard i < words.count else { return .zero }
    let range = trimmed(words[i].range)
    let glyphs = manager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)
    let box = manager.boundingRect(forGlyphRange: glyphs, in: container)
    return box.insetBy(dx: -Self.bleed, dy: -Self.bleed).integral
  }

  private func trimmed(_ range: NSRange) -> NSRange {
    let s = storage.string as NSString
    var length = range.length
    while length > 0, let scalar = UnicodeScalar(s.character(at: range.location + length - 1)), CharacterSet.whitespacesAndNewlines.contains(scalar) {
      length -= 1
    }
    return NSRange(location: range.location, length: max(1, length))
  }

  private func image(for i: Int) -> UIImage? {
    guard i < words.count else { return nil }
    let rect = frame(for: i)
    guard rect.width > 0, rect.height > 0 else { return nil }
    let format = UIGraphicsImageRendererFormat()
    format.scale = window?.screen.scale ?? UIScreen.main.scale
    format.opaque = false
    let glyphs = manager.glyphRange(forCharacterRange: trimmed(words[i].range), actualCharacterRange: nil)
    return UIGraphicsImageRenderer(bounds: rect, format: format).image { _ in
      manager.drawGlyphs(forGlyphRange: glyphs, at: .zero)
    }
  }

  private func makeLayer(for i: Int) -> CALayer? {
    guard let picture = image(for: i) else { return nil }
    let l = CALayer()
    l.contentsScale = picture.scale
    l.contents = picture.cgImage
    l.frame = frame(for: i)
    return l
  }

  /// `/\S+\s*/` over UTF-16, like the app's word split.
  static func split(_ text: String) -> [(range: NSRange, text: String)] {
    let s = text as NSString
    var out: [(NSRange, String)] = []
    var i = 0
    let n = s.length
    func space(_ c: unichar) -> Bool {
      guard let scalar = UnicodeScalar(c) else { return false }
      return CharacterSet.whitespacesAndNewlines.contains(scalar)
    }
    while i < n {
      while i < n && space(s.character(at: i)) { i += 1 }
      if i >= n { break }
      let start = i
      while i < n && !space(s.character(at: i)) { i += 1 }
      while i < n && space(s.character(at: i)) { i += 1 }
      let range = NSRange(location: start, length: i - start)
      out.append((range, s.substring(with: range)))
    }
    return out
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
  var flow: Bool = false
  var fontSize: Double = 17 { didSet { if fontSize != oldValue { needsUpdate = true } } }
  var fontWeight: MotionTextWeight = .regular { didSet { if fontWeight != oldValue { needsUpdate = true } } }
  var lineHeight: Double = 22 { didSet { if lineHeight != oldValue { needsUpdate = true } } }
  var color: Double = 0xffffffff { didSet { if color != oldValue { needsUpdate = true } } }
  var quietFrom: Double = .greatestFiniteMagnitude { didSet { if quietFrom != oldValue { needsUpdate = true } } }
  var quietColor: Double = 0xffffffff { didSet { if quietColor != oldValue { needsUpdate = true } } }

  func afterUpdate() throws {
    view.setFlow(flow)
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
  }

  func reveal(index: Double, delay: Double, duration: Double) throws {
    view.reveal(Int(index), delay: delay, duration: duration)
  }

  func takeSamples() throws -> [Double] {
    view.takeSamples()
  }
}
