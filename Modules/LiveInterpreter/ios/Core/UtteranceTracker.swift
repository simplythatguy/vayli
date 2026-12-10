import Foundation

/// Splits the continuous translation stream into utterances and assigns each transcript piece
/// and the first translated audio to the right one.
///
/// Live Translate sends no turn boundaries (measured: no turnComplete events), so utterances come
/// from microphone voice activity. Both sessions transcribe the speech; each one's text is kept and
/// `Utterance.sourceSession` picks which to show. Source text arrives 0.5–1.9 s after the words
/// (`sourcePlacement`), translation text 1.5–2.5 s after. All times are monotonic milliseconds.
final class UtteranceTracker {
  /// The earliest a line's first translation piece came after the line began, on the nine hand-labelled recorded runs
  /// (`tracker/score.sh --parts --lags`: 59 first pieces, both sessions; 885 ms 但我, then 1,022, 1,185, 1,204 ms; p50
  /// 2.0 s). A piece sooner than this after a line began cannot be that line's (`canBegin`).
  static let translationHeadMinMs = 850.0
  static let sourceSettleMs = 1500.0
  static let translationSettleMs = 2500.0
  static let emptyDiscardMs = 4000.0
  /// Captions arrive about once a second while someone talks. With none for this long the
  /// utterance has ended, even if voice activity could not say so (it is frozen while the
  /// loudspeaker plays).
  static let captionSilenceEndMs = 3000.0
  static let retainedCount = 200
  /// How long after its speech began a line still waiting for its translation is on time, while the session's lag is not
  /// known (session start, a new connection): a line's first translation text came 3.2 s after its speech at p95 over 147
  /// probe clips (6.8 s at most). Later than this, and when a newer line is on time, the line is overdue and the piece is
  /// undecided. 4 s against 5 s: the same on the nine labelled recorded runs, fewer skipped lines showing the next line's
  /// translation in 1,900 random constructed conversations (6 against 17 failing).
  static let onTimeMs = 4000.0
  /// Once the session's lag is known (`Lane.lagMs`), a line is on time up to that lag plus this.
  static let lagSlackMs = 2500.0
  /// A translation is at most this many units (words, Han characters) per unit of its source, plus `lengthSlackUnits`:
  /// it held for every line and sentence pair of the probe runs (360) except a source misheard as Japanese kana, which
  /// has no units and is not judged by length.
  static let maxLengthRatio = 2.6
  static let lengthSlackUnits = 1.0
  /// And at least this many units per source unit, less `lengthSlackUnits`, judged only where a whole translation can be:
  /// the line is one clause (no punctuation inside) and the translation's first sentence has ended. Whole translations of
  /// the probe runs (`tools/live-probe/length-pairs.ts`): English to Chinese at least 0.80 (83 pairs), Chinese to English
  /// at least 0.38 (42 pairs). A first sentence of a longer line can be far shorter (0.07), so no other line is judged.
  static let minLengthRatio: [String: Double] = ["zh": 0.5, "en": 0.25]
  /// A translation whose line the evidence does not yet decide waits for its first sentence end at most this long.
  static let undecidedHoldMs = 4000.0
  /// A sentence placed on no line keeps its next pieces there while they come within this of each other (output pieces
  /// come 1.0 s apart at p50, 1.75 s at p95 over 1,673 gaps in the probe runs).
  static let continuationGapMs = 3000.0
  /// The most lines in a row the skip reading may assume the model skipped (the constructed conversations include two).
  static let maxSkippedLines = 2
  /// After a translation placed on no line because a late line and a newer one both fit it, the next sentence is the
  /// late line's backlog (a stalled connection catching up) only when it comes within this of the last piece: between
  /// two lines' translations with the second already said, the probe runs show at most 2.5 s (15 cases).
  static let backlogGapMs = 3000.0
  /// An utterance closed without a translation waits this long after its speech for a late one at most (measured: 24.3 s).
  static let lateTranslationMs = 45_000.0
  /// The earliest a translation of new speech is taken to arrive, for timing records and the skip reading. The nine
  /// labelled runs have first pieces from 885 ms; the on-time test uses that (`translationHeadMinMs`, R8: at 1.2 s a reply
  /// 0.9 s after its line began found no owed line and was silenced as a read-back, council round 8, Opus 1).
  /// Voiced audio sooner than this after an utterance starts is still translating earlier words.
  static let minimumModelLatencyMs = 1200.0

  private let runId: String
  private var counter = 0
  private(set) var utterances: [Utterance] = []
  /// Utterances closed after waiting with no translation that a session still owes (it transcribed them in a
  /// language it translates): a late translation from that session still goes to them, in order.
  private var awaiting: Set<String> = []

  /// What one session's translation stream is doing. Everything that can leave a line owed is here, and each of these
  /// ends by itself: a held sentence at its end or after `undecidedHoldMs`; a sentence on no line at its end or a pause;
  /// the backlog question at the next sentence. So one odd event (a skipped line, a late translation, a rotation)
  /// cannot leave an owed line behind that decides the lines after it (council round 5, A-1).
  struct Lane {
    var connection = 0
    /// This connection's lag (from a line's speech to its first translation piece), from the latest line placed by
    /// evidence; nil on a new connection until one is.
    var lagMs: Double?
    /// A sentence whose line the evidence does not decide yet: its text, when it began and last grew, the late line it
    /// may translate (the oldest owed), the oldest newer owed line, and the newer lines on time it may translate.
    var undecided: Undecided?
    /// The sentence being sent went on no line; its next pieces follow it until it ends. `voiced`: its voice is heard.
    var nowhere: (voiced: Bool, lastMs: Double)?
    /// After an undecided sentence placed on no line: whether the next sentence is the late line's backlog.
    var backlog: Backlog?
    /// A read-back in progress: the line whose words the session is saying back.
    var readBack: (id: String, lastMs: Double)?
    /// A sentence that began with the opening of a line said in the session's own language while a line in the other
    /// language was owed: a read-back or that line's translation, decided when the sentence ends (`Opening`).
    var opening: Opening?
    /// A sentence in the words of a line said before in the session's own language, while a line in the other language
    /// is owed and on time: that line's translation (晚安。 said back as " Good night." after "Good night.") unless the
    /// session goes on to translate the owed line too (a read-back). Held off screen, its voice heard (`SaidAgain`).
    var saidAgain: SaidAgain?
    /// The last reply in the same words placed on its line (the line said before, the line it went on): the same words
    /// again right after are that reply once more (the first line said back late, then the reply's own translation).
    var replied: (line: String, owed: String)?
    /// A reply in the same words shown at its sentence end, before anything else came for its line (`holdReply`): taken
    /// back if the session's next sentence is that line's own, different translation. `text`: the line's translation then.
    var provisional: (owed: String, line: String, text: String)?
    /// A translation whose line depends on where this session's held source piece goes (`heldSources`): its text, when it
    /// began and last grew, and the time since the piece before it. Routed once that piece is placed.
    var waiting: (text: String, firstMs: Double, lastMs: Double, sinceLastMs: Double)?
    var lastPieceMs = -Double.infinity
    /// The session's last piece left a sentence open (text after its last sentence end).
    var midSentence = false
  }
  struct Undecided {
    var text: String
    let firstMs: Double
    var lastMs: Double
    let late: String
    let next: String
    let onTime: [String]
  }
  struct Opening {
    var text: String
    let firstMs: Double
    var lastMs: Double
    /// Since the piece before its first, for the backlog question if it is a translation.
    let sinceLastMs: Double
    /// The line it may say back.
    let line: String
    /// The line in the other language that was owed and on time when it began: the ownership rule decides (the whole line,
    /// or its opening of six words or eight Han characters), and the opening is decided by that line's horizon at the
    /// latest. Nil: the rule for a session with nothing owed (a run of the line).
    let owed: String?
  }
  /// What a reply in the same words as a line said before is decided by (`Lane.saidAgain`). Every read-back of the recorded
  /// runs that came while a line in the other language was owed and on time (ten: " Yeah,", " No way.", " Definitely.",
  /// 没错。, " How much?", " When?", " Oh no,", " 100%,", 几点来？, 多少钱？; `bun tools/live-probe/readbacks.ts`) was followed
  /// by the owed line's own translation, the next piece in nine of them (0.7-1.1 s later) and 7.2 s later in the tenth. A
  /// reply in the same words (晚安。 after "Good night.") is followed by nothing for the owed line: the session's next
  /// sentence is a newer line's.
  struct SaidAgain {
    var text: String
    let firstMs: Double
    var lastMs: Double
    let sinceLastMs: Double
    /// The line said before whose words it is.
    let line: String
    /// The owed line it translates unless that line also gets its own translation.
    let owed: String
    /// The same words again after the reply was placed: the line already shows them, so this only runs to its sentence end.
    var shown = false
  }
  struct Backlog {
    let late: String
    let lateLagMs: Double
    let next: String
    /// The line the sentence translated if the model skipped the late line (the oldest newer line it was on time for),
    /// and the lag that reading gives: passed with every older line unless the next sentence is the backlog.
    let through: String
    let throughLagMs: Double
    /// The sentence placed on no line, kept for the line the reading gives it (R8, council round 8, Opus 2: before, it
    /// stayed on no line and the skip reading left `through` without text): `through`'s when the skip reading is
    /// confirmed, the late line's when the stall reading is. `firstMs`, `lastMs`: its first and last pieces.
    var text: String
    let firstMs: Double
    var lastMs: Double
  }
  private(set) var lanes: [String: Lane] = [:]

  init(runId: String) {
    self.runId = runId
  }

  func utterance(id: String) -> Utterance? {
    utterances.first { $0.id == id }
  }

  @discardableResult
  func speechStarted(atMs: Double, sentAtMs: Double, sample: Int64) -> Utterance {
    counter += 1
    let utterance = Utterance(id: "\(runId)-\(counter)", speechStartMs: atMs, firstAudioSentMs: sentAtMs, startSample: sample)
    utterances.append(utterance)
    if utterances.count > Self.retainedCount { utterances.removeFirst(utterances.count - Self.retainedCount) }
    return utterance
  }

  func speechEnded(atMs: Double, sample: Int64) {
    guard let open = utterances.last(where: { $0.speechEndMs == nil }) else { return }
    open.speechEndMs = atMs
    open.endSample = sample
  }

