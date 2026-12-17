internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

/// Screen-reader semantics for the renderer's views (docs/ui-kit.md, "Accessibility"). NitroUI 0.4.0 has none: the kit's
/// props reach `apply` through the renderer's `ViewPropsExtension` setters (`src/ui/a11y.ts`), one call per view per
/// commit with everything the screen reader is told about it. What the props leave unset is the view's own default
/// (a label reads its text; a container is not an element).
final class HybridAccessibility: HybridAccessibilitySpec {
  /// What had screen-reader focus when each open sheet or menu took it, innermost last.
  private var returns: [WeakObject] = []

  override init() throws {
    try super.init()
    AccessibilityTreeDump.scheduleIfAsked()
  }

  func apply(view: any HybridViewSpec, props: AccessibilityProps) throws {
    guard let target = Self.uiView(of: view) else { return }
    AccessibilityApplier.apply(props, to: target)
  }

  func setActions(view: any HybridViewSpec, names: [String], onAction: any Callback<(Double), Void>) throws {
    guard let target = Self.uiView(of: view) else { return }
    // VoiceOver's Actions rotor: each name once, in order; picking one hands its index back to JS.
    target.accessibilityCustomActions = names.isEmpty
      ? nil
      : names.enumerated().map { index, name in
        UIAccessibilityCustomAction(name: name) { _ in
          onAction.callAndForget(Double(index))
          return true
        }
      }
  }

  func focusModal(view: any HybridViewSpec) throws {
    guard let target = Self.uiView(of: view) else { return }
    returns.append(WeakObject(UIAccessibility.focusedElement(using: .notificationVoiceOver) as AnyObject?))
    // After this commit is on screen, so the sheet's elements exist for VoiceOver to land on.
    DispatchQueue.main.async {
      guard target.window != nil else { return }
      UIAccessibility.post(notification: .screenChanged, argument: target)
    }
  }

  func restoreFocus() throws {
    guard let back = returns.popLast() else { return }
    DispatchQueue.main.async {
      let element = back.value
      let onScreen = (element as? UIView)?.window != nil || (element != nil && !(element is UIView))
      UIAccessibility.post(notification: .screenChanged, argument: onScreen ? element : nil)
    }
  }

  func setEscape(view: any HybridMotionViewSpec, onEscape: (any Callback<(), Void>)?) throws {
    guard let target = (view as? HybridMotionView)?.view else { return }
    target.onEscape = onEscape.map { callback in { callback.callAndForget(()) } }
  }

  func isScreenReaderEnabled() throws -> Bool {
    UIAccessibility.isVoiceOverRunning
  }

  func describeTree() throws -> String {
    AccessibilityTreeDump.describe()
  }

  /// The UIKit view behind a renderer view (every renderer view spec conforms to the renderer's `View` protocol).
  static func uiView(of spec: any HybridViewSpec) -> UIView? {
    spec.view
  }
}

final class WeakObject {
  weak var value: AnyObject?
  init(_ value: AnyObject?) { self.value = value }
}

/// What a view was before the kit first told the screen reader about it, so a prop that goes away puts it back. Only
/// what the kit sets is ever touched: a text label is an element, with its own traits, only once VoiceOver's runtime
/// has loaded, so values read before that must never be written back over a view the kit says nothing about.
private final class AccessibilityBase {
  let isElement: Bool
  let traits: UIAccessibilityTraits
  var setElement = false
  var setTraits = false
  var setLabel = false
  var setValue = false
  var setHint = false
  var spokenLabel: String?
  init(_ view: UIView) {
    isElement = view.isAccessibilityElement
    traits = view.accessibilityTraits
  }
}

enum AccessibilityApplier {
  private static var baseKey: UInt8 = 0

