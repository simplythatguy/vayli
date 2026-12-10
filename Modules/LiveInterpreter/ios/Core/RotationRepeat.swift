import Foundation

/// The replacement connection saying again what the old one already said (docs/live-engine.md §1,
/// "Connection rotation"). A connection resumed from a handle translates again whatever was in flight
/// when that handle was taken, and the old connection, drained, says it too. Measured on deadline
/// rotations in the middle of a paragraph: "the kitchen and living room," twice (probe), and "on Sunday,
/// I'll probably sleep in … watch a movie together" twice (simulator).
///
/// A replacement output piece whose words (English) or Han characters start one contiguous run of what the old
/// connection said since the replacement's handle (at most `maxTailUnits`), or continue the run, is only a *possible*
/// repeat: the speaker may say the same words again ("I will wash the" after "I will wash the dishes." starts "I will
/// wash the clothes."). A piece starts a run anywhere in those words only if it is itself distinctive (two words or
/// three Han characters); otherwise only within `reachUnits` of their end, and never as one Han character alone
/// (council round 5, S-1). It is held back, with the audio that follows it, and every held piece stays provisional
/// until the run is confirmed as a replay: by reaching the end of what the old connection said (at least three words or
/// four Han characters) or by being long (five words or nine Han characters in order). Then all of them are dropped.
/// When a piece diverges, or the oldest held item has waited `holdMs`, everything held is delivered in order, so fresh
/// words are heard whole however the model batched them (Sol, round 5). The first piece that matches nothing ends the
/// filter, as does `windowMs` after the switch.
///
/// Matching words cannot tell a replay from a new sentence that begins the same way (Sol, round 6: old "I will wash the
/// dishes tonight.", fresh "I will wash the dishes" + " tomorrow."), nor from a paraphrase (council round 7: fresh 碗明天再刷吧
/// translated as "I will wash the dishes" + " tomorrow."). What can: a replay translates audio from before the switch,
/// which the replacement never transcribes (on every recorded rotation its first input piece continues where the old
/// connection's input stopped), while new words are transcribed by the replacement before they are translated (all 221
/// translation starts of the probe runs; on the nine hand-labelled runs every line's first translation piece came at
/// least 103 ms after the session's first transcript piece that could hold the line, 60 of 60). So a replay can be
/// confirmed only from output that arrived before the replacement's first input piece since the switch plus
/// `inputLeadMs`: once output arrives later than that, everything held is delivered and the filter ends. No word of the
/// input is compared.
///
/// The absence of an input transcript is not proof that output is old (council round 8, Sol Accuracy 1: fresh "Please
/// leave the door open" with its input 300 ms later). A run confirmed while the replacement has heard nothing is held,
/// text and voice, with everything after it, for `inputGraceMs` from the piece that confirmed it: an input piece with words
/// in that time delivers everything in order and ends the filter (a repeat may be heard); otherwise the run is dropped as a
/// replay and what came after it is decided as before.
///
/// Audio is cut only where it is positively a repeat's: between two dropped pieces, or after a dropped piece that ends
/// the run, less the last `voiceAheadMs` of voice before the next piece (a piece's voice can start before its text).
/// Voice before the replacement's first text waits for that text and shares its fate.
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
  /// When the replacement's first input piece since the switch arrived: output from `inputLeadMs` after it may translate
  /// new words, so nothing can be confirmed as a replay any more.
  private(set) var firstInputMs: Double?
  /// Where in `tail` the current run can end (exclusive), and its units.
  private var runEnds: [Int] = []
  private var runUnits: [String] = []
  /// The current run's pieces, oldest first, not yet decided; the last may still wait for its text.
  private var pending: [Piece] = []
  /// Audio after a piece dropped because the run reached the end of the old connection's words, until the next text.
  private var trailing: [Held]?
  private var heldSinceMs = Double.infinity
  private var sawText = false
  /// A run confirmed as a replay before the replacement's first input: when it was confirmed (as the filter saw it, and
  /// as the piece arrived), and the events that came after it, kept unprocessed until it is decided.
  private var unheard: (atMs: Double, receivedMs: Double, queued: [(event: ServerEvent, item: Item, receivedMs: Double, atMs: Double)])?
  /// The end (by arrival) of the last grace that passed with no input: what arrived before it was decided with that run.
  private var graceEndedMs = -Double.infinity

  init(switchedMs: Double, oldSaid pieces: [String]) {
    self.switchedMs = switchedMs
    for piece in pieces { oldSaid(piece) }
  }

  var isHolding: Bool { !pending.isEmpty || trailing != nil }

  /// When what is held must be decided at the latest: `holdMs` after the oldest item held, or `inputGraceMs` after a run
  /// confirmed before any input.
  var deadlineMs: Double { unheard.map { $0.atMs + Rule.inputGraceMs } ?? (isHolding ? heldSinceMs + Rule.holdMs : .infinity) }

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
    if let waiting = unheard {
      switch event {
      case .transcript(let kind, let text, _) where kind != .output && !Rule.units(text).isEmpty:
        if receivedMs - waiting.receivedMs <= Rule.inputGraceMs {
          // New speech heard in time: the run may be its translation. Everything held, in order, then the input.
          unheard = nil
          firstInputMs = receivedMs
          out += releaseAll() + waiting.queued.map(\.item)
          state = .done
          return out + [item]
        }
        out += dropUnheard()
      case .audio, .transcript(.output, _, _):
        unheard?.queued.append((event, item, receivedMs, atMs))
        return out
      default:
        return out + [item]
      }
    }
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
      if let first = firstInputMs, receivedMs >= first + Rule.inputLeadMs {
        // The replacement has heard new speech and this can be its translation.
        out += releaseAll()
        state = .done
        return out + [item]
      }
      return out + output(text, item: item, receivedMs: receivedMs, atMs: atMs)
    case .transcript(.input, let text, _), .transcript(.interimInput, let text, _):
      if firstInputMs == nil, !Rule.units(text).isEmpty { firstInputMs = receivedMs }
      return out + [item]
    default:
      return out + [item]
    }
  }

  /// Delivers what has waited `holdMs` with nothing following it; drops a run confirmed before any input once its grace has
  /// passed with no input.
  mutating func flush(atMs: Double) -> [Item] {
    guard isHolding, atMs >= deadlineMs else { return [] }
    if unheard != nil { return dropUnheard() + flush(atMs: atMs) }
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
    hold(atMs)
    return []
  }

  private mutating func hold(_ atMs: Double) {
    if heldSinceMs == .infinity { heldSinceMs = atMs }
  }

  /// The run confirmed before any input is a replay after all: dropped as it would have been at once, and the events that
  /// waited behind it go through the filter in order.
  private mutating func dropUnheard() -> [Item] {
    guard let waiting = unheard else { return [] }
    unheard = nil
    graceEndedMs = waiting.receivedMs + Rule.inputGraceMs
    dropRun(atMs: waiting.atMs)
    var out: [Item] = []
    for queued in waiting.queued { out += deliver(queued.event, item: queued.item, receivedMs: queued.receivedMs, atMs: queued.atMs) }
    return out
  }

  /// Drops the current run: all its pieces and the voice between them; its last piece's audio waits for what comes next,
  /// at most `holdMs` from `atMs`.
  private mutating func dropRun(atMs: Double) {
    var last = pending.removeLast()
    let after = last.after
    last.after = []
    drop(pending + [last])
    pending = []
    trailing = after
    heldSinceMs = atMs
  }

  private mutating func output(_ text: String, item: Item, receivedMs: Double, atMs: Double) -> [Item] {
    let units = Rule.units(text)
    if units.isEmpty {
      if trailing != nil { trailing!.append(Held(item: item, voicedMs: 0)) } else if !pending.isEmpty { addAudio(Held(item: item, voicedMs: 0)) } else { return [item] }
      hold(atMs)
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
    if step == .passed {
      // Words the old connection said, but not where a replay of them can start: delivered, the filter goes on.
      return out + releaseAll() + [item]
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
    hold(atMs)
    if Rule.isClear(runUnits), runEnds.contains(tail.count) || Rule.isLong(runUnits) {
      // The run reaches the end of what the old connection said, or is long: all of it is a replay, unless the replacement
      // has heard nothing yet and hears new words within the grace.
      if firstInputMs == nil, receivedMs > graceEndedMs {
        unheard = (atMs, receivedMs, [])
      } else {
        dropRun(atMs: atMs)
      }
    }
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
    // What carries no voice before that (silence, punctuation) is the dropped piece's.
    while split < audio.count, audio[split].voicedMs == 0 { split += 1 }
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
    heldSinceMs = .infinity
    return pieces.flatMap { piece in piece.before.map(\.item) + (piece.text.map { [$0.item] } ?? []) + piece.after.map(\.item) }
  }

  private enum Step { case continued, restarted, passed, none }

  /// Continues the run where it ended in the tail, or starts it again where the piece occurs whole and may start a run.
  /// `passed`: the piece occurs in the old words, but not where a run may start.
  private mutating func extendRun(_ units: [String]) -> Step {
    let continued = runEnds.filter { tail[$0...].starts(with: units) }
    if !continued.isEmpty {
      runEnds = continued.map { $0 + units.count }
      runUnits += units
      return .continued
    }
    let starts = units.count > tail.count ? [] : (0...(tail.count - units.count)).filter { tail[$0...].starts(with: units) }
    guard !starts.isEmpty else { return .none }
    let near = Rule.isFarStart(units) ? starts : starts.filter { tail.count - ($0 + units.count) <= Rule.reachUnits }
    guard !near.isEmpty, Rule.isStart(units) else {
      runEnds = []
      runUnits = []
      return .passed
    }
    let restarted = pending.contains { $0.text != nil }
    runEnds = near.map { $0 + units.count }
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
  /// Longest any held item waits, counted from the oldest held: output pieces come 1.0 s apart (p50) and 1.33 s (p95)
  /// over 1,651 gaps in the probe runs.
  static let holdMs = 1500.0
  /// A short piece starts a possible run only this close to the end of the old words (units after it): one more output
  /// piece, which carries at most 5 words or 6 Han units at p95 (979 and 864 pieces of the probe runs), is all that
  /// arrives within `holdMs` to take the run to the end.
  static let reachUnits = 6
  /// A piece's voice started before its text by up to 830 ms in the probe runs (13 of 277 voiced onsets).
  static let voiceAheadMs = 850.0
  /// Output that arrives this long after the replacement's first input piece can be the translation of new words: a line's
  /// first translation piece came at least 103 ms after the session's first transcript piece that could hold it (60 lines
  /// of the nine hand-labelled runs, `tracker/score.sh --parts --lags`; p50 about 1.3 s), and never before it (also 221 of
  /// 221 translation starts of the probe runs).
  static let inputLeadMs = 100.0
  /// How long a run confirmed before the replacement's first input waits for that input (council round 8, Sol Accuracy 1):
  /// output before its own input was never recorded (0 of 60 lines, 0 of 221 starts), so its input would be in the
  /// session's next input piece, and input pieces during speech came 1,001 ms apart at p50 and 1,200 ms at p95 (2,425 gaps
  /// under 3 s in the probe runs). Under `holdMs`. Every recorded replay came after its replacement's first input or in the
  /// same released batch behind it, so this changes none of them.
  static let inputGraceMs = 1200.0

  static func isHan(_ unit: String) -> Bool {
    unit.unicodeScalars.count == 1 && ScriptRuns.isHan(unit.unicodeScalars.first!)
  }

  /// At least `words` words or `han` Han characters, or the same share of a mix.
  static func atLeast(_ units: [String], words: Double, han: Double) -> Bool {
    let count = units.filter(isHan).count
    return Double(units.count - count) / words + Double(count) / han >= 1
  }

  /// The shortest run that is clearly the same words, when it reaches the end of the old words.
  static func isClear(_ units: [String]) -> Bool { atLeast(units, words: 3, han: 4) }
  /// A run this long is a replay wherever it ends. Four words would drop the fresh "I will wash the" of "I will wash the
  /// clothes." after "I will wash the dishes." (Sol, round 4); seven characters the fresh 我今天早上买了 of 我今天早上买了面包。
  /// after 我今天早上买了牛奶和鸡蛋。.
  static func isLong(_ units: [String]) -> Bool { atLeast(units, words: 5, han: 9) }
  /// A piece distinctive enough to start a run anywhere in the old words.
  static func isFarStart(_ units: [String]) -> Bool { atLeast(units, words: 2, han: 3) }
  /// The least that starts a run near their end: a word, or two Han characters (one alone is too common).
  static func isStart(_ units: [String]) -> Bool { atLeast(units, words: 1, han: 2) }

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
