import Foundation

/// Recognises source captions that are the microphone hearing the loudspeaker, by what the speaker said:
/// a caption is echo when its text is in what the loudspeaker voice said in the last 8 s.
///
/// - The played text is kept as one running text (pieces joined), so a fragment that spans two of the
///   voice's pieces is still found ("我买了" + "牛奶" played, "我买了牛奶" heard).
/// - A single character is echo only when it is the very next played character after the last echo fragment.
/// - A recognised echo may drop or change a word, so a fragment "is in" the played text when it lines up
///   with it in order with at most one character in four missing (two- and three-character fragments exactly).
/// - Echo is heard in the order it was played. A fragment of two characters or more is echo when it is
///   found at or after the end of the last echo fragment (`cursor`); a fragment found only earlier in the
///   played text is echo only when it is at least `anywhereLength` characters long. So a short reply that
///   happens to reuse words the phone said a moment ago ("好的", "明天") is kept unless the echo of the
///   phone's sentence is still running through those very words.
/// - No time window: a caption that does not match what was played is never dropped for arriving soon
///   after playback (before R6 every Chinese caption up to 3.3 s after the speaker stopped was dropped,
///   and with it most of a reply that began while the phone spoke).
///
/// Measured (tests/swift): the five Chinese echo captions the ZH session produced in the two recorded simulator
/// echo runs (gate off, and timing only) are all found, one of them only with the in-order alignment.
struct EchoText {
  static let windowMs = 8000.0
  static let anywhereLength = 6
  private var played: [(atMs: Double, character: Character)] = []
  /// Characters forgotten from the front, so positions stay comparable as the text slides.
  private var forgotten = 0
  /// Position just after the last echo fragment found, and whether that fragment was one character.
  private var cursor = 0
  private var singleStep = false

  /// Translation text that is being played from the loudspeaker.
  mutating func played(_ text: String, atMs: Double) {
    for character in Self.normalized(text) { played.append((atMs, character)) }
    forget(beforeMs: atMs - Self.windowMs)
  }

  mutating func isEcho(_ fragment: String, atMs: Double) -> Bool {
    forget(beforeMs: atMs - Self.windowMs)
    let needle = Array(Self.normalized(fragment))
    guard !needle.isEmpty, !played.isEmpty else { return false }
    // One character is echo only as the very next played character after the last echo fragment (the echo of
    // 我买了牛奶 arriving as 我 + 买了牛奶); a reply's 对 or 嗯 almost never is.
    if needle.count == 1 {
      let next = cursor - forgotten
      guard next >= 0, next < played.count, played[next].character == needle[0] else { return false }
      cursor += 1
      singleStep = true
      return true
    }
    // A single character may have been someone's reply that happened to match (是 after 是的。是的。): the next
    // fragment may still start at it, so the phone's own echo that follows is not missed.
    let from = singleStep ? cursor - 1 : cursor
    singleStep = false
    // Each place the fragment lines up with the played text, in order, with at most one character in four
    // missing or changed (a recognised echo drops or swaps words: 然后也许我们可以晚上一起 played,
    // 然后也许我们晚上一起 heard). Two- and three-character fragments must match exactly.
    let required = needle.count - needle.count / 4
    var earlier: Int?
    for start in played.indices where played[start].character == needle[0] || (needle.count >= 4 && played[start].character == needle[1]) {
      let span = min(played.count - start, needle.count < 4 ? needle.count : needle.count + needle.count / 4 + 1)
      let matched = Self.inOrder(needle, played[start..<(start + span)].map(\.character))
      guard matched.count >= required else { continue }
      let position = forgotten + start
      if position >= from {
        cursor = position + matched.end
        return true
      }
      earlier = earlier ?? position + matched.end
    }
    guard let earlier, needle.count >= Self.anywhereLength else { return false }
    cursor = max(cursor, earlier)
    return true
  }

  /// Longest common subsequence of `needle` within `text`: its length, and where in `text` it ends.
  static func inOrder(_ needle: [Character], _ text: [Character]) -> (count: Int, end: Int) {
    var row = [Int](repeating: 0, count: text.count + 1)
    for character in needle {
      var diagonal = 0
      for index in text.indices {
        let above = row[index + 1]
        row[index + 1] = character == text[index] ? diagonal + 1 : max(above, row[index])
        diagonal = above
      }
    }
    let count = row[text.count]
    return (count, row.firstIndex(of: count) ?? text.count)
  }

  private mutating func forget(beforeMs: Double) {
    let old = played.prefix { $0.atMs < beforeMs }.count
    guard old > 0 else { return }
    played.removeFirst(old)
    forgotten += old
  }

  static func normalized(_ text: String) -> String {
    String(text.lowercased().unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }.map(Character.init))
  }
}