  private static func base(of view: UIView) -> AccessibilityBase {
    if let base = objc_getAssociatedObject(view, &baseKey) as? AccessibilityBase { return base }
    let base = AccessibilityBase(view)
    objc_setAssociatedObject(view, &baseKey, base, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
    return base
  }

  static func apply(_ props: AccessibilityProps, to view: UIView) {
    let base = base(of: view)
    view.accessibilityElementsHidden = props.hidden == true
    if let accessible = props.accessible, props.hidden != true {
      view.isAccessibilityElement = accessible
      base.setElement = true
    } else if base.setElement {
      view.isAccessibilityElement = base.isElement
      base.setElement = false
    }
    view.accessibilityViewIsModal = props.modal == true
    // A modal container is not an element (its controls stay reachable); its label names the group when focus enters.
    view.accessibilityContainerType = props.modal == true && props.accessible != true ? .semanticGroup : .none

    if let label = props.label {
      view.accessibilityLabel = label
      base.setLabel = true
    } else if base.setLabel {
      view.accessibilityLabel = nil
      base.setLabel = false
    }

    let toggle = props.role == .switch || props.role == .toggle
    let value = props.value ?? (toggle && props.checked != nil ? (props.checked == true ? "On" : "Off") : nil)
    if let value {
      view.accessibilityValue = value
      base.setValue = true
    } else if base.setValue {
      view.accessibilityValue = nil
      base.setValue = false
    }

    if let hint = props.hint {
      view.accessibilityHint = hint
      base.setHint = true
    } else if base.setHint {
      view.accessibilityHint = nil
      base.setHint = false
    }

    var traits = base.traits
    if let role = props.role { traits.formUnion(self.traits(of: role)) }
    if props.selected == true { traits.insert(.selected) }
    if props.disabled == true { traits.insert(.notEnabled) }
    if props.busy == true { traits.insert(.updatesFrequently) }
    if traits != base.traits {
      view.accessibilityTraits = traits
      base.setTraits = true
    } else if base.setTraits {
      view.accessibilityTraits = base.traits
      base.setTraits = false
    }

    // A polite live region speaks its label when it shows and again whenever the label changes. Each one in the app (a
    // sound pair's "No voice", the snackbar, a field's error) is a new view when it appears, so VoiceOver would read it
    // only if focus landed on it.
    if props.live == .polite, let label = props.label, !label.isEmpty, base.spokenLabel != label {
      announce(label, from: view)
    }
    base.spokenLabel = props.label ?? ""
    applySpan(props.hidden == true ? nil : props.span, to: view)
  }

  /// Speaks `label` once the view is on screen (after this commit), queued behind what VoiceOver is saying. Focus stays
  /// where it is. Skipped when the view left the window or its label changed in the meantime (that label speaks instead).
  private static func announce(_ label: String, from view: UIView) {
    DispatchQueue.main.async { [weak view] in
      guard let view, view.window != nil, view.accessibilityLabel == label, !view.accessibilityElementsHidden else { return }
      let spoken = NSAttributedString(string: label, attributes: [.accessibilitySpeechQueueAnnouncement: true])
      UIAccessibility.post(notification: .announcement, argument: spoken)
      if AccessibilityTreeDump.logAnnouncements { NSLog("[A11yAnnounce] \"%@\" (VoiceOver %@)", label, UIAccessibility.isVoiceOverRunning ? "on" : "off") }
    }
  }

  private static var spanKey: UInt8 = 0

  /// How many sibling views, this one first, the view's focus box covers (`AccessibilityProps.span`); 1 when unset.
  static func span(of view: UIView) -> Int {
    (objc_getAssociatedObject(view, &spanKey) as? NSNumber)?.intValue ?? 1
  }

  /// A word drawn one box per character is one element on its first box: its focus box is the union of the word's boxes
  /// (read when VoiceOver asks, so it follows scrolling and wrapping), and a double tap acts at the first box's centre,
  /// which is on the word even when it wraps.
  private static func applySpan(_ span: Double?, to view: UIView) {
    let count = max(1, Int(span ?? 1))
    guard count != Self.span(of: view) else { return }
    objc_setAssociatedObject(view, &spanKey, count > 1 ? NSNumber(value: count) : nil, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
    guard #available(iOS 17.0, *) else { return }
    if count > 1 {
      view.accessibilityFrameBlock = { [weak view] in
        guard let view, let window = view.window else { return .zero }
        return UIAccessibility.convertToScreenCoordinates(focusBox(of: view), in: window)
      }
      view.accessibilityActivationPointBlock = { [weak view] in
        guard let view, let window = view.window else { return .zero }
        let centre = view.convert(CGPoint(x: view.bounds.midX, y: view.bounds.midY), to: nil)
        return UIAccessibility.convertToScreenCoordinates(CGRect(origin: centre, size: .zero), in: window).origin
      }
    } else {
      view.accessibilityFrameBlock = nil
      view.accessibilityActivationPointBlock = nil
    }
  }

  /// The view's focus box in its window's coordinates: its own frame, joined with the next `span - 1` siblings'.
  static func focusBox(of view: UIView) -> CGRect {
    var box = view.convert(view.bounds, to: nil)
    let count = span(of: view)
    guard count > 1, let siblings = view.superview?.subviews, let at = siblings.firstIndex(of: view) else { return box }
    for sibling in siblings[(at + 1)..<min(siblings.count, at + count)] where !sibling.isHidden {
      box = box.union(sibling.convert(sibling.bounds, to: nil))
    }
    return box
  }

  static func traits(of role: AccessibilityRole) -> UIAccessibilityTraits {
    switch role {
    case .button, .tab: return .button
    case .switch, .toggle:
      if #available(iOS 17.0, *) { return [.button, .toggleButton] }
      return .button
    case .header: return .header
    case .text: return .staticText
    case .image: return .image
    case .link: return .link
    case .adjustable: return .adjustable
    case .progress: return .updatesFrequently
    case .search: return .searchField
    case .none: return []
    }
  }
}

/// Development check only (docs/ui-kit.md, "Accessibility"): launched with `TING_A11Y_DUMP="<seconds>[,<seconds>…]"`
/// (`SIMCTL_CHILD_TING_A11Y_DUMP=… xcrun simctl launch …`), the app writes the screen reader's view of its key window
/// at each of those times after the module loads to `Documents/a11y-<seconds>.txt` and to the log (`[A11yDump]`).
enum AccessibilityTreeDump {
  /// `TING_A11Y_VERBOSE=1`: also every text label met and every subtree left out, with why.
  static let verbose = ProcessInfo.processInfo.environment["TING_A11Y_VERBOSE"] != nil
  /// `TING_A11Y_ANNOUNCE=1`: log `[A11yAnnounce]` with each announcement a live region posts (the simulator has no
  /// screen reader to hear it).
  static let logAnnouncements = ProcessInfo.processInfo.environment["TING_A11Y_ANNOUNCE"] != nil
  static func scheduleIfAsked() {
    scheduleActionIfAsked()
    scheduleEscapeIfAsked()
    guard let spec = ProcessInfo.processInfo.environment["TING_A11Y_DUMP"] else { return }
    for part in spec.split(separator: ",") {
      guard let delay = Double(part.trimmingCharacters(in: .whitespaces)) else { continue }
      DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
        let text = describe()
        let name = "a11y-\(part.trimmingCharacters(in: .whitespaces)).txt"
        if let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
          try? text.write(to: documents.appendingPathComponent(name), atomically: true, encoding: .utf8)
        }
        for line in text.split(separator: "\n") { NSLog("[A11yDump] %@", String(line)) }
      }
    }
  }

