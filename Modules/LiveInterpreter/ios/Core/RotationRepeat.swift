import Foundation

/// The replacement connection saying again what the old one already said (docs/live-engine.md §1,
/// "Connection rotation"). A connection resumed from a handle translates again whatever was in flight
/// when that handle was taken, and the old connection, drained, says it too. Measured on deadline
/// rotations in the middle of a paragraph: "the kitchen and living room," twice (probe), and "on Sunday,
/// I'll probably sleep in … watch a movie together" twice (simulator).
///
/// A replacement output piece whose words (English) or Han characters continue, or start, one contiguous run
/// inside the tail of what the old connection said since the replacement's handle (at most `maxTailUnits`) is
/// only a *possible* repeat: the speaker may say the same words again ("I will wash the" after "I will wash the
/// dishes." starts "I will wash the clothes."). It is held back, with the audio that follows it, until what
/// follows decides: it is dropped when the next piece continues the same run, or when the run reaches the end
/// of what the old connection said (in both cases the run must be at least `minRunWords` words or `minRunHan`
/// characters); it is delivered, in order, when the next piece diverges or nothing follows within `holdMs`. The
/// first piece that matches nothing ends the filter, as does `windowMs` after the switch.
///
/// Audio is cut only where it is positively a repeat's: between two dropped pieces, or after a dropped piece that
/// ends the old connection's words, less the last `voiceAheadMs` of voice before the next piece (a piece's voice
/// can start before its text). Voice before the replacement's first text waits for that text and shares its fate.
/// Silence with nothing held, input transcripts and every other event pass at once. Pure; `Item` is what the
/// caller wants back (the event with its arrival time and connection).
struct RotationRepeat<Item> {
  enum State: Equatable { case undecided, repeating, done }
  private typealias Rule = RotationRepeatRule

  private struct Held {
    let item: Item
    let voicedMs: Double
  }

  /// A possible repeat: voice before its text (only before the first text), the piece, and the audio after it.
  private struct Piece {
    var before: [Held] = []
    var text: (item: Item, text: String)?
    var after: [Held] = []
  }

  let switchedMs: Double
  private(set) var state = State.undecided
  private(set) var droppedPieces = 0
  private(set) var droppedText = ""
  private(set) var droppedVoicedMs = 0.0
  /// The old connection's units since the handle, oldest first, at most `maxTailUnits`.
  private var tail: [String] = []
  /// Where in `tail` the current run can end (exclusive), and its units.
  private var runEnds: [Int] = []
  private var runUnits: [String] = []
  /// The current run's pieces, oldest first, not yet decided; the last may still wait for its text.
  private var pending: [Piece] = []
  /// Audio after a piece dropped because the run reached the end of the old connection's words, until the next text.
  private var trailing: [Held]?
  private var heldSinceMs = Double.infinity
  private var sawText = false

  init(switchedMs: Double, oldSaid pieces: [String]) {
    self.switchedMs = switchedMs
    for piece in pieces { oldSaid(piece) }
  }

  var isHolding: Bool { !pending.isEmpty || trailing != nil }

  /// When what is held must be decided at the latest.
  var deadlineMs: Double { isHolding ? heldSinceMs + Rule.holdMs : .infinity }

  /// More output from the old connection (it keeps talking while it drains).
  mutating func oldSaid(_ text: String) {
    tail += Rule.units(text)
    let excess = tail.count - Rule.maxTailUnits
    guard excess > 0 else { return }
    tail.removeFirst(excess)
    runEnds = runEnds.map { $0 - excess }.filter { $0 >= 0 }
  }

  /// One event of the replacement. `receivedMs`: when it arrived (for the window); `atMs`: when the filter sees it
  /// (held-back events are seen when the drain ends). Returns the items to deliver now, in order.
  mutating func deliver(_ event: ServerEvent, item: Item, receivedMs: Double, atMs: Double) -> [Item] {
    var out = flush(atMs: atMs)
    if state != .done, receivedMs - switchedMs > Rule.windowMs {
      out += releaseAll()
      state = .done
    }
    guard state != .done else { return out + [item] }
    switch event {
    case .audio(let pcm):
      let voicedMs = AudioLevel.voicedSpan(pcm, sampleRate: LiveProtocol.outputSampleRate).map { Double($0.count) * 1000 / Double(LiveProtocol.outputSampleRate) } ?? 0
      return out + audio(Held(item: item, voicedMs: voicedMs), atMs: atMs)
    case .transcript(.output, let text, _):
      return out + output(text, item: item, atMs: atMs)
    default:
      return out + [item]
    }
  }

  /// Delivers what has waited `holdMs` with nothing following it.
  mutating func flush(atMs: Double) -> [Item] {
    guard isHolding, atMs >= deadlineMs else { return [] }
    let out = releaseAll()
    runEnds = []
    runUnits = []
    return out
  }

  private mutating func audio(_ held: Held, atMs: Double) -> [Item] {
    if trailing != nil {
      trailing!.append(held)
    } else if !pending.isEmpty {
      addAudio(held)
    } else if !sawText, held.voicedMs > 0, !tail.isEmpty {
      pending.append(Piece(before: [held]))
    } else {
      return [held.item]
    }
    if heldSinceMs == .infinity { heldSinceMs = atMs }
    return []
  }

