import Foundation

/// Decides, for each chunk of translated audio, whether it plays now, waits, or is dropped, so the
/// translation never talks over the person who is speaking:
/// - **A possible reaction** (`FloorTracker`): the voice that would translate it holds its new audio
///   until the reaction is decided, then drops it (a reaction) or plays it (a turn, an answer, a
///   reaction that grew). Change E5 in docs/design/calm-transcript.md 11.13. A line the engine cannot
///   finalise (a `candidate`) is the app's to decide (`resolve`): its voice waits for that answer, at most
///   `appCapMs` from its first voice, and plays when none comes.
/// - **A repeat** (`RepeatFilter`): a session reading the speaker's own words back to them, while
///   that language holds the turn, is dropped.
/// Pure: the engine feeds it transcripts, audio and the clock, and plays what it releases.
final class VoiceGuard {
  struct Chunk {
    let pcm: [Int16]
    let voiced: Bool
    let receivedMs: Double
  }

  enum Action: Equatable { case play, hold, drop }

  /// The app's answer for a run (`resolveReaction` on the engine): its core decided it a reaction or a turn.
  enum Resolution: Equatable { case reaction, turn }

  struct Release {
    let target: String
    let reactionId: String
    let chunks: [Chunk]
  }

  private struct Stash {
    let reactionId: String
    let startedMs: Double
    var chunks: [Chunk]
    var firstVoicedMs: Double?
  }

  /// A voice still speaking (voiced audio this recently) keeps playing: that is the end of an
  /// earlier translation, not the reaction's.
  static let busyMs = 700.0
  /// Never hold longer than this, whatever the transcripts say.
  static let maxHoldMs = 3500.0
  /// A decided reaction's translation can still arrive this long after its words did (measured:
  /// "No way." arrived as text at 11.5 s, its Chinese 不可能 as audio about 14.2 s).
  static let lateReactionMs = 4000.0
  /// A copied output piece this long is a repeat whoever holds the turn.
  static let longRepeatUnits = 5
  /// A reaction's translation is short; a burst longer than this is something else.
  static let maxReactionAudioMs = 1500.0
  /// A line the app decides waits at most this long after its first voice for the app's answer, then plays: the
  /// same 1.2 s the app holds the line's text (`REACTION_HOLD_MS` in src/app/liveFeed.ts).
  static let appCapMs = 1200.0
  /// App answers kept (the oldest go first).
  static let keptResolutions = 256

  let floor: FloorTracker
  let book: ReactionBook
  var holdsReactions: Bool
  var dropsRepeats: Bool
  private var repeats = RepeatFilter()
  private var stashes: [String: Stash] = [:]
  private var lastPlayedVoicedMs: [String: Double] = [:]
  private var lateBursts: [String: (id: String, startedMs: Double)] = [:]
  private var holderCache: String?
  /// The app's answers by reaction id; the first stands, except that a turn upgrades a reaction.
  private var resolutions: [String: Resolution] = [:]
  private var resolutionOrder: [String] = []
  private(set) var repeatDroppedMs: [String: Double] = [:]
  /// Why the last chunk was dropped, for logs.
  private(set) var lastReason = ""
  private(set) var reactionDroppedMs: [String: Double] = [:]

  init(settings: ReactionSettings = .standard, holdsReactions: Bool = true, dropsRepeats: Bool = true, prefix: String) {
    floor = FloorTracker(settings: settings)
    book = ReactionBook(prefix: prefix)
    self.holdsReactions = holdsReactions
    self.dropsRepeats = dropsRepeats
  }

  /// An input-transcript piece that is the room's speech (not the phone's own echo).
  func input(session: String, text: String, atMs: Double, utteranceId: String) {
    floor.source(session: session, text: text, atMs: atMs, utteranceId: utteranceId)
    repeats.input(session: session, text: text, atMs: atMs)
  }

