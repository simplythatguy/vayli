import NitroModules
import UIKit

/// UIKit feedback generators, which play nothing when System Haptics is off in Settings.
final class HybridHapticFeedback: HybridHapticFeedbackSpec {
  private static var selection: UISelectionFeedbackGenerator?
  private static var notification: UINotificationFeedbackGenerator?

  static func play(kind: HapticKind) throws {
    if Thread.isMainThread {
      fire(kind)
    } else {
      DispatchQueue.main.async { fire(kind) }
    }
  }

  private static func fire(_ kind: HapticKind) {
    switch kind {
    case .selection:
      let generator = selection ?? UISelectionFeedbackGenerator()
      selection = generator
      generator.selectionChanged()
      generator.prepare()
    case .success, .warning:
      let generator = notification ?? UINotificationFeedbackGenerator()
      notification = generator
      generator.notificationOccurred(kind == .success ? .success : .warning)
      generator.prepare()
    }
  }
}
