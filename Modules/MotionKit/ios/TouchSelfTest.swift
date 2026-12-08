internal import UIKit
internal import UIKit.UIGestureRecognizerSubclass

/// Development check only, for a simulator nobody can touch (`xcrun simctl` cannot hold a finger down): launched with
/// `TING_TOUCH_SELFTEST="x,y,down|hold|tap[,delay]"` (points in the app's window; `delay` seconds after the module loads,
/// default 5), it rests a finger at that point and never lifts it. It finds the gesture recognizers of the view under
/// the point and of every view above it, as UIKit would deliver a touch there, and starts them the way a resting finger
/// does: `TouchObserver`s report the finger down (a word's underline), long presses that begin on touch-down (every
/// pressable's state layer) begin; with `hold`, 0.35 s later the long presses that wait for a hold (a word's peek) begin
/// too; with `tap`, the nearest tap recognizer recognizes (a finger lifted at once: rows in scrolling areas, the English
/// line, show their press only as the tap lands). Nothing is synthesised below the recognizers, so what it shows is each control's own pressed and held state
/// drawn by the app's own code; it does not test that a real finger reaches them. `docs/MOTION.md`, "Press".
enum TouchSelfTest {
  static func scheduleIfAsked() {
    guard let spec = ProcessInfo.processInfo.environment["TING_TOUCH_SELFTEST"] else { return }
    let parts = spec.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
    guard parts.count >= 3, let x = Double(parts[0]), let y = Double(parts[1]) else { return }
    let kind = parts[2]
    let delay = parts.count > 3 ? Double(parts[3]) ?? 5 : 5
    DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
      rest(at: CGPoint(x: x, y: y), kind: kind)
    }
  }

  private static func rest(at point: CGPoint, kind: String) {
    let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
    guard let window = windows.first(where: { $0.isKeyWindow }) ?? windows.last(where: { !$0.isHidden }),
          let hit = window.hitTest(point, with: nil)
    else {
      NSLog("[TouchSelfTest] nothing at %@", NSCoder.string(for: point))
      return
    }
    var recognizers: [UIGestureRecognizer] = []
    var view: UIView? = hit
    while let current = view {
      recognizers += (current.gestureRecognizers ?? []).filter(\.isEnabled)
      view = current.superview
    }
    NSLog("[TouchSelfTest] %@ at %@: %d recognizers", String(describing: type(of: hit)), NSCoder.string(for: point), recognizers.count)
    if kind == "tap" {
      recognizers.first(where: { $0 is UITapGestureRecognizer })?.state = .ended
      return
    }
    // UIKit hands a touch to the innermost view's recognizers first; a pressable is the nearest long press.
    for recognizer in recognizers {
      if let observer = recognizer as? TouchObserver { observer.restFinger() }
    }
    if let press = recognizers.first(where: { ($0 as? UILongPressGestureRecognizer)?.minimumPressDuration == 0 }) {
      press.state = .began
    }
    guard kind == "hold" else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
      if let held = recognizers.first(where: { (($0 as? UILongPressGestureRecognizer)?.minimumPressDuration ?? 0) > 0 }) {
        held.state = .began
      }
    }
  }
}