  /// The id of the utterance the latest source piece (its last part, when it was split) went to.
  private(set) var lastSourceUtteranceId = ""
  /// Source text placed on lines since the engine last took it (`takeSourcePlacements`), in arrival order: a piece, its two
  /// parts when it was split, or a held piece once decided. The reaction guard reads source text by line from it.
  private var sourcePlacements: [(session: String, utteranceId: String, text: String, atMs: Double)] = []
  /// Per session: the utterance its latest source piece (its last part) went to, and when that piece came.
  private var lastSource: [String: (id: String, atMs: Double)] = [:]
  /// Per session: when its latest source piece arrived, wherever it went (or while it is held).
  private var lastSourceArrivalMs: [String: Double] = [:]
  /// Per session: the pieces held off screen between a line this session has nothing on and a newer line whose language is
  /// not known yet (`sourcePlacement`, step 4), in arrival order, each with its own arrival time. None is ever dropped: a
  /// second piece held while the first waits joins it (council round 7, Sol: it used to replace it).
  private var heldSources: [String: [(text: String, language: String, atMs: Double, older: String, newer: String)]] = [:]

  /// Where a source piece goes is decided from the lag between speech and its source text, measured on every recorded
  /// probe run whose audio can be rebuilt (`tests/swift/sourcelag`: 46 runs, the engine's voice activity over the audio
  /// that was sent; 392 line starts, 399 line ends, both sessions, both languages):
  /// - A line's first words came at least 647 ms after its speech began (p5 800 ms, p50 1.4-1.5 s, at most 3.2 s): a line
  ///   that began less than `sourceHeadMinMs` before a piece cannot be in it.
  static let sourceHeadMinMs = 600.0
  /// - A line's last words came 0.52-1.88 s after its speech ended (p50 1.0-1.1 s, p95 1.5 s; 2.96 s once, a session whose
  ///   transcript stalled): a line that ended more than `sourceTailMaxMs` before a piece is not in it.
  static let sourceTailMaxMs = 1900.0
  /// - A piece that came `sourcePassedMs` or more after a line ended held that line's last words, or an earlier piece did
  ///   (pieces after the line's end that did not hold them came at most 651 ms after it, 152 cases; 1.7 s in the stalled
  ///   run): once a session has sent such a piece, its later pieces are past that line.
  static let sourcePassedMs = 700.0
  /// - Speech carries at most 6 units (words, Han characters) per second of voice activity in the recordings (a 500 ms
  ///   真的吗); a line that ended holds at most 1 unit plus `maxUnitsPerSecond` per second of its speech in one session's
  ///   transcript, which leaves room for people faster than the recorded voices.
  static let maxUnitsPerSecond = 8.0
  /// A held piece waits at most this long for the newer line's language: a session sends a source piece about once a
  /// second while someone talks, so the next one has come by then.
  static let sourceHoldMs = 1500.0

  enum SourcePlacement {
    case parts([(Utterance, String)])
    case held(older: Utterance, newer: Utterance)
  }

  /// `connection`: which of the session's connections transcribed it (they change at a rotation). Returns what changed: one
  /// line, two when the piece was split between two lines, and a held piece this one decided (`sourcePlacement`).
  @discardableResult
  func source(text raw: String, language: String, sessionTarget: String, atMs: Double, connection: Int = 0) -> [TranscriptUpdate] {
    let text = TranscriptCleaner.clean(raw)
    guard !text.trimmingCharacters(in: .whitespaces).isEmpty else { return [] }
    lastSourceArrivalMs[sessionTarget] = max(lastSourceArrivalMs[sessionTarget] ?? -.infinity, atMs)
    var updates: [TranscriptUpdate] = []
    var next: (session: String, text: String, line: String)?
    switch sourcePlacement(text, session: sessionTarget, atMs: atMs) {
    case .held(let older, let newer):
      heldSources[sessionTarget, default: []].append((text, language, atMs, older.id, newer.id))
    case .parts(let parts):
      for (target, part) in parts {
        updates += place(source: part, on: target, language: language, session: sessionTarget, arrivedMs: atMs, nowMs: atMs)
      }
      next = parts.first.map { (sessionTarget, $0.1, $0.0.id) }
    }
    // A held piece decided by this one goes in front of it on the same line: only the last text of each line goes out, so
    // no update shows a line without its first words.
    let all = updates + decideHeldSources(nowMs: atMs, next: next)
    return all.enumerated().filter { index, update in
      !all[(index + 1)...].contains { $0.utteranceId == update.utteranceId && $0.role == update.role }
    }.map(\.element)
  }

  /// The source text placed since the last call, in arrival order.
  func takeSourcePlacements() -> [(session: String, utteranceId: String, text: String, atMs: Double)] {
    defer { sourcePlacements = [] }
    return sourcePlacements.sorted { $0.atMs < $1.atMs }
  }

  private func place(source text: String, on target: Utterance, language: String, session: String, arrivedMs: Double, nowMs: Double) -> [TranscriptUpdate] {
    sourcePlacements.append((session, target.id, text, arrivedMs))
    if (lastSource[session]?.atMs ?? -.infinity) <= arrivedMs {
      lastSource[session] = (target.id, arrivedMs)
      lastSourceUtteranceId = target.id
    }
    return appendSource(text, to: target, language: language, sessionTarget: session, arrivedMs: arrivedMs, nowMs: nowMs).map { [$0] } ?? []
  }

  /// A held piece is decided by the first of:
  /// - the session's next piece, when it went to the newer line and is in the held piece's language: the held piece goes
  ///   with it when that piece continues its sentence (the held piece has no sentence end and the next begins mid-clause: " She" + " is staying with us"), and to
  ///   the older line when the held piece ended its sentence or the next begins a new one (" Can" + " Please we…");
  /// - language: to the newer line once that line's language is known and is the piece's, to the older line when it is
  ///   another (" When?" + 这个星期六…), or to the newer line when the older one turns out to be in another language;
  /// - after `sourceHoldMs` from its own arrival with nothing to tell them apart, the newer line: a session transcribes in
  ///   order, and a line it sent nothing for is usually one it heard nothing in (an untranscribed reaction).
  /// A session's held pieces are decided oldest first, and one still undecided keeps the later ones waiting (their own
  /// bound comes later), so they reach their lines in the order they were said.
  private func decideHeldSources(nowMs: Double, next: (session: String, text: String, line: String)? = nil) -> [TranscriptUpdate] {
    var updates: [TranscriptUpdate] = []
    // Sessions in the order of their oldest held piece, so the result does not depend on how a dictionary is laid out.
    for (session, pieces) in heldSources.sorted(by: { ($0.value.first?.atMs ?? .infinity) < ($1.value.first?.atMs ?? .infinity) }) {
     for (index, held) in pieces.enumerated() {
      // Only the newest held piece is followed directly by the session's next piece.
      let next = index == pieces.count - 1 ? next : nil
      let family = Self.family(of: held.text)
      let older = utterance(id: held.older), newer = utterance(id: held.newer)
      let target: Utterance?
      let heldText = held.text.trimmingCharacters(in: .whitespacesAndNewlines)
      if let next, next.session == session, next.line == held.newer, let older, let newer, Self.family(of: next.text) == family,
         heldText.last.map(Self.sentenceEnds.contains) == true || Self.startsSentence(next.text) || Self.startsMidClause(next.text) {
        target = Self.startsMidClause(next.text) && heldText.last.map(Self.sentenceEnds.contains) != true ? newer : older
      } else if let newer, let known = newer.spokenFamily {
        target = known == family ? newer : older ?? newer
      } else if let older, let known = older.spokenFamily, known != family {
        target = newer ?? older
      } else if nowMs - held.atMs >= Self.sourceHoldMs || newer == nil {
        target = newer ?? older
      } else {
        target = nil
      }
      guard let target else { break }
      heldSources[session]?.removeFirst()
      if heldSources[session]?.isEmpty == true { heldSources[session] = nil }
      // Going to the older line, it splits as any piece does (`sourcePlacement`).
      if let older, let newer, target === older, let split = Self.split(held.text, older: older, newer: newer) {
        updates += place(source: split.head, on: older, language: held.language, session: session, arrivedMs: held.atMs, nowMs: nowMs)
        updates += place(source: split.rest, on: newer, language: held.language, session: session, arrivedMs: held.atMs, nowMs: nowMs)
      } else {
        updates += place(source: held.text, on: target, language: held.language, session: session, arrivedMs: held.atMs, nowMs: nowMs)
      }
     }
      // The session's translation that waited for its held pieces now goes where any would.
      if heldSources[session] == nil, let waiting = lanes[session]?.waiting {
        lanes[session]?.waiting = nil
        let ends = waiting.text.contains { Self.sentenceEnds.contains($0) }
        updates += route(waiting.text, sessionTarget: session, firstMs: waiting.firstMs, atMs: nowMs, ends: ends, sinceLastMs: waiting.sinceLastMs)
      }
    }
    return updates
  }