  /// Development check only: `TING_A11Y_ACTION="<seconds>,<label prefix>,<action index>"` picks that custom action of
  /// the first element whose label starts with the prefix, as VoiceOver's Actions rotor does (its handler, nothing
  /// else), and logs `[A11yAction]` with the action's name and whether it was found.
  static func scheduleActionIfAsked() {
    guard let spec = ProcessInfo.processInfo.environment["TING_A11Y_ACTION"] else { return }
    let parts = spec.split(separator: ",", maxSplits: 2).map { String($0) }
    guard parts.count == 3, let delay = Double(parts[0]), let index = Int(parts[2]) else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
      let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
      var found: UIView?
      func search(_ view: UIView) {
        if found != nil { return }
        if view.isAccessibilityElement, view.accessibilityLabel?.hasPrefix(parts[1]) == true { found = view; return }
        view.subviews.forEach(search)
      }
      windows.forEach(search)
      guard let view = found, let actions = view.accessibilityCustomActions, index < actions.count else {
        NSLog("[A11yAction] no element or action for %@", spec)
        return
      }
      let action = actions[index]
      let handled = action.actionHandler?(action) ?? false
      NSLog("[A11yAction] %@ on \"%@\": %@", action.name, view.accessibilityLabel ?? "", handled ? "handled" : "not handled")
    }
  }

  /// Development check only: `TING_A11Y_ESCAPE="<seconds>[,<seconds>…];<label prefix>"` performs VoiceOver's escape
  /// (two-finger scrub) at each time with focus on the first element whose label starts with the prefix, as UIKit
  /// does: `accessibilityPerformEscape` on that element, then on each view that contains it, until one returns true.
  /// Logs `[A11yEscape]` with the view that handled it, or that none did.
  static func scheduleEscapeIfAsked() {
    guard let spec = ProcessInfo.processInfo.environment["TING_A11Y_ESCAPE"] else { return }
    let parts = spec.split(separator: ";", maxSplits: 1).map { String($0) }
    guard parts.count == 2 else { return }
    for part in parts[0].split(separator: ",") {
      guard let delay = Double(part.trimmingCharacters(in: .whitespaces)) else { continue }
      DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
        var found: UIView?
        func search(_ view: UIView) {
          if found != nil || view.isHidden || view.accessibilityElementsHidden { return }
          if view.isAccessibilityElement, view.accessibilityLabel?.hasPrefix(parts[1]) == true { found = view; return }
          view.subviews.forEach(search)
        }
        windows.forEach(search)
        guard let element = found else {
          NSLog("[A11yEscape] %@s: no element labelled %@", String(part), parts[1])
          return
        }
        var view: UIView? = element
        while let current = view {
          if current.accessibilityPerformEscape() {
            NSLog("[A11yEscape] %@s from \"%@\": handled by %@", String(part), element.accessibilityLabel ?? "", String(describing: type(of: current)))
            return
          }
          view = current.superview
        }
        NSLog("[A11yEscape] %@s from \"%@\": not handled", String(part), element.accessibilityLabel ?? "")
      }
    }
  }

  /// The screen reader's elements in reading order (top-left first): each with its label, value, traits and frame,
  /// and `!` before an element that is a control (or carries a tap) with no label. Views with a tap or long-press
  /// recognizer that VoiceOver cannot reach (no element at or inside them) are listed as `UNREACHABLE`.
  static func describe() -> String {
    let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
    guard let window = windows.first(where: { $0.isKeyWindow }) ?? windows.last(where: { !$0.isHidden }) else { return "no window" }
    var elements: [(frame: CGRect, line: String)] = []
    var unreachable: [String] = []
    _ = visit(window, in: window, elements: &elements, unreachable: &unreachable)
    let sorted = elements.sorted { a, b in
      abs(a.frame.minY - b.frame.minY) > 4 ? a.frame.minY < b.frame.minY : a.frame.minX < b.frame.minX
    }
    var out = sorted.map(\.line)
    out.append("-- \(sorted.count) elements, \(sorted.filter { $0.line.hasPrefix("!") }.count) without a label, \(unreachable.count) unreachable controls")
    out.append(contentsOf: unreachable)
    return out.joined(separator: "\n")
  }

  /// Returns whether `view` or anything inside it is an element.
  private static func visit(_ view: UIView, in window: UIWindow, elements: inout [(frame: CGRect, line: String)], unreachable: inout [String]) -> Bool {
    let frame = view.convert(view.bounds, to: window)
    if verbose, view is UILabel {
      unreachable.append(String(format: "LABEL \"%@\" element=%d hidden=%d alpha=%.2f axHidden=%d @%.0f,%.0f %.0fx%.0f", view.accessibilityLabel ?? (view as? UILabel)?.text ?? "", view.isAccessibilityElement ? 1 : 0, view.isHidden ? 1 : 0, view.alpha, view.accessibilityElementsHidden ? 1 : 0, frame.minX, frame.minY, frame.width, frame.height))
    }
    if view.isHidden || view.alpha < 0.01 || view.accessibilityElementsHidden {
      if verbose, view.subviews.count > 0 { unreachable.append(String(format: "PRUNED %@ hidden=%d alpha=%.2f axHidden=%d @%.0f,%.0f %.0fx%.0f", String(describing: type(of: view)), view.isHidden ? 1 : 0, view.alpha, view.accessibilityElementsHidden ? 1 : 0, frame.minX, frame.minY, frame.width, frame.height)) }
      return false
    }
    if frame.isEmpty || !frame.intersects(window.bounds) { return false }
    let tappable = view.gestureRecognizers?.contains { $0 is UITapGestureRecognizer || $0 is UILongPressGestureRecognizer } == true
    // A text label is an element with its text once VoiceOver's runtime is loaded (it is not while VoiceOver is off).
    // (A `label`-renderer text answers its label only through that runtime too: its own text is what VoiceOver reads.)
    let spoken = view.accessibilityLabel ?? (view as? UILabel)?.text ?? ""
    let isText = view is UILabel && !spoken.isEmpty
    if view.isAccessibilityElement || isText {
      let label = spoken
      let traits = names(view.accessibilityTraits.union(isText && !view.isAccessibilityElement ? .staticText : []))
      let control = tappable || view.accessibilityTraits.contains(.button) || view.accessibilityTraits.contains(.adjustable)
      var line = (label.isEmpty && control ? "! " : "  ") + "\"\(label)\""
      if let value = view.accessibilityValue, !value.isEmpty { line += " value=\"\(value)\"" }
      if !traits.isEmpty { line += " [\(traits)]" }
      if let hint = view.accessibilityHint, !hint.isEmpty { line += " hint=\"\(hint)\"" }
      if let actions = view.accessibilityCustomActions, !actions.isEmpty { line += " actions=[\(actions.map(\.name).joined(separator: " | "))]" }
      // The focus box VoiceOver draws: a word's first box covers the whole word (`AccessibilityApplier.focusBox`).
      let focus = AccessibilityApplier.span(of: view) > 1 ? AccessibilityApplier.focusBox(of: view) : frame
      line += String(format: " @%.0f,%.0f %.0fx%.0f", focus.minX, focus.minY, focus.width, focus.height)
      elements.append((focus, line))
      return true
    }
    // The siblings of a modal view are skipped, as VoiceOver skips them.
    let subviews = view.subviews
    let modal = subviews.last { $0.accessibilityViewIsModal && !$0.isHidden && $0.alpha >= 0.01 }
    var any = false
    for sub in modal.map({ [$0] }) ?? subviews {
      if visit(sub, in: window, elements: &elements, unreachable: &unreachable) { any = true }
    }
    if tappable && !any {
      unreachable.append(String(format: "UNREACHABLE %@ @%.0f,%.0f %.0fx%.0f", String(describing: type(of: view)), frame.minX, frame.minY, frame.width, frame.height))
    }
    if view.accessibilityViewIsModal, let label = view.accessibilityLabel {
      elements.append((frame.insetBy(dx: 0, dy: -1), "  (modal group \"\(label)\")"))
    }
    return any
  }

  private static func names(_ traits: UIAccessibilityTraits) -> String {
    var out: [String] = []
    let known: [(UIAccessibilityTraits, String)] = [
      (.button, "button"), (.header, "header"), (.staticText, "text"), (.image, "image"), (.link, "link"),
      (.adjustable, "adjustable"), (.selected, "selected"), (.notEnabled, "disabled"), (.updatesFrequently, "updates"),
      (.searchField, "search"),
    ]
    for (trait, name) in known where traits.contains(trait) { out.append(name) }
    if #available(iOS 17.0, *), traits.contains(.toggleButton) { out.append("toggle") }
    return out.joined(separator: ",")
  }
}