  private mutating func output(_ text: String, item: Item, atMs: Double) -> [Item] {
    let units = Rule.units(text)
    if units.isEmpty {
      if trailing != nil { trailing!.append(Held(item: item, voicedMs: 0)) } else if !pending.isEmpty { addAudio(Held(item: item, voicedMs: 0)) } else { return [item] }
      return []
    }
    sawText = true
    var out: [Item] = []
    let step = extendRun(units)
    if step == .none {
      out += releaseAll()
      state = .done
      return out + [item]
    }
    // Audio after a dropped final piece, followed by another possible repeat: the new piece's voice may have begun in it.
    let ahead = splitTrailing()
    if step == .restarted { out += release() }
    if let last = pending.indices.last, pending[last].text == nil {
      pending[last].before += ahead
      pending[last].text = (item, text)
    } else {
      pending.append(Piece(before: ahead, text: (item, text)))
    }
    if Rule.isClear(runUnits) {
      if runEnds.contains(tail.count) {
        // The run reaches the end of what the old connection said: all of it is a replay. Its last piece's audio
        // waits for what comes next.
        var last = pending.removeLast()
        let after = last.after
        last.after = []
        drop(pending + [last])
        pending = []
        trailing = after
      } else if pending.count > 1 {
        // Each piece but the newest is followed by a piece of the same run.
        drop(Array(pending.dropLast()))
        pending = [pending[pending.count - 1]]
      }
    }
    // The newest held piece waits for its own continuation.
    heldSinceMs = isHolding ? atMs : .infinity
    return out
  }

  private mutating func addAudio(_ held: Held) {
    let last = pending.count - 1
    if pending[last].text == nil { pending[last].before.append(held) } else { pending[last].after.append(held) }
  }

  private mutating func drop(_ pieces: [Piece]) {
    for piece in pieces {
      if let text = piece.text {
        droppedPieces += 1
        droppedText += text.text
      }
      droppedVoicedMs += (piece.before + piece.after).reduce(0) { $0 + $1.voicedMs }
    }
    state = .repeating
  }

  /// All but the last `voiceAheadMs` of voice of the trailing audio is the dropped piece's and is dropped; the rest is returned.
  private mutating func splitTrailing() -> [Held] {
    let audio = trailing ?? []
    trailing = nil
    var ahead = 0.0
    var split = audio.count
    while split > 0, ahead + audio[split - 1].voicedMs <= Rule.voiceAheadMs {
      ahead += audio[split - 1].voicedMs
      split -= 1
    }
    if split > 0 { drop([Piece(before: Array(audio[..<split]))]) }
    return Array(audio[split...])
  }

  /// Everything held, in order: the trailing audio's possible new voice, then the undecided pieces.
  private mutating func releaseAll() -> [Item] {
    splitTrailing().map(\.item) + release()
  }

  private mutating func release() -> [Item] {
    let pieces = pending
    pending = []
    if trailing == nil { heldSinceMs = .infinity }
    return pieces.flatMap { piece in piece.before.map(\.item) + (piece.text.map { [$0.item] } ?? []) + piece.after.map(\.item) }
  }

  private enum Step { case continued, restarted, none }

  /// Continues the run where it ended in the tail, or starts it again where the piece occurs whole.
  private mutating func extendRun(_ units: [String]) -> Step {
    let continued = runEnds.filter { tail[$0...].starts(with: units) }
    if !continued.isEmpty {
      runEnds = continued.map { $0 + units.count }
      runUnits += units
      return .continued
    }
    let starts = units.count > tail.count ? [] : (0...(tail.count - units.count)).filter { tail[$0...].starts(with: units) }
    guard !starts.isEmpty else { return .none }
    let restarted = pending.contains { $0.text != nil }
    runEnds = starts.map { $0 + units.count }
    runUnits = units
    return restarted ? .restarted : .continued
  }
}

/// The rule's constants and word units, shared by every `RotationRepeat` (generic types cannot hold static constants).
enum RotationRepeatRule {
  static let windowMs = 10_000.0
  /// Output text arrives in batches about a second apart; the batch before the handle counts as said after it.
  static let batchMs = 1000.0
  /// The old connection's most recent units kept for matching (about 30 s of speech).
  static let maxTailUnits = 120
  /// The shortest run that is clearly the same words.
  static let minRunWords = 3
  static let minRunHan = 4
  /// Longest a possible repeat waits for the next piece: output pieces come 1.0 s apart (p50) and 1.33 s (p95) over
  /// 1,651 gaps in the probe runs.
  static let holdMs = 1500.0
  /// A piece's voice started before its text by up to 830 ms in the probe runs (13 of 277 voiced onsets).
  static let voiceAheadMs = 850.0

  static func isHan(_ unit: String) -> Bool {
    unit.unicodeScalars.count == 1 && ScriptRuns.isHan(unit.unicodeScalars.first!)
  }

  /// At least `minRunWords` words or `minRunHan` Han characters, or the same share of a mix.
  static func isClear(_ units: [String]) -> Bool {
    let han = units.filter(isHan).count
    return Double(units.count - han) / Double(minRunWords) + Double(han) / Double(minRunHan) >= 1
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