  /// Which line a source piece belongs to, in this order:
  /// 1. **Voice activity and the measured lag.** Candidates are the open lines that began at least `sourceHeadMinMs`
  ///    before the piece, ended no more than `sourceTailMaxMs` before it, that the session's previous piece had not
  ///    passed (`sourcePassedMs`), and whose speech is long enough for the words (`maxUnitsPerSecond`). One candidate is
  ///    the answer; with none, the newest line that began `sourceHeadMinMs` before (speech the voice detector missed, a
  ///    stalled transcript).
  /// 2. Between the older and the newer of two candidates (the older is the line the session's previous piece went to,
  ///    if it is a candidate): **continuation**. A piece that starts mid-clause (an English word in lower case) after the
  ///    older line's sentence (in this session's transcript) has not ended continues it.
  /// 3. **Language.** A piece in another language than one line's and the same as (or unknown for) the other goes there.
  /// 4. Otherwise it goes to the newer line when the older one's sentence (in this session's transcript) has ended, and
  ///    stays with the older one when it has not. When this session has nothing on the older line and nothing is known of
  ///    the newer line's language, the piece is held off screen until the newer line's language is known (the next piece,
  ///    about a second later): in the recordings such a piece was the older line's whole text (" When?" after a reply
  ///    that turned out Chinese) or the newer line's first words (" But I", " She" after reactions no session
  ///    transcribed), with the same timing.
  /// A piece that goes to the older line and holds a boundary (a sentence end followed by more words, else a change of
  /// script) is split there: what follows goes to the newer line, unless its language is not the newer line's. One
  /// transcript piece often ends one line and begins the next (" noodles? 好", "来? Her", "钱? The" in the recordings).
  private func sourcePlacement(_ text: String, session: String, atMs: Double) -> SourcePlacement {
    let open = utterances.filter { !$0.isSourceFinal }
    let previous = lastSource[session]
    let head = Self.boundary(in: text).map { String(text[..<$0]) } ?? text
    let headUnits = RotationRepeatRule.units(head).count
    let candidates = open.filter { line in
      // A line made for text without detected speech (`synthetic`) has no speech to hold the words, and no end.
      guard line.startSample >= 0, line.speechStartMs <= atMs - Self.sourceHeadMinMs else { return false }
      guard let end = line.speechEndMs else { return true }
      if atMs - end > Self.sourceTailMaxMs { return false }
      if let previous, previous.atMs >= end + Self.sourcePassedMs { return false }
      let held = RotationRepeatRule.units(line.sourceBySession[session] ?? "").count
      return Double(held + headUnits) <= 1 + Self.maxUnitsPerSecond * max(0, end - line.speechStartMs) / 1000
    }
    guard let newer = candidates.last else {
      return .parts([(open.last(where: { $0.speechStartMs <= atMs - Self.sourceHeadMinMs }) ?? open.last ?? synthetic(atMs: atMs), text)])
    }
    let previousLine = previous.flatMap { previous in candidates.first { $0.id == previous.id } }
    if candidates.count == 1 || previousLine === newer { return .parts([(newer, text)]) }
    let older = previousLine ?? candidates[candidates.count - 2]
    let olderText = (older.sourceBySession[session] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let olderOpen = !olderText.isEmpty && !Self.sentenceEnds.contains(olderText.last!)
    let headFamily = Self.family(of: head)
    let toOlder: Bool
    if olderOpen && Self.startsMidClause(head) {
      toOlder = true
    } else if let family = older.spokenFamily, family != headFamily, newer.spokenFamily.map({ $0 == headFamily }) ?? true {
      toOlder = false
    } else if let family = newer.spokenFamily, family != headFamily, older.spokenFamily.map({ $0 == headFamily }) ?? true {
      toOlder = true
    } else if olderText.isEmpty && newer.spokenFamily == nil {
      return .held(older: older, newer: newer)
    } else {
      toOlder = olderOpen
    }
    guard toOlder else { return .parts([(newer, text)]) }
    guard let split = Self.split(text, older: older, newer: newer) else { return .parts([(older, text)]) }
    return .parts([(older, split.head), (newer, split.rest)])
  }

  /// A piece going to the older of two lines, split at its boundary: what follows goes to the newer line, unless the newer
  /// line is known to be in another language than that part.
  private static func split(_ text: String, older: Utterance, newer: Utterance) -> (head: String, rest: String)? {
    guard let at = boundary(in: text) else { return nil }
    let rest = String(text[at...])
    guard newer.spokenFamily.map({ $0 == family(of: rest) }) ?? true else { return nil }
    return (String(text[..<at]), rest)
  }

  /// Where a source piece may be split between two lines: after its first sentence end that more words follow, else where
  /// its script changes (the start of its second script run).
  static func boundary(in text: String) -> String.Index? {
    if let end = text.indices.first(where: { sentenceEnds.contains(text[$0]) && !RotationRepeatRule.units(String(text[text.index(after: $0)...])).isEmpty }) {
      return text.index(after: end)
    }
    let runs = ScriptRuns.split(text)
    guard runs.count > 1 else { return nil }
    // The runs' texts joined are the text without its leading punctuation and spaces.
    return text.index(text.endIndex, offsetBy: -runs.dropFirst().reduce(0) { $0 + $1.text.count })
  }

  /// `zh` or `en`: the language a piece is in, or the language a mishearing most likely was.
  static func family(of text: String) -> String {
    SpokenLanguage.family(of: text) ?? SpokenLanguage.guess(fromMisheard: [text])
  }

  /// The piece begins a sentence: its first word is English with a capital, and not "I" (which has one anywhere).
  static func startsSentence(_ text: String) -> Bool {
    let word = text.trimmingCharacters(in: .whitespaces).prefix { $0.isLetter || $0 == "'" || $0 == "’" }
    guard let first = word.unicodeScalars.first, (0x41...0x5A).contains(first.value) else { return false }
    return !(word == "I" || word.hasPrefix("I'") || word.hasPrefix("I’"))
  }

  /// The piece begins inside a clause: its first word is English in lower case. (A capital, a digit or a Han character
  /// says nothing either way.)
  static func startsMidClause(_ text: String) -> Bool {
    guard let first = text.unicodeScalars.first(where: { CharacterSet.alphanumerics.contains($0) || ScriptRuns.isHan($0) }) else { return false }
    return (0x61...0x7A).contains(first.value)
  }

  /// Adds a source piece (or a part of one) to its utterance; the update to send, if what is shown changed.
  private func appendSource(_ text: String, to target: Utterance, language: String, sessionTarget: String, arrivedMs: Double, nowMs atMs: Double) -> TranscriptUpdate? {
    let shownBefore = target.source
    // In arrival order: a held piece is decided after a later one.
    var pieces = target.piecesBySession[sessionTarget] ?? []
    pieces.insert((text, arrivedMs), at: pieces.lastIndex { $0.atMs <= arrivedMs }.map { $0 + 1 } ?? 0)
    target.piecesBySession[sessionTarget] = pieces
    if !language.isEmpty { target.languageBySession[sessionTarget] = language }
    // The spoken language (`en`, `zh`, `zh-Hans`, `zh-Hant`), never a misheard language's label.
    let spoken = target.sourceLanguage
    if !spoken.isEmpty { target.language = spoken }
    // A translation taken before the spoken language was known, in that language, was a read-back.
    if !spoken.isEmpty, !target.translationSession.isEmpty, LanguageFamily.of(target.translationSession) == LanguageFamily.of(spoken) {
      target.translation = ""
      target.translationSession = ""
      target.translationLanguage = ""
    }
    target.sourceLastMs = max(target.sourceLastMs, arrivedMs)
    if target.source == shownBefore { return nil }
    return update(target, role: .source, isFinal: false, atMs: atMs)
  }

  /// Whether the latest translation piece was kept and its utterance's translation is usable (says
  /// something in the target's script). False: the piece was the session reading back the spoken
  /// language, the utterance already has the other session's translation, or the text so far is not in
  /// the target's script (a lone phonetic symbol). Its voice should not be heard.
  private(set) var lastTranslationUsable = true
  /// Translations placed on no line, and why the last piece was not placed (nil when it was): the engine logs both.
  private(set) var unplacedTranslations = 0
  private(set) var lastUnplaced: String?

  /// Per session: the utterance whose translation it is speaking (the last one it sent kept text for).
  private var voicing: [String: String] = [:]

  /// The utterance a session's audio belongs to now and how much of its translation text (UTF-16
  /// units of the trimmed text, as in the event) had arrived; nil before any kept text.
  func voicedText(sessionTarget: String) -> (utteranceId: String, textLength: Int)? {
    guard let id = voicing[sessionTarget], let utterance = utterance(id: id), utterance.isTranslationUsable else { return nil }
    let text = utterance.translation.trimmingCharacters(in: .whitespacesAndNewlines)
    return (id, text.utf16.count)
  }

  /// `connection`: which of the session's connections sent it. In order:
  /// - a piece of a held sentence joins it (`Lane.undecided`); a piece of a sentence on no line goes there too;
  /// - a piece in the session's own target language that says back a line spoken in it is a read-back: on no line, its
  ///   voice silenced;
  /// - the first sentence after an undecided one placed on no line is the late line's backlog or not (`Lane.backlog`);
  /// - otherwise `translationTarget` decides. A piece that belongs to no open utterance is placed nowhere with its voice
  ///   silenced; a piece whose line the evidence does not decide yet is held off screen (its voice is heard).
  func translation(text raw: String, language: String, sessionTarget: String, atMs: Double, connection: Int = 0) -> [TranscriptUpdate] {
    let text = SpokenLanguage.cleanTranslation(raw)
    guard !text.isEmpty else { return [] }
    lastUnplaced = nil
    var lane = lanes[sessionTarget] ?? Lane()
    if lane.connection != connection {
      lane.connection = connection
      lane.lagMs = nil
    }
    let sinceLastMs = atMs - lane.lastPieceMs
    let startsSentence = !lane.midSentence || sinceLastMs > Self.continuationGapMs
    lane.lastPieceMs = atMs
    lane.midSentence = text.last.map { !Self.sentenceEnds.contains($0) } ?? false
    lanes[sessionTarget] = lane
    let ends = text.contains { Self.sentenceEnds.contains($0) }
    if lanes[sessionTarget]?.waiting != nil {
      lanes[sessionTarget]?.waiting?.text += text
      lanes[sessionTarget]?.waiting?.lastMs = atMs
      lastTranslationUsable = true
      return []
    }
    if lanes[sessionTarget]?.undecided != nil {
      lanes[sessionTarget]?.undecided?.text += text
      lanes[sessionTarget]?.undecided?.lastMs = atMs
      lastTranslationUsable = true
      return decideUndecided(sessionTarget: sessionTarget, atMs: atMs, timedOut: false)
    }
    if lanes[sessionTarget]?.opening != nil {
      lanes[sessionTarget]?.opening?.text += text
      lanes[sessionTarget]?.opening?.lastMs = atMs
      lastTranslationUsable = true
      return decideOpening(sessionTarget: sessionTarget, atMs: atMs, timedOut: false)
    }
    var updates: [TranscriptUpdate] = []
    if startsSentence, lanes[sessionTarget]?.saidAgain == nil, let replied = lanes[sessionTarget]?.replied {
      lanes[sessionTarget]?.replied = nil
      let words = utterance(id: replied.line).map { Self.units($0.source, in: LanguageFamily.of(sessionTarget)) } ?? []
      if let owed = utterance(id: replied.owed), Self.readBackUnits(owed.translation) == words, !words.isEmpty,
         words.starts(with: Self.readBackUnits(text)) {
        lanes[sessionTarget]?.saidAgain = SaidAgain(text: text, firstMs: atMs, lastMs: atMs, sinceLastMs: sinceLastMs, line: replied.line, owed: replied.owed, shown: true)
        if text.contains(where: { Self.sentenceEnds.contains($0) }) { lanes[sessionTarget]?.saidAgain = nil }
        lastTranslationUsable = true
        return []
      }
    }
    if startsSentence, lanes[sessionTarget]?.saidAgain == nil, let shown = lanes[sessionTarget]?.provisional {
      lanes[sessionTarget]?.provisional = nil
      // The reply was shown early; a new sentence that is neither a newer line's nor the rest of the reply is the owed
      // line's own translation, so the reply was the earlier line said back: it is taken off the line (its voice was heard)
      // and this sentence goes where any would, normally onto that line.
      if let owed = utterance(id: shown.owed), let line = utterance(id: shown.line), owed.translation == shown.text,
         !canGoPast(owed, text: text, sessionTarget: sessionTarget, atMs: atMs), !Self.goesOn(owed, line, with: text, sessionTarget: sessionTarget) {
        takeBack(owed, sessionTarget: sessionTarget)
      }
    }
    if let held = lanes[sessionTarget]?.saidAgain {
      let words = utterance(id: held.line).map { Self.units($0.source, in: LanguageFamily.of(sessionTarget)) } ?? []
      if !startsSentence {
        // The sentence goes on in the line's words (" Good night" + "."): still held.
        if words.starts(with: Self.readBackUnits(held.text + text)) {
          var grown = held
          grown.text += text
          grown.lastMs = atMs
          // Words already shown end with their sentence (a reply shown early is then confirmed).
          if held.shown {
            let ended = text.contains(where: { Self.sentenceEnds.contains($0) })
            lanes[sessionTarget]?.saidAgain = ended ? nil : grown
            if ended { lanes[sessionTarget]?.provisional = nil }
            lastTranslationUsable = true
            return []
          }
          return holdReply(grown, sessionTarget: sessionTarget, atMs: atMs)
        }
        // It goes on in other words. When the owed line opens with the earlier line's words (its translation: 晚安，明天见。
        // after "Good night." was given as 晚安。) and the sentence still fits it by length, the reply goes on the line and
        // this piece follows it (" Good night," + " see you tomorrow."). Otherwise the owed line's own translation began
        // inside the sentence, and the words said again were a read-back (the recorded " Yeah," + " he said", " Oh no," +
        // " it stopped halfway": their voice was heard, their text is not shown). This piece goes where any would.
        lanes[sessionTarget]?.saidAgain = nil
        // The words already on the line, going on: the line's own translation (the copy placed first was the first line
        // said back). Its rest goes on that line after them; but a reply shown early (`Lane.provisional`) is replaced by this
        // whole sentence, the line's own translation with its opening (" Good night." shown, then " Good night," + " see you
        // tomorrow."; " I bought milk." shown, then " I" + " bought eggs." for 我买了鸡蛋。).
        if held.shown, let owed = utterance(id: held.owed) {
          lastTranslationUsable = true
          let provisional = lanes[sessionTarget]?.provisional
          lanes[sessionTarget]?.provisional = nil
          if let provisional, provisional.owed == owed.id, owed.translation == provisional.text {
            takeBack(owed, sessionTarget: sessionTarget)
            return place(held.text + text, on: owed, sessionTarget: sessionTarget, firstMs: held.firstMs, atMs: atMs, ends: ends)
          }
          return place(text, on: owed, sessionTarget: sessionTarget, firstMs: atMs, atMs: atMs, ends: ends)
        }
        if let owed = utterance(id: held.owed), let line = utterance(id: held.line), Self.opensWith(owed, line),
           Self.lengthUnits(held.text + text) <= Self.maxLengthRatio * Self.lengthUnits(owed.source) + Self.lengthSlackUnits {
          updates += placeReply(held, on: owed, sessionTarget: sessionTarget, atMs: atMs)
        }
      } else if !words.isEmpty, words == Self.readBackUnits(text) {
        // The same words again: the first was the line said back, this is the reply (" Good night." twice, the first line
        // said back before the answer's translation). Held in its place, from now.
        return holdReply(SaidAgain(text: text, firstMs: atMs, lastMs: atMs, sinceLastMs: sinceLastMs, line: held.line, owed: held.owed),
                         sessionTarget: sessionTarget, atMs: atMs)
      } else if !words.isEmpty, words.starts(with: Self.readBackUnits(text)) {
        // Their opening: the same words again in pieces, or an answer that opens like the line (明天上午 + 我不在。 after
        // 明天上午你在家吗？ was said back). Decided at its sentence end like any held opening; the first copy was the line
        // said back either way.
        lanes[sessionTarget]?.saidAgain = nil
        lanes[sessionTarget]?.opening = Opening(text: text, firstMs: atMs, lastMs: atMs, sinceLastMs: sinceLastMs, line: held.line, owed: held.owed)
        voicing[sessionTarget] = nil
        lastTranslationUsable = true
        return decideOpening(sessionTarget: sessionTarget, atMs: atMs, timedOut: false)
      } else if readBack(text, sessionTarget: sessionTarget, atMs: atMs, startsSentence: true) == nil {
        // A new sentence that is not itself a read-back decides it: when it can be a newer line's translation, nothing more
        // came for the owed line and the reply is that line's translation; when the owed line opens with the earlier line's
        // words, the reply is the opening of its translation and this sentence its rest (晚安，明天见，记得带上钥匙。: " Good
        // night." + " See you tomorrow, remember your keys.", council round 8, Sol UX 1); otherwise it is the owed line's
        // own, different translation, and the reply was a read-back (its voice was heard).
        lanes[sessionTarget]?.saidAgain = nil
        if let owed = utterance(id: held.owed),
           canGoPast(owed, text: text, sessionTarget: sessionTarget, atMs: atMs)
             || utterance(id: held.line).map({ Self.goesOn(owed, $0, with: text, sessionTarget: sessionTarget) }) == true {
          updates += placeReply(held, on: owed, sessionTarget: sessionTarget, atMs: atMs)
        }
      }
    }
    if let nowhere = lane.nowhere, sinceLastMs <= Self.continuationGapMs {
      lanes[sessionTarget]?.nowhere = ends ? nil : (nowhere.voiced, atMs)
      // The rest of a sentence the backlog question keeps (`Backlog.text`).
      if nowhere.voiced, lanes[sessionTarget]?.backlog != nil {
        lanes[sessionTarget]?.backlog?.text += text
        lanes[sessionTarget]?.backlog?.lastMs = atMs
      }
      lastTranslationUsable = nowhere.voiced
      return updates
    }
    lanes[sessionTarget]?.nowhere = nil
    switch readBack(text, sessionTarget: sessionTarget, atMs: atMs, startsSentence: startsSentence) {
    case .line(let line):
      lanes[sessionTarget]?.readBack = (line.id, atMs)
      voicing[sessionTarget] = nil
      lastTranslationUsable = false
      lastUnplaced = "read-back of a line said in the session's own language; voice silenced"
      return updates
    case .saidAgain(let line, let owed):
      lanes[sessionTarget]?.readBack = nil
      voicing[sessionTarget] = nil
      return updates + holdReply(SaidAgain(text: text, firstMs: atMs, lastMs: atMs, sinceLastMs: sinceLastMs, line: line.id, owed: owed.id),
                                 sessionTarget: sessionTarget, atMs: atMs)
    case .opening(let line, let owed):
      lanes[sessionTarget]?.readBack = nil
      lanes[sessionTarget]?.opening = Opening(text: text, firstMs: atMs, lastMs: atMs, sinceLastMs: sinceLastMs, line: line.id, owed: owed?.id)
      voicing[sessionTarget] = nil
      lastTranslationUsable = true
      return updates + decideOpening(sessionTarget: sessionTarget, atMs: atMs, timedOut: false)
    case nil:
      lanes[sessionTarget]?.readBack = nil
      return updates + route(text, sessionTarget: sessionTarget, firstMs: atMs, atMs: atMs, ends: ends, sinceLastMs: sinceLastMs)
    }
  }

  /// Puts a reply in the same words on its line. When the line already shows those words (the reply came again after it was
  /// placed), nothing is added: its voice was heard twice, its text is shown once.
  private func placeReply(_ held: SaidAgain, on owed: Utterance, sessionTarget: String, atMs: Double) -> [TranscriptUpdate] {
    let words = utterance(id: held.line).map { Self.units($0.source, in: LanguageFamily.of(sessionTarget)) } ?? []
    lanes[sessionTarget]?.replied = (held.line, owed.id)
    if !owed.translation.isEmpty, Self.readBackUnits(owed.translation) == words {
      voicing[sessionTarget] = owed.id
      return []
    }
    return place(held.text, on: owed, sessionTarget: sessionTarget, firstMs: held.firstMs, atMs: atMs, ends: held.text.contains { Self.sentenceEnds.contains($0) })
  }

  /// Holds a reply in the same words (`Lane.saidAgain`), its voice heard, or shows it at once when nothing else can own it:
  /// its sentence has ended, the owed line's speech has ended and so has the sentence of this session's transcript of it
  /// (so the length test sees the whole line: the recorded read-back 没错。 came 131 ms after " Could you let…" ended,
  /// with only " Could you let" transcribed), it can be that line's whole translation (`fitsWhole`), and no newer line is
  /// owed. Before R8 such a reply waited for the owed line's horizon, about 3 s after its voice (council
  /// round 8, Opus 3). It is taken back if the session's next sentence is that line's own, different translation
  /// (`Lane.provisional`).
  private func holdReply(_ held: SaidAgain, sessionTarget: String, atMs: Double) -> [TranscriptUpdate] {
    lastTranslationUsable = true
    guard !held.shown, held.text.contains(where: { Self.sentenceEnds.contains($0) }), let owed = utterance(id: held.owed),
          owed.translation.isEmpty, (owed.sourceBySession[sessionTarget] ?? "").trimmingCharacters(in: .whitespacesAndNewlines).last.map(Self.sentenceEnds.contains) == true,
          fitsWhole(owed, translation: held.text), !utterances.contains(where: {
            $0.speechStartMs > owed.speechStartMs && translates($0, session: sessionTarget) && owes($0, session: sessionTarget) && $0.translation.isEmpty
          }) else {
      lanes[sessionTarget]?.saidAgain = held
      return []
    }
    lanes[sessionTarget]?.saidAgain = nil
    let updates = placeReply(held, on: owed, sessionTarget: sessionTarget, atMs: atMs)
    lanes[sessionTarget]?.provisional = (owed.id, held.line, owed.translation)
    return updates
  }

  /// Takes a reply shown early off its line (its voice was heard), and reopens the line for its own translation: it may
  /// have closed (`translationSettleMs`) before that came.
  private func takeBack(_ owed: Utterance, sessionTarget: String) {
    owed.translation = ""
    owed.translationSession = ""
    owed.translationLanguage = ""
    owed.translationFirstMs = nil
    owed.isTranslationFinal = false
    if voicing[sessionTarget] == owed.id { voicing[sessionTarget] = nil }
  }

  /// Whether the owed line opens with the words the earlier line was given in its language (its translation): a reply that
  /// says those words back (晚安，明天见… after "Good night." was given as 晚安。), so a reply in the earlier line's words
  /// translates its opening and what the session says next is the rest.
  static func opensWith(_ owed: Utterance, _ line: Utterance) -> Bool {
    guard let family = owed.spokenFamily else { return false }
    let heard = units(line.translation, in: family)
    return !heard.isEmpty && units(owed.source, in: family).starts(with: heard)
  }

  /// Whether a new sentence is the rest of a reply in the earlier line's words: the owed line opens with those words
  /// (`opensWith`), and the sentence does not begin with them again (" Good night, see you tomorrow." after " Good night."
  /// is the line's own translation, opening included; the first copy was the earlier line said back).
  static func goesOn(_ owed: Utterance, _ line: Utterance, with sentence: String, sessionTarget: String) -> Bool {
    opensWith(owed, line) && !readBackUnits(sentence).starts(with: units(line.source, in: LanguageFamily.of(sessionTarget)))
  }

  /// Whether a new sentence of this session at `atMs` can go past `owed` (its translation so far a finished sentence) to a
  /// newer line: one it owes, has no translation for, that the sentence fits, and that it can have begun (`canBegin`).
  private func canGoPast(_ owed: Utterance, text: String, sessionTarget: String, atMs: Double) -> Bool {
    utterances.contains {
      $0.speechStartMs > owed.speechStartMs && translates($0, session: sessionTarget) && owes($0, session: sessionTarget)
        && $0.translation.isEmpty && canBegin($0, sessionTarget: sessionTarget, atMs: atMs) && fits($0, translation: text)
    }
  }

  /// A piece at `atMs` can be the first of the line's translation: the line began at least `translationHeadMinMs` before,
  /// and the session has sent source text since the line's first words could be in it (`sourceHeadMinMs` after it began; a
  /// session translates what it has transcribed: all 221 translation starts of the probe runs came after the session's
  /// own transcript of the line). Counted by arrival, wherever the source piece went, so a misplaced or held piece counts.
  private func canBegin(_ line: Utterance, sessionTarget: String, atMs: Double) -> Bool {
    atMs - line.speechStartMs >= Self.translationHeadMinMs
      && (lastSourceArrivalMs[sessionTarget] ?? -.infinity) >= line.speechStartMs + Self.sourceHeadMinMs
  }

  /// The latest a reply in the same words or a held opening waits for: the owed line's horizon (`horizon`), when that is
  /// sooner than `undecidedHoldMs` after its first piece.
  private func owedDeadline(_ owed: String?, sessionTarget: String) -> Double? {
    owed.flatMap(utterance(id:)).map { $0.speechStartMs + horizon(sessionTarget) }
  }

  /// Where a sentence that is not a read-back goes: the backlog question first (`Lane.backlog`), then `translationTarget`.
  /// `firstMs`: when its first piece came (a held sentence's is earlier than `atMs`).
  private func route(_ text: String, sessionTarget: String, firstMs: Double, atMs: Double, ends: Bool, sinceLastMs: Double) -> [TranscriptUpdate] {
    var updates: [TranscriptUpdate] = []
    let lane = lanes[sessionTarget] ?? Lane()
    if let backlog = lane.backlog {
      lanes[sessionTarget]?.backlog = nil
      if let next = utterance(id: backlog.next), let through = utterance(id: backlog.through) {
        // The skip reading: this sentence is the next owed line after `through`, at the lag that reading gave.
        let afterThrough = utterances.first {
          $0.speechStartMs > through.speechStartMs && $0.translation.isEmpty && owes($0, session: sessionTarget)
        }
        // It means the model skipped every owed line from the late one to `through`; more than two skipped lines in a
        // row is read as one stall instead.
        let skipped = utterances.filter {
          $0.speechStartMs >= late(backlog)?.speechStartMs ?? .infinity && $0.speechStartMs < through.speechStartMs && owes($0, session: sessionTarget)
        }.count
        // Both lags of that reading must be the connection's usual one (its known lag, else the first of them).
        let usual = lane.lagMs ?? backlog.throughLagMs
        let skipFits = skipped <= Self.maxSkippedLines && abs(backlog.throughLagMs - usual) <= Self.lagSlackMs / 2 && afterThrough.map {
          firstMs - $0.speechStartMs >= Self.minimumModelLatencyMs && abs((firstMs - $0.speechStartMs) - usual) <= Self.lagSlackMs / 2
            && fits($0, translation: text)
        } ?? false
        // The stall reading: the output runs ahead of the speech (its lag on the next line is shorter than on the late
        // one), which only a stalled connection catching up does.
        if !skipFits, next.translation.isEmpty, !next.isTranslationFinal || awaiting.contains(next.id),
           sinceLastMs <= Self.backlogGapMs, firstMs - next.speechStartMs < backlog.lateLagMs - 1000, fits(next, translation: text) {
          // The held sentence was the late line's own, late: it goes there (a closed line, closed again).
          if let late = late(backlog), late.translation.isEmpty, translates(late, session: sessionTarget) {
            updates += place(backlog.text, on: late, sessionTarget: sessionTarget, firstMs: backlog.firstMs, atMs: atMs, ends: true, learnsLag: false)
            if late.isTranslationFinal { updates += closeTranslation(late, atMs: atMs) }
          }
          return updates + pass(before: next, session: sessionTarget, atMs: atMs) + place(text, on: next, sessionTarget: sessionTarget, firstMs: firstMs, atMs: atMs, ends: ends)
        }
        // Otherwise the model skipped the late line and the held sentence was `through`'s: confirmed by this sentence
        // (`skipFits`), it goes there; with neither reading confirmed it stays on no line.
        if skipFits { updates += placeSkipped(backlog, on: through, sessionTarget: sessionTarget, atMs: atMs) }
        updates += pass(through: through, session: sessionTarget, atMs: atMs)
      }
    }
    switch translationTarget(text: text, sessionTarget: sessionTarget, atMs: firstMs, closing: &updates) {
    case .waitForSource:
      lanes[sessionTarget]?.waiting = (text, firstMs, atMs, sinceLastMs)
      voicing[sessionTarget] = nil
      lastTranslationUsable = true
      return updates
    case .none:
      lastTranslationUsable = false
      unplacedTranslations += 1
      lastUnplaced = "no open line in another language; voice silenced"
      if !ends { lanes[sessionTarget]?.nowhere = (false, atMs) }
      return updates
    case .undecided(let late, let next, let onTime):
      lanes[sessionTarget]?.undecided = Undecided(text: text, firstMs: firstMs, lastMs: atMs, late: late.id, next: next.id, onTime: onTime.map(\.id))
      voicing[sessionTarget] = nil
      lastTranslationUsable = true
      updates += decideUndecided(sessionTarget: sessionTarget, atMs: atMs, timedOut: false)
      return updates
    case .line(let target):
      // A first piece placed by order while a newer owed line was on time too says nothing sure about the lag.
      let sure = !target.translation.isEmpty || !utterances.contains {
        $0.speechStartMs > target.speechStartMs && $0.translation.isEmpty && owes($0, session: sessionTarget) && isOnTime($0, sessionTarget, firstMs)
      }
      updates += place(text, on: target, sessionTarget: sessionTarget, firstMs: firstMs, atMs: atMs, ends: ends, learnsLag: sure)
      return updates
    }
  }

  /// Appends translation text to its utterance. One translation per utterance, into the language not spoken: text in the
  /// spoken language is a read-back, and a second session's text would mix two languages into one line. The first piece
  /// of a line sets the connection's lag, unless `learnsLag` is false.
  private func place(_ text: String, on target: Utterance, sessionTarget: String, firstMs: Double, atMs: Double, ends: Bool,
                     learnsLag: Bool = true) -> [TranscriptUpdate] {
    let readBack = target.spokenFamily == LanguageFamily.of(sessionTarget)
    let otherStream = !target.translationSession.isEmpty && target.translationSession != sessionTarget
    if readBack || otherStream {
      lastTranslationUsable = false
      if !ends { lanes[sessionTarget]?.nowhere = (false, atMs) }
      return []
    }
    if target.translation.isEmpty {
      if target.isTranslationFinal, awaiting.remove(target.id) != nil { target.isTranslationFinal = false }
      target.translationFirstMs = firstMs
      if learnsLag { lanes[sessionTarget]?.lagMs = firstMs - target.speechStartMs }
    }
    target.translation += text
    target.translationSession = sessionTarget
    target.translationLanguage = sessionTarget
    target.translationLastMs = atMs
    lastTranslationUsable = target.isTranslationUsable
    voicing[sessionTarget] = target.id
    return update(target, role: .translation, isFinal: false, atMs: atMs).map { [$0] } ?? []
  }

  private func late(_ backlog: Backlog) -> Utterance? { utterance(id: backlog.late) }

  /// The sentence the backlog question kept, on the line the skip reading gives it, when that line is still waiting for it.
  private func placeSkipped(_ backlog: Backlog, on through: Utterance, sessionTarget: String, atMs: Double) -> [TranscriptUpdate] {
    guard through.translation.isEmpty, !through.isTranslationFinal || awaiting.contains(through.id) else { return [] }
    return place(backlog.text, on: through, sessionTarget: sessionTarget, firstMs: backlog.firstMs, atMs: atMs,
                 ends: backlog.text.contains { Self.sentenceEnds.contains($0) }, learnsLag: false)
  }

  /// The backlog question with no next sentence: a stalled connection catching up sends the late line's backlog within
  /// `backlogGapMs` (the stall reading needs it), so once that has passed the held sentence was `through`'s, at the
  /// connection's usual lag (its known lag, else the held sentence's own) and with at most `maxSkippedLines` skipped.
  private func settleBacklog(sessionTarget: String, nowMs: Double) -> [TranscriptUpdate] {
    guard let lane = lanes[sessionTarget], let backlog = lane.backlog, lane.nowhere == nil, lane.undecided == nil,
          nowMs - backlog.lastMs > Self.backlogGapMs else { return [] }
    lanes[sessionTarget]?.backlog = nil
    guard let through = utterance(id: backlog.through) else { return [] }
    let skipped = utterances.filter {
      $0.speechStartMs >= late(backlog)?.speechStartMs ?? .infinity && $0.speechStartMs < through.speechStartMs && owes($0, session: sessionTarget)
    }.count
    guard skipped <= Self.maxSkippedLines, abs(backlog.throughLagMs - (lane.lagMs ?? backlog.throughLagMs)) <= Self.lagSlackMs / 2 else { return [] }
    return placeSkipped(backlog, on: through, sessionTarget: sessionTarget, atMs: nowMs)
  }

  /// Lines the session no longer owes: every line it translates (in a language other than its target) older than `line`
  /// (`before`), or up to and including it (`through`). Closed, and no longer awaited. A line in the session's own target
  /// language is the other session's to translate, and only that session's output can retire it (council round 6, Sol 1).
  private func pass(before line: Utterance, session: String, atMs: Double) -> [TranscriptUpdate] {
    pass(session: session, atMs: atMs) { $0.speechStartMs < line.speechStartMs && $0 !== line }
  }
  private func pass(through line: Utterance, session: String, atMs: Double) -> [TranscriptUpdate] {
    pass(session: session, atMs: atMs) { $0.speechStartMs <= line.speechStartMs }
  }
  private func pass(session: String, atMs: Double, _ older: (Utterance) -> Bool) -> [TranscriptUpdate] {
    var updates: [TranscriptUpdate] = []
    for utterance in utterances where older(utterance) && translates(utterance, session: session) && utterance.translation.isEmpty
      && (!utterance.isTranslationFinal || awaiting.contains(utterance.id)) {
      awaiting.remove(utterance.id)
      if !utterance.isTranslationFinal { updates += closeTranslation(utterance, atMs: atMs) }
    }
    return updates
  }

  /// Decides a held translation once its first sentence is complete (or it waited `undecidedHoldMs`): the one candidate
  /// its length and question mark fit gets it, and the owed lines before it are passed over. Otherwise it is placed on no
  /// line (its voice was heard; the lines show no translation for it), the late line is passed over, and the next
  /// sentence settles the rest (`Lane.backlog`).
  private func decideUndecided(sessionTarget: String, atMs: Double, timedOut: Bool) -> [TranscriptUpdate] {
    guard let held = lanes[sessionTarget]?.undecided else { return [] }
    let ends = held.text.contains { Self.sentenceEnds.contains($0) }
    guard ends || timedOut || atMs - held.firstMs >= Self.undecidedHoldMs else { return [] }
    lanes[sessionTarget]?.undecided = nil
    let candidates = ([held.late] + held.onTime).compactMap { utterance(id: $0) }.filter { $0.translation.isEmpty }
    var fitting = candidates.filter { fits($0, translation: held.text) }
    let agreeing = fitting.filter { Self.agreesOnQuestion($0.source, held.text) != false }
    if agreeing.count == 1 { fitting = agreeing }
    if fitting.count == 1, let target = fitting.first {
      return pass(before: target, session: sessionTarget, atMs: atMs) + place(held.text, on: target, sessionTarget: sessionTarget, firstMs: held.firstMs, atMs: atMs, ends: true)
    }
    unplacedTranslations += 1
    lastUnplaced = "\(candidates.count) lines fit equally (a skipped line or a stalled connection); placed on none, voice heard"
    if !ends { lanes[sessionTarget]?.nowhere = (true, held.lastMs) }
    var updates: [TranscriptUpdate] = []
    if let late = utterance(id: held.late) {
      updates += pass(through: late, session: sessionTarget, atMs: atMs)
      if let next = utterance(id: held.next), let through = held.onTime.first.flatMap(utterance(id:)) {
        lanes[sessionTarget]?.backlog = Backlog(late: late.id, lateLagMs: held.firstMs - late.speechStartMs, next: next.id,
                                                through: through.id, throughLagMs: held.firstMs - through.speechStartMs,
                                                text: held.text, firstMs: held.firstMs, lastMs: held.lastMs)
      }
    }
    return updates
  }

  /// Decides a held opening once its first sentence is complete (or it waited `undecidedHoldMs`): a read-back if that
  /// sentence is the whole of the line it began like (and asks if the line asked), or its opening of at least six words
  /// or eight Han characters; otherwise it goes where any sentence goes. Its voice was heard meanwhile.
  private func decideOpening(sessionTarget: String, atMs: Double, timedOut: Bool) -> [TranscriptUpdate] {
    guard let held = lanes[sessionTarget]?.opening else { return [] }
    let end = held.text.firstIndex { Self.sentenceEnds.contains($0) }
    guard end != nil || timedOut || atMs - held.firstMs >= Self.undecidedHoldMs
      || atMs >= owedDeadline(held.owed, sessionTarget: sessionTarget) ?? .infinity else { return [] }
    lanes[sessionTarget]?.opening = nil
    let sentence = Self.readBackUnits(end.map { String(held.text[...$0]) } ?? held.text)
    if let line = utterance(id: held.line) {
      let family = LanguageFamily.of(sessionTarget)
      let words = Self.units(line.source, in: family)
      let whole = sentence == words && Self.agreesOnQuestion(line.source, held.text) != false
      // The whole of a line said before the owed one, that asks if the owed line asks: a reply in the same words or a
      // read-back, decided by what the session sends next (`Lane.saidAgain`).
      if whole, let owed = held.owed.flatMap(utterance(id:)), owed.translation.isEmpty,
         Self.agreesOnQuestion(owed.source, held.text) != false {
        return holdReply(SaidAgain(text: held.text, firstMs: held.firstMs, lastMs: held.lastMs, sinceLastMs: held.sinceLastMs, line: line.id, owed: owed.id),
                         sessionTarget: sessionTarget, atMs: atMs)
      }
      let readBack = held.owed != nil
        ? whole || (words.starts(with: sentence) && RotationRepeatRule.atLeast(sentence, words: 6, han: 8))
        : sentence == words || (sentence.count >= Self.shortestRun(family) && Self.contains(words, sentence))
          || (sentence.count >= 3 && Self.inOrder(sentence, within: words) >= sentence.count - 1)
      if readBack {
        if end == nil { lanes[sessionTarget]?.readBack = (line.id, atMs) }
        lastTranslationUsable = false
        lastUnplaced = "read-back of a line said in the session's own language (decided at its sentence end)"
        return []
      }
    }
    lastTranslationUsable = true
    return route(held.text, sessionTarget: sessionTarget, firstMs: held.firstMs, atMs: atMs, ends: end != nil, sinceLastMs: held.sinceLastMs)
  }

  static let sentenceEnds: Set<Character> = ["。", "！", "？", ".", "!", "?"]

  /// Whether a translation's first sentence and the line's first sentence both ask or both state (213 of 213 sentence
  /// pairs of the probe runs); nil when either sentence has not ended.
  static func agreesOnQuestion(_ source: String, _ translation: String) -> Bool? {
    guard let sourceEnd = source.firstIndex(where: { sentenceEnds.contains($0) }),
          let translationEnd = translation.firstIndex(where: { sentenceEnds.contains($0) }) else { return nil }
    return "?？".contains(source[sourceEnd]) == "?？".contains(translation[translationEnd])
  }

  /// Words and Han characters.
  static func lengthUnits(_ text: String) -> Double {
    Double(RotationRepeatRule.units(text).count)
  }

  /// Whether `translation` can be (the start of) the utterance's translation by length. A source still being transcribed
  /// can grow, so only a final one rules a line out: too long for it, or, for a line of one clause, a complete first
  /// sentence too short to be its whole translation.
  private func fits(_ utterance: Utterance, translation: String) -> Bool {
    let source = Self.lengthUnits(utterance.source)
    guard utterance.isSourceFinal, source > 0 else { return true }
    if Self.lengthUnits(translation) > Self.maxLengthRatio * source + Self.lengthSlackUnits { return false }
    let clause = utterance.source.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "。！？.!?,，;；"))
    guard !clause.contains(where: { "。！？.!?,，;；".contains($0) }),
          let end = translation.firstIndex(where: { Self.sentenceEnds.contains($0) }),
          let spoken = utterance.spokenFamily, let ratio = Self.minLengthRatio[spoken == "zh" ? "en" : "zh"] else { return true }
    return Self.lengthUnits(String(translation[...end])) >= ratio * source - Self.lengthSlackUnits
  }

  /// Whether `translation` can be the whole of the line's translation: the line's speech has ended, and by length, whatever
  /// the line's clauses, at most
  /// `maxLengthRatio` and at least `minLengthRatio` units per unit of what has been transcribed of it, with
  /// `lengthSlackUnits` either way. A reply in the same words that nothing else decided is all the session said for its
  /// line, so it is shown only within the whole-translation bounds (`holdReply`, and at the owed line's horizon);
  /// read-backs while a line was owed were mostly far shorter than its translation (" When?" for 这个星期六开业，会有很多人。,
  /// 12 Han characters). Since R8 a reply is held, its voice heard, while the owed line is still being spoken (R7 silenced
  /// it then, which lost the opening of a real reply: council round 8, Sol UX 1 and Opus 1).
  private func fitsWhole(_ utterance: Utterance, translation: String) -> Bool {
    // Only a line whose speech has ended has a whole translation to compare with.
    guard utterance.speechEndMs != nil else { return false }
    let source = Self.lengthUnits(utterance.source)
    guard source > 0, let spoken = utterance.spokenFamily, let ratio = Self.minLengthRatio[spoken == "zh" ? "en" : "zh"] else { return true }
    let units = Self.lengthUnits(translation)
    return units <= Self.maxLengthRatio * source + Self.lengthSlackUnits && units >= ratio * source - Self.lengthSlackUnits
  }

  /// The line a piece says back: the piece is in the session's own target language, and its words are a run of the words
  /// of a line spoken in that language that the session has not passed (it translates in order) and that the piece is on
  /// time for, as a translation would be (`horizon`). A read-back in progress continues with any run of the same line. A
  /// new read-back starts a sentence of the session's output, and what it needs depends on ownership first:
  /// - When a line in the other language is owed by this session, on time and fits the piece (`owedOnTime`), the piece is
  ///   that line's translation unless it is the whole of a line said before that owed line (and asks if the line asked,
  ///   states if it stated), or the opening of one, at least six words or eight Han characters, with nothing else (council
  ///   round 6, UX-1 and Sol 2: an answer reuses its question's words, "I ate." after 你吃饭了吗？). In the probe runs every
  ///   read-back that came while such a line was owed was a whole short line (" Yeah,", " No way.", " Definitely.", 没错。,
  ///   " How much?", " When?", each said before the owed line). Read-backs of longer lines (none of them while a line was
  ///   owed) began with the line's opening: 4 words or 4-5 Han characters (" My cousin is coming", 我刚下班，, 他说明天,
  ///   你明天上午), once 16 characters. An answer can begin with the question's opening just as well (明天上午 + 我不在。 after
  ///   明天上午你在家吗？), so only an opening longer than both is taken as a read-back here. An answer's translation adds
  ///   what the question did not say (" Yes,", "I", 我, 对) or repeats a part from inside it (a number).
  /// - Otherwise: the whole line, or a run of two words or three Han characters, or all but one of three or more units in
  ///   order (a contraction).
  enum ReadBack {
    case line(Utterance)
    /// The whole of a line said before the owed line: that line's translation unless the session goes on to translate the
    /// owed line too (`Lane.saidAgain`).
    case saidAgain(Utterance, owed: Utterance)
    /// The piece opens a line said before: decided at its sentence end (`Lane.opening`). `owed`: the line in the other
    /// language that was owed and on time.
    case opening(Utterance, owed: Utterance?)
  }

  /// A read-back usually begins while its line is recent (`horizon`); a long line's (at least 4 words or 5 Han characters)
  /// was said back as late as 6.9 s after the line ended in the recordings (ack-questions: the English session, 10 s behind,
  /// said back " My cousin is coming to visit this weekend." and " She's staying with us for two nights."; ack-zh-spaced:
  /// 他说明天… 1.7 s after its line ended, 4.5 s after it began). Such a line stays a read-back candidate this long after
  /// its end, for the matches a short answer cannot make by chance: the whole line, a held opening of it, or a run of at
  /// least `lateRunUnits`.
  static let readBackLateMs = 8000.0
  static let lateRunUnits = 4

  /// The shortest run of a line's units that a piece must repeat to be a read-back when nothing is owed.
  static func shortestRun(_ family: String) -> Int { family == "zh" ? 3 : 2 }

  /// Units for comparing a piece with a line: English contractions read in full, so a line said back with a contraction it
  /// did not have (" She's staying…" for "She is staying…") still matches.
  static func readBackUnits(_ text: String) -> [String] {
    RotationRepeatRule.units(text).flatMap(expanded)
  }

  private static let pronouns: Set<String> = ["he", "she", "it", "that", "there", "here", "what", "who", "where", "how"]
  private static func expanded(_ unit: String) -> [String] {
    switch unit {
    case "can't": return ["can", "not"]
    case "won't": return ["will", "not"]
    case "let's": return ["let", "us"]
    default: break
    }
    for (suffix, word) in [("n't", "not"), ("'re", "are"), ("'m", "am"), ("'ll", "will"), ("'ve", "have"), ("'d", "would")] where unit.hasSuffix(suffix) && unit.count > suffix.count {
      return [String(unit.dropLast(suffix.count)), word]
    }
    if unit.hasSuffix("'s"), pronouns.contains(String(unit.dropLast(2))) { return [String(unit.dropLast(2)), "is"] }
    return [unit]
  }

  private func readBack(_ text: String, sessionTarget: String, atMs: Double, startsSentence: Bool) -> ReadBack? {
    let family = LanguageFamily.of(sessionTarget)
    let piece = Self.readBackUnits(text)
    // A piece without letters (" $20.") is in no script: it can only continue a read-back's sentence.
    let lettered = SpokenLanguage.family(of: text)
    guard !piece.isEmpty, lettered == family || lettered == nil else { return nil }
    let frontier = utterances.last { $0.translationSession == sessionTarget && !$0.translation.isEmpty }?.speechStartMs ?? -Double.infinity
    let horizon = horizon(sessionTarget)
    let said = utterances.filter { $0.spokenFamily == family && $0.speechStartMs > frontier && $0.speechStartMs <= atMs - 300 }
    let lines = said.filter { atMs - $0.speechStartMs <= horizon }
    let late = said.filter {
      atMs - $0.speechStartMs > horizon && atMs - ($0.speechEndMs ?? $0.sourceLastMs) <= Self.readBackLateMs
        && RotationRepeatRule.atLeast(Self.units($0.source, in: family), words: 4, han: 5)
    }
    // A read-back's sentence goes on while it has not ended; once it has, the next sentence is decided afresh (an answer
    // can follow the question said back: " Noodles." after " Do you want rice or noodles?").
    if !startsSentence, let run = lanes[sessionTarget]?.readBack, let line = utterance(id: run.id),
       Self.contains(Self.readBackUnits(line.source), piece) {
      return .line(line)
    }
    guard startsSentence, lettered != nil else { return nil }
    if let owed = owedOnTime(text, sessionTarget: sessionTarget, atMs: atMs) {
      // Lines said before the owed line; and long lines said after it (" The ticket was only $20." said back while 多少钱？
      // before it was owed): a short answer can match a short later line by chance ("Okay."), not a long one.
      let earlier = (late + lines).filter {
        $0.speechStartMs < owed.speechStartMs || RotationRepeatRule.atLeast(Self.units($0.source, in: family), words: 4, han: 5)
      }
      if let line = earlier.last(where: { Self.units($0.source, in: family) == piece && Self.agreesOnQuestion($0.source, text) != false }) {
        // Said before the owed line, and asking if the owed line asks: the owed line's translation in the same words (晚安。
        // said back as " Good night." after "Good night.") or a read-back, decided by what the session sends next; its
        // voice is heard meanwhile, also while the owed line is still being spoken (R8). A sentence that cannot be the
        // owed line's (the other mark): a read-back.
        if Self.agreesOnQuestion(owed.source, text) != false {
          return .saidAgain(line, owed: owed)
        }
        return .line(line)
      }
      // A late line's opening needs two units: one Han character (我, 你) opens too many lines to hold a translation for.
      return earlier.last { line in
        let words = Self.units(line.source, in: family)
        return words.count > piece.count && words.starts(with: piece) && (piece.count >= 2 || lines.contains { $0 === line })
      }.map { .opening($0, owed: owed) }
    }
    let shortest = Self.shortestRun(family)
    if let line = lines.last(where: { line in
      let words = Self.readBackUnits(line.source)
      if piece == words { return true }
      if piece.count >= shortest, Self.contains(words, piece) { return true }
      return piece.count >= 3 && Self.inOrder(piece, within: words) >= piece.count - 1
    }) {
      return .line(line)
    }
    if let line = late.last(where: { line in
      let words = Self.readBackUnits(line.source)
      return piece == words || (piece.count >= Self.lateRunUnits && Self.contains(words, piece))
    }) {
      return .line(line)
    }
    // Too short to tell (two Han characters), but the opening of a recent line: decided at its sentence end (ack-zh-spaced:
    // 可是 began a read-back of 可是我明天上午要去公司开会… said 3.8 s before).
    return (lines + late).last { line in
      let words = Self.units(line.source, in: family)
      return piece.count >= 2 && words.count > piece.count && words.starts(with: piece)
    }.map { .opening($0, owed: nil) }
  }

  /// The oldest line in another language that this session owes and has no translation for yet, that a piece at `atMs` is
  /// on time for and fits by length: a line the piece can be the translation of.
  private func owedOnTime(_ text: String, sessionTarget: String, atMs: Double) -> Utterance? {
    utterances.first {
      translates($0, session: sessionTarget) && owes($0, session: sessionTarget) && $0.translation.isEmpty
        && (!$0.isTranslationFinal || awaiting.contains($0.id)) && isOnTime($0, sessionTarget, atMs) && fits($0, translation: text)
    }
  }

  /// How long after a line's speech a piece of this session can still be its first: `onTimeMs`, or the connection's known
  /// lag plus `lagSlackMs`.
  private func horizon(_ sessionTarget: String) -> Double {
    lanes[sessionTarget]?.lagMs.map { max(Self.onTimeMs, $0 + Self.lagSlackMs) } ?? Self.onTimeMs
  }

  /// A piece at `atMs` can be the line's first: within `horizon` of its speech, and not before the model could have heard it
  /// (`translationHeadMinMs`, the earliest first piece measured).
  private func isOnTime(_ utterance: Utterance, _ sessionTarget: String, _ atMs: Double) -> Bool {
    atMs - utterance.speechStartMs <= horizon(sessionTarget) && atMs - utterance.speechStartMs >= Self.translationHeadMinMs
  }

  /// The units of a line said in one language: a read-back says back only what was said in the session's own language (a
  /// line's text can begin with the end of the line before it, or mix languages).
  static func units(_ text: String, in family: String) -> [String] {
    ScriptRuns.split(text).filter { $0.family == family }.flatMap { readBackUnits($0.text) }
  }

  static func contains(_ words: [String], _ run: [String]) -> Bool {
    guard !run.isEmpty, run.count <= words.count else { return false }
    return (0...(words.count - run.count)).contains { Array(words[$0..<($0 + run.count)]) == run }
  }

  /// How many of `piece`'s units appear in `words` in order.
  static func inOrder(_ piece: [String], within words: [String]) -> Int {
    var found = 0
    var at = words.startIndex
    for unit in piece {
      if let index = words[at...].firstIndex(of: unit) { found += 1; at = index + 1 }
    }
    return found
  }

  /// Records the first voiced translated audio of the utterance it belongs to.
  func translationAudio(sessionTarget: String, receivedMs: Double, playedMs: Double) -> TimingRecord? {
    let targetFamily = LanguageFamily.of(sessionTarget)
    guard let utterance = utterances.first(where: {
      $0.translationReceivedMs == nil && !$0.isTranslationFinal
        && $0.speechStartMs <= receivedMs - Self.minimumModelLatencyMs
        && ($0.language.map(LanguageFamily.of) ?? "") != targetFamily
    }) else { return nil }
    utterance.translationReceivedMs = receivedMs
    return TimingRecord(
      utteranceId: utterance.id, sourceLanguage: utterance.language ?? "",
      speechStartMs: utterance.speechStartMs, firstAudioSentMs: utterance.firstAudioSentMs,
      firstTranslationReceivedMs: receivedMs, firstTranslationPlayedMs: playedMs)
  }

  /// Finalizes settled text and drops utterances that never produced any.
  func tick(nowMs: Double) -> [TranscriptUpdate] {
    var updates = decideHeldSources(nowMs: nowMs)
    for (session, lane) in lanes.sorted(by: { $0.key < $1.key }) where lane.undecided.map({ nowMs - $0.firstMs >= Self.undecidedHoldMs }) ?? false {
      updates += decideUndecided(sessionTarget: session, atMs: nowMs, timedOut: true)
    }
    for (session, lane) in lanes.sorted(by: { $0.key < $1.key }) where lane.opening.map({
      nowMs - $0.firstMs >= Self.undecidedHoldMs || nowMs >= owedDeadline($0.owed, sessionTarget: session) ?? .infinity
    }) ?? false {
      updates += decideOpening(sessionTarget: session, atMs: nowMs, timedOut: true)
    }
    for session in lanes.keys.sorted() { updates += settleBacklog(sessionTarget: session, nowMs: nowMs) }
    // A reply in the same words that nothing has decided by the owed line's horizon is that line's translation: the session
    // sent nothing more for it in the time any line's first translation comes. It is decided once the owed line's speech has
    // ended (a reply held while the line is spoken), and shown only if it can be that line's whole translation; otherwise
    // it was a read-back (" When?" for a 12-character line), heard and not shown.
    for (session, lane) in lanes.sorted(by: { $0.key < $1.key }) {
      guard let held = lane.saidAgain else { continue }
      if held.shown {
        if nowMs - held.lastMs > Self.continuationGapMs { lanes[session]?.saidAgain = nil }
        continue
      }
      guard nowMs >= owedDeadline(held.owed, sessionTarget: session) ?? -.infinity else { continue }
      guard let owed = utterance(id: held.owed) else { lanes[session]?.saidAgain = nil; continue }
      if owed.speechEndMs == nil { continue }
      lanes[session]?.saidAgain = nil
      if fitsWhole(owed, translation: held.text) {
        updates += placeReply(held, on: owed, sessionTarget: session, atMs: nowMs)
      }
    }
    var discarded: Set<String> = []
    for utterance in utterances {
      // Source pieces that were heard as another language count as heard (nothing is shown for them).
      let heard = !utterance.piecesBySession.isEmpty
      if utterance.speechEndMs == nil, heard, nowMs - utterance.sourceLastMs >= Self.captionSilenceEndMs {
        utterance.speechEndMs = utterance.sourceLastMs
      }
      if !utterance.isSourceFinal, let end = utterance.speechEndMs {
        if heard, nowMs - max(end, utterance.sourceLastMs) >= Self.sourceSettleMs {
          utterance.isSourceFinal = true
          if let made = update(utterance, role: .source, isFinal: true, atMs: nowMs) { updates.append(made) }
        } else if !heard, utterance.translation.isEmpty, nowMs - end >= Self.emptyDiscardMs {
          discarded.insert(utterance.id)
        }
      }
      if utterance.isSourceFinal, !utterance.isTranslationFinal {
        let quietSince = max(utterance.translationLastMs, utterance.sourceLastMs)
        if !utterance.translation.isEmpty, nowMs - utterance.translationLastMs >= Self.translationSettleMs {
          updates.append(contentsOf: closeTranslation(utterance, atMs: nowMs))
        } else if utterance.translation.isEmpty, nowMs - quietSince >= 8000 {
          utterance.isTranslationFinal = true
          if !utterance.piecesBySession.keys.filter({ owes(utterance, session: $0) }).isEmpty { awaiting.insert(utterance.id) }
        }
      }
    }
    utterances.removeAll { discarded.contains($0.id) }
    awaiting = awaiting.filter { id in utterance(id: id).map { nowMs - ($0.speechEndMs ?? $0.sourceLastMs) < Self.lateTranslationMs } ?? false }
    return updates
  }

  /// The line is in a language the session translates (not its target's), so it is the session's candidate: the same
  /// test `translationTarget` uses.
  private func translates(_ utterance: Utterance, session: String) -> Bool {
    (utterance.language.map(LanguageFamily.of) ?? "") != LanguageFamily.of(session)
  }

  /// The session transcribed the utterance in a language it translates (not its target's): it heard it and owes its
  /// translation. Live Translate translates what a connection heard in order.
  private func owes(_ utterance: Utterance, session: String) -> Bool {
    guard let heard = SpokenLanguage.family(of: utterance.sourceBySession[session] ?? "") else { return false }
    return heard != LanguageFamily.of(session) && utterance.spokenFamily != LanguageFamily.of(session)
  }

  enum Placement {
    case line(Utterance)
    /// More than one line is consistent with everything known: held until its text decides. `late`: the oldest owed
    /// line, overdue; `next`: the owed line after it; `onTime`: the newer owed lines the piece is on time for.
    case undecided(late: Utterance, next: Utterance, onTime: [Utterance])
    /// The line is the one this session's held source piece may go to: decided when that piece is placed.
    case waitForSource
    case none
  }

  /// The utterance a translation piece belongs to. What is known, in order of use:
  /// 1. A session translates what it heard in order, so the oldest open utterance in another language comes first,
  ///    including one closed after waiting that this session owes (`awaiting`: measured 24 s late on a fresh connection).
  /// 2. A session's translation of a line came after its own transcript of that line in all 221 translation starts of the
  ///    probe runs, so a line this session has not transcribed is not a candidate.
  /// 3. Length: the piece cannot be longer than any translation of a finished line could be (`fits`).
  ///    And order again: a line older than one this session already translates has been passed.
  /// 4. Timing, last: a line with no translation is on time while the piece comes within `onTimeMs` of its speech, or
  ///    within the connection's known lag plus `lagSlackMs`. When the oldest owed line is overdue and a newer one it owes
  ///    is on time, the model may have skipped the oldest or the connection may have stalled; timing cannot tell which,
  ///    so the piece is `undecided`.
  /// The oldest is passed over when it has its translation (a sentence end, or it ran long) and a newer one has had time
  /// to start its own; when it has none and this session does not owe it; or when the piece cannot fit it by length.
  private func translationTarget(text: String, sessionTarget: String, atMs: Double, closing updates: inout [TranscriptUpdate]) -> Placement {
    var candidates = utterances.filter { (!$0.isTranslationFinal || awaiting.contains($0.id)) && translates($0, session: sessionTarget) }
    while candidates.count > 1 {
      let oldest = candidates[0]
      let next = candidates[1]
      let finishedSentence = oldest.translation.last.map { Self.sentenceEnds.contains($0) } ?? false
      // Long past its speech, counted from when its translation began: a late translation runs as long as an on-time one.
      let lateBy = max(0, (oldest.translationFirstMs ?? atMs) - oldest.speechStartMs - Self.minimumModelLatencyMs)
      let ranLong = oldest.speechEndMs.map { atMs - $0 - lateBy > 3500 } ?? false
      let passOver: Bool
      if !oldest.translation.isEmpty {
        // Handed over once the next line can have begun its translation (`canBegin`): on the labelled recorded runs no
        // piece after a finished sentence went on with the older line once a newer line in a language the session
        // translates had begun (59 first pieces; `tracker/score.sh --parts --lags`).
        passOver = (finishedSentence || ranLong) && canBegin(next, sessionTarget: sessionTarget, atMs: atMs)
      } else if !owes(oldest, session: sessionTarget), heldSources[sessionTarget]?.contains(where: { $0.older == oldest.id }) == true {
        return .waitForSource
      } else if !owes(oldest, session: sessionTarget) {
        // A session translates only what it transcribed, in order: once it has transcribed a newer line, it will not
        // come back to transcribe (or translate) this one.
        passOver = canBegin(next, sessionTarget: sessionTarget, atMs: atMs) || candidates.dropFirst().contains { owes($0, session: sessionTarget) }
      } else if candidates.dropFirst().contains(where: { $0.translationSession == sessionTarget && !$0.translation.isEmpty }) {
        // This session already translates a newer line: it translates in order, so it has moved past this one.
        passOver = true
      } else if !fits(oldest, translation: text) {
        passOver = true
      } else {
        let owed = candidates.dropFirst().filter { owes($0, session: sessionTarget) && $0.translation.isEmpty }
        let later = owed.filter { fits($0, translation: text) }
        let onTime = { (utterance: Utterance) in self.isOnTime(utterance, sessionTarget, atMs) }
        if let next = owed.first, !onTime(oldest), case let newer = later.filter(onTime), !newer.isEmpty {
          // Not decided by timing even with the connection's lag known: a stall about as long as the gap between two
          // lines puts the late line's translation at the usual lag on the newer one (R8 measured placing it there when
          // its lag fitted within 1.25 s and the old line was 1.25 s past its horizon: 229 more lines showing another
          // line's text over 4,000 random conversations). The sentence is held, and the backlog question gives it a line.
          return .undecided(late: oldest, next: next, onTime: newer)
        }
        passOver = false
      }
      guard passOver else { break }
      awaiting.remove(oldest.id)
      if !oldest.isTranslationFinal { updates.append(contentsOf: closeTranslation(oldest, atMs: atMs)) }
      candidates.removeFirst()
    }
    if let first = candidates.first { return .line(first) }
    return utterances.contains { !$0.isTranslationFinal } ? .none : .line(synthetic(atMs: atMs))
  }

  private func closeTranslation(_ utterance: Utterance, atMs: Double) -> [TranscriptUpdate] {
    utterance.isTranslationFinal = true
    guard let made = update(utterance, role: .translation, isFinal: true, atMs: atMs) else { return [] }
    return [made]
  }

  /// An utterance for text that arrived without detected speech (e.g. quiet voice).
  private func synthetic(atMs: Double) -> Utterance {
    speechStarted(atMs: atMs - 1400, sentAtMs: atMs - 1400, sample: -1)
  }

  private func update(_ utterance: Utterance, role: TranscriptUpdate.Role, isFinal: Bool, atMs: Double) -> TranscriptUpdate? {
    let raw = role == .source ? utterance.source : utterance.translation
    let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty { return nil }
    if role == .translation && !utterance.isTranslationUsable { return nil }
    return TranscriptUpdate(
      utteranceId: utterance.id, role: role,
      sessionTarget: role == .source ? utterance.sourceSession : utterance.translationSession,
      language: role == .source ? utterance.sourceLanguage : utterance.translationLanguage,
      text: text, isFinal: isFinal, atMs: atMs, speechStartMs: utterance.speechStartMs,
      segments: role == .source ? utterance.segments : [])
  }
}
