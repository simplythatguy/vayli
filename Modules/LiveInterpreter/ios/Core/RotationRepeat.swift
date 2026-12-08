import Foundation

/// The replacement connection saying again what the old one already said (docs/live-engine.md §1,
/// "Connection rotation"). A connection resumed from a handle translates again whatever was in flight
/// when that handle was taken, and the old connection, drained, says it too. Measured on deadline
/// rotations in the middle of a paragraph: "the kitchen and living room," twice (probe), and "on Sunday,
/// I'll probably sleep in … watch a movie together" twice (simulator); both sides were heard in full,
/// one after the other, so the repeat also became the delay before the new words.
///
/// A replacement output piece is a repeat only when it is clearly the same words in the same order: its
/// words (English) or Han characters (Chinese) continue, or start, one contiguous run inside the tail of
/// what the old connection said since the replacement's handle (at most `maxTailUnits`), and that run is
/// at least `minRunWords` words or `minRunHan` characters long. Anything else is delivered and ends the
/// filter, as does `windowMs` after the switch: when in doubt the owner hears a repeat, never loses words.
///
/// Audio is cut only for matched pieces. Translated audio usually follows its text, but not always (13 of
/// 277 voiced onsets in the 46 recorded probe runs came before their text, by up to 830 ms of voice), so a
/// matched piece owns at most the voice its units take at a fast pace (`fastMsPerWord`, `fastMsPerHan`),
/// less any voice already played since the previous text piece. Silence always passes. Input transcripts
/// and every other event pass. Pure.
struct RotationRepeat: Equatable {
  enum State: Equatable { case undecided, repeating, done }

  static let windowMs = 10_000.0
  /// Output text arrives in batches about a second apart; the batch before the handle counts as said after it.
  static let batchMs = 1000.0
  /// The old connection's most recent units kept for matching (about 30 s of speech).
  static let maxTailUnits = 120
  /// The shortest run that is clearly the same words.
  static let minRunWords = 3
  static let minRunHan = 4
  /// Fastest pace of the translated voice, below the fastest measured: 276 ms of voice per English word (fastest
  /// of 41 probe sessions) and 195 ms per Han character (10th percentile of 44).
  static let fastMsPerWord = 250.0
  static let fastMsPerHan = 150.0

  let switchedMs: Double
  private(set) var state = State.undecided
  private(set) var droppedPieces = 0
  private(set) var droppedText = ""
  /// The old connection's units since the handle, oldest first, at most `maxTailUnits`.
  private var tail: [String] = []
  /// Where in `tail` the replacement's current run of matching units can end (exclusive), and its units.
  private var runEnds: [Int] = []
  private var runUnits: [String] = []
  /// Voice the matched pieces may still drop, and voice delivered since the last text piece.
  private var audioBudgetMs = 0.0
  private var playedSinceTextMs = 0.0

  init(switchedMs: Double, oldSaid pieces: [String]) {
    self.switchedMs = switchedMs
    for piece in pieces { oldSaid(piece) }
  }

  /// More output from the old connection (it keeps talking while it drains).
  mutating func oldSaid(_ text: String) {
    tail += Self.units(text)
    let excess = tail.count - Self.maxTailUnits
    guard excess > 0 else { return }
    tail.removeFirst(excess)
    runEnds = runEnds.map { $0 - excess }.filter { $0 >= 0 }
  }

  /// Whether to deliver this event of the replacement.
  mutating func deliver(_ event: ServerEvent, atMs: Double) -> Bool {
    if state != .done, atMs - switchedMs > Self.windowMs { state = .done }
    guard state != .done else { return true }
    switch event {
    case .transcript(.output, let text, _):
      let units = Self.units(text)
      if units.isEmpty { return state != .repeating }
      let played = playedSinceTextMs
      playedSinceTextMs = 0
      guard extendRun(units) else {
        state = .done
        return true
      }
      guard Self.isClear(runUnits) else {
        audioBudgetMs = 0
        return true
      }
      state = .repeating
      droppedPieces += 1
      droppedText += text
      audioBudgetMs = max(0, Self.fastSpokenMs(units) - played)
      return false
    case .audio(let pcm):
      guard let span = AudioLevel.voicedSpan(pcm, sampleRate: LiveProtocol.outputSampleRate) else { return true }
      let voicedMs = Double(span.count) * 1000 / Double(LiveProtocol.outputSampleRate)
      if voicedMs <= audioBudgetMs {
        audioBudgetMs -= voicedMs
        return false
      }
      audioBudgetMs = 0
      playedSinceTextMs += voicedMs
      return true
    default:
      return true
    }
  }

  /// Continues the run where it ended in the tail, or starts it again where the piece occurs whole.
  private mutating func extendRun(_ units: [String]) -> Bool {
    let continued = runEnds.filter { tail[$0...].starts(with: units) }
    if !continued.isEmpty {
      runEnds = continued.map { $0 + units.count }
      runUnits += units
      return true
    }
    let starts = units.count > tail.count ? [] : (0...(tail.count - units.count)).filter { tail[$0...].starts(with: units) }
    guard !starts.isEmpty else { return false }
    runEnds = starts.map { $0 + units.count }
    runUnits = units
    return true
  }

  static func isHan(_ unit: String) -> Bool {
    unit.unicodeScalars.count == 1 && ScriptRuns.isHan(unit.unicodeScalars.first!)
  }

  /// At least `minRunWords` words or `minRunHan` Han characters, or the same share of a mix.
  static func isClear(_ units: [String]) -> Bool {
    let han = units.filter(isHan).count
    return Double(units.count - han) / Double(minRunWords) + Double(han) / Double(minRunHan) >= 1
  }

  static func fastSpokenMs(_ units: [String]) -> Double {
    let han = units.filter(isHan).count
    return Double(units.count - han) * fastMsPerWord + Double(han) * fastMsPerHan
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
