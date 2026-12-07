import Foundation

/// Groups BCP-47 codes by spoken language: "zh", "zh-Hans", "zh-Hant" are all Chinese.
enum LanguageFamily {
  static func of(_ code: String) -> String {
    let lower = code.lowercased()
    if lower.hasPrefix("zh") || lower.hasPrefix("cmn") || lower.hasPrefix("yue") { return "zh" }
    if lower.hasPrefix("en") { return "en" }
    return lower.split(separator: "-").first.map(String.init) ?? lower
  }
}
