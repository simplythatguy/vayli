import UIKit

/// The Dynamic Type setting as a multiplier of the default body size (17 pt at Large = 1).
enum TextScale {
  static func current() -> Double {
    let category = UIApplication.shared.preferredContentSizeCategory
    let traits = UITraitCollection(preferredContentSizeCategory: category)
    return Double(UIFontMetrics(forTextStyle: .body).scaledValue(for: 17, compatibleWith: traits) / 17)
  }
}