  /// An output-transcript piece of the session targeting `target`.
  func output(target: String, text: String, atMs: Double) {
    repeats.output(target: target, text: text, atMs: atMs)
  }

  /// The voice that follows a translation text the tracker did not keep (a read-back in the spoken
  /// language, or text not in the target's script such as "ə.") is not heard: measured, a piece's
  /// voice starts a median 220 ms after its text. It is silenced until a usable piece arrives, for
  /// at most `unusableHoldMs`.
  static let unusableHoldMs = 1500.0
  private var silencedUntil: [String: Double] = [:]
  private(set) var unusableDroppedMs: [String: Double] = [:]

  func translation(target: String, usable: Bool, atMs: Double) {
    silencedUntil[target] = usable ? nil : atMs + Self.unusableHoldMs
  }

  /// The app's answer for a run. A `turn` after a `reaction` is an upgrade (the line grew into a turn): the run's audio
  /// that arrives from now on plays, and a late-burst drop for it ends; audio already dropped stays dropped. A
  /// `reaction` after a `turn` changes nothing.
  func resolve(reactionId: String, _ resolution: Resolution) {
    if resolution == .turn { lateBursts = lateBursts.filter { $0.value.id != reactionId } }
    switch resolutions[reactionId] {
    case nil:
      resolutions[reactionId] = resolution
      resolutionOrder.append(reactionId)
      if resolutionOrder.count > Self.keptResolutions { resolutions[resolutionOrder.removeFirst()] = nil }
    case .reaction? where resolution == .turn:
      resolutions[reactionId] = .turn
    default:
      break
    }
  }

  /// Its voice is not heard: the app said reaction, or the engine is sure of it and the app has not said turn.
  private func dropsVoice(_ entry: ReactionBook.Entry) -> Bool {
    resolutions[entry.id] == .reaction || (resolutions[entry.id] == nil && entry.decision == .reaction)
  }

  /// Its voice waits for the app: a candidate the app has not answered yet.
  private func awaitsApp(_ entry: ReactionBook.Entry) -> Bool {
    resolutions[entry.id] == nil && entry.decision == .candidate
  }

  /// One received chunk of the session targeting `target`. On `.hold` the guard keeps it and
  /// hands it back from `update` when the reaction is decided as a turn.
  func audio(target: String, pcm: [Int16], voiced: Bool, receivedMs: Double) -> Action {
    let family = LanguageFamily.of(target)
    let ms = Double(pcm.count) / Double(LiveProtocol.outputSampleRate) * 1000
    let busy = lastPlayedVoicedMs[target].map { receivedMs - $0 < Self.busyMs } ?? false
    if voiced, let until = silencedUntil[target], receivedMs < until {
      unusableDroppedMs[target, default: 0] += ms
      lastReason = "unusable translation"
      return .drop
    }
    // A copy of the speaker's words while their language holds the turn, or a long copy at any time
    // (measured: 你明天上午在家吗？ read back to its asker after the owner's "No.").
    if dropsRepeats, voiced, repeats.isRepeating(target: target),
       holderCache == family || (repeats.repeatUnits[target] ?? 0) >= Self.longRepeatUnits {
      repeatDroppedMs[target, default: 0] += ms
      lastReason = "repeat \"\(repeats.lastOutput[target] ?? "")\" (holder \(holderCache ?? "-"))"
      return .drop
    }
    if var stash = stashes[target] {
      stash.chunks.append(Chunk(pcm: pcm, voiced: voiced, receivedMs: receivedMs))
      if voiced, stash.firstVoicedMs == nil { stash.firstVoicedMs = receivedMs }
      stashes[target] = stash
      return .hold
    }
    if let burst = lateBursts[target] {
      if voiced, receivedMs - burst.startedMs < Self.maxReactionAudioMs {
        reactionDroppedMs[target, default: 0] += ms
        lastReason = "late reaction \(burst.id)"
        return .drop
      }
      lateBursts[target] = nil
    }
    if holdsReactions, voiced, !busy {
      if let pending = book.pending(otherThan: family) {
        stashes[target] = Stash(reactionId: pending.id, startedMs: receivedMs, chunks: [Chunk(pcm: pcm, voiced: voiced, receivedMs: receivedMs)], firstVoicedMs: receivedMs)
        book.setVoice(id: pending.id, .held, heldMs: 0)
        return .hold
      }
      // The run was decided before its translation arrived (the speaker went on quickly): the next burst from that
      // voice is its translation. A reaction's is dropped; a candidate's waits for the app's answer.
      if holderCache == family,
         let late = book.unvoiced(otherThan: family, nowMs: receivedMs, withinMs: Self.lateReactionMs, where: { dropsVoice($0) || awaitsApp($0) }) {
        if awaitsApp(late) {
          stashes[target] = Stash(reactionId: late.id, startedMs: receivedMs, chunks: [Chunk(pcm: pcm, voiced: voiced, receivedMs: receivedMs)], firstVoicedMs: receivedMs)
          book.setVoice(id: late.id, .held, heldMs: 0)
          return .hold
        }
        lateBursts[target] = (late.id, receivedMs)
        book.setVoice(id: late.id, .dropped, heldMs: 0)
        reactionDroppedMs[target, default: 0] += ms
        lastReason = "late reaction \(late.id)"
        return .drop
      }
    }
    if voiced { lastPlayedVoicedMs[target] = receivedMs }
    return .play
  }

