import Foundation

/// The replacement connection saying again what the old one already said (docs/live-engine.md §1,
/// "Connection rotation"). A connection resumed from a handle translates again whatever was in flight
/// when that handle was taken, and the old connection, drained, says it too. Measured on deadline
/// rotations in the middle of a paragraph: "the kitchen and living room," twice (probe), and "on Sunday,
/// I'll probably sleep in … watch a movie together" twice (simulator); both sides were heard in full,
/// one after the other, so the repeat also became the delay before the new words.
///
/// From the switch, the replacement's output pieces whose every word (English) or Han character
/// (Chinese) the old connection said since the replacement's handle are dropped, with the audio that
/// comes after them, until the first piece that says something new, or `windowMs` after the switch.
/// A replacement whose first piece is new is never touched (a rotation at a quiet moment). Input
/// transcripts and every other event pass. Pure.
struct RotationRepeat: Equatable {
  enum State: Equatable { case undecided, repeating, done }

  static let windowMs = 10_000.0
  /// Output text arrives in batches about a second apart; the batch before the handle counts as said after it.
  static let batchMs = 1000.0

  let switchedMs: Double
  private(set) var state = State.undecided
  private(set) var droppedPieces = 0
  private(set) var droppedText = ""
  private var said: Set<String> = []

  init(switchedMs: Double, oldSaid pieces: [String]) {
    self.switchedMs = switchedMs
    for piece in pieces { oldSaid(piece) }
  }

  /// More output from the old connection (it keeps talking while it drains).
  mutating func oldSaid(_ text: String) {
    said.formUnion(Self.units(text))
  }

  /// Whether to deliver this event of the replacement.
  mutating func deliver(_ event: ServerEvent, atMs: Double) -> Bool {
    if state != .done, atMs - switchedMs > Self.windowMs { state = .done }
    guard state != .done else { return true }
    switch event {
    case .transcript(.output, let text, _):
      let units = Self.units(text)
      if units.isEmpty { return state != .repeating }
      if units.allSatisfy(said.contains) {
        state = .repeating
        droppedPieces += 1
        droppedText += text
        return false
      }
      state = .done
      return true
    case .audio:
      return state != .repeating
    default:
      return true
    }
  }

  /// Lower-cased words of Latin letters and digits, and single Han characters.
  static func units(_ text: String) -> [String] {
    var units: [String] = []
    var word = ""
    for scalar in text.lowercased().unicodeScalars {
      if ScriptRuns.isHan(scalar) {
        if !word.isEmpty { units.append(word); word = "" }
        units.append(String(scalar))
      } else if CharacterSet.alphanumerics.contains(scalar) || scalar == "'" || scalar == "’" {
        word.unicodeScalars.append(scalar == "’" ? "'" : scalar)
      } else if !word.isEmpty {
        units.append(word)
        word = ""
      }
    }
    if !word.isEmpty { units.append(word) }
    return units
  }
}
