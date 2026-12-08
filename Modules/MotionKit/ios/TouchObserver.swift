internal import UIKit
internal import UIKit.UIGestureRecognizerSubclass

/// Watches a finger on a view without ever taking the touch (a word's underline on touch-down, DESIGN-SYSTEM 13.3):
/// it never recognizes, never cancels or delays the view's touches, never prevents another recognizer and is never
/// prevented. It reports "down" once the finger has rested for `settle` (a scroll that starts on a word does not
/// flash its underline), and "up" when the touch ends or becomes something else (UIKit then resets it).
final class TouchObserver: UIGestureRecognizer, UIGestureRecognizerDelegate {
  private static let settle: TimeInterval = 0.08
  private let onChange: (Bool) -> Void
  private var touching = false
  private var reported = false
  private var generation = 0

  init(_ onChange: @escaping (Bool) -> Void) {
    self.onChange = onChange
    super.init(target: nil, action: nil)
    cancelsTouchesInView = false
    delaysTouchesBegan = false
    delaysTouchesEnded = false
    delegate = self
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    guard !touching else { return }
    touching = true
    generation += 1
    let token = generation
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.settle) { [weak self] in
      guard let self, self.touching, self.generation == token, !self.reported else { return }
      self.reported = true
      self.onChange(true)
    }
  }

  /// The touch self-test (`TouchSelfTest`): a finger that has come to rest here, without a real touch.
  func restFinger() {
    guard !reported else { return }
    reported = true
    onChange(true)
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
    state = .failed
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
    state = .failed
  }

  override func reset() {
    super.reset()
    touching = false
    generation += 1
    if reported {
      reported = false
      onChange(false)
    }
  }

  override func canPrevent(_ preventedGestureRecognizer: UIGestureRecognizer) -> Bool { false }
  override func canBePrevented(by preventingGestureRecognizer: UIGestureRecognizer) -> Bool { false }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
}