  /// Re-decides with the latest transcripts and clock. Returns the held audio to play now.
  func update(nowMs: Double, lastSpeechMs: Double, speechKnownSinceMs: Double) -> [Release] {
    book.update(floor.signals(nowMs: nowMs, lastSpeechMs: lastSpeechMs, speechKnownSinceMs: speechKnownSinceMs), nowMs: nowMs)
    holderCache = floor.holderFamily(nowMs: nowMs, lastSpeechMs: lastSpeechMs, speechKnownSinceMs: speechKnownSinceMs)
    var releases: [Release] = []
    for (target, stash) in stashes {
      let entry = book.entry(id: stash.reactionId)
      let heldMs = nowMs - (stash.firstVoicedMs ?? stash.startedMs)
      // A line that is no reaction by its own form is never finalised a reaction here: the app decides it, and its
      // voice waits at most `appCapMs` from its first voice for that answer.
      let form = entry.map { LineForm($0.signals.text, family: $0.signals.family) }
      let appDecides = form.map { !$0.reacts && !$0.echo } ?? true
      let play: Bool
      switch (resolutions[stash.reactionId], entry?.decision ?? .turn) {
      case (.reaction?, _), (nil, .reaction): play = false
      case (.turn?, _), (nil, .turn), (nil, .embedded): play = true
      case (nil, .candidate):
        guard heldMs >= Self.appCapMs else { continue }
        play = true
      case (nil, .pending):
        guard (appDecides && heldMs >= Self.appCapMs) || nowMs - stash.startedMs > Self.maxHoldMs else { continue }
        play = true
      }
      stashes[target] = nil
      if play {
        lastPlayedVoicedMs[target] = nowMs
        releases.append(Release(target: target, reactionId: stash.reactionId, chunks: stash.chunks))
        book.setVoice(id: stash.reactionId, .released, heldMs: heldMs)
      } else {
        let ms = stash.chunks.reduce(0.0) { $0 + Double($1.pcm.count) } / Double(LiveProtocol.outputSampleRate) * 1000
        reactionDroppedMs[target, default: 0] += ms
        book.setVoice(id: stash.reactionId, .dropped, heldMs: heldMs)
      }
    }
    return releases
  }

  /// The language holding the turn, as of the last `update`.
  var holderFamily: String? { holderCache }

  func isHolding(target: String) -> Bool {
    stashes[target] != nil
  }
}
