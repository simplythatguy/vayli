import Foundation

/// Removes control tags the service sometimes leaves in input transcripts, measured as
/// "[zh-Already zh-Hans> " before pieces whose language is already the session's target.
enum TranscriptCleaner {
  private static let tag = try! NSRegularExpression(pattern: "\\[[^\\[\\]>]{1,40}>\\s?")

  static func clean(_ text: String) -> String {
    let range = NSRange(text.startIndex..., in: text)
    return tag.stringByReplacingMatches(in: text, range: range, withTemplate: "")
  }
}
