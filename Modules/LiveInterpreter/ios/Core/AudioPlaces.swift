import Foundation

/// Where each language's voice plays and which microphone listens: `LiveConfig.englishPlace`, `chinesePlace` and
/// `inputSource`, or `LiveInterpreter.setPlaces` while listening (docs/live-engine.md §4, "Places"). Pure: the engine
/// passes the owner's choice, per voice (the owner's language and the other one), and what is connected.
///
/// Supported (anything else plays automatically and says so):
/// - one language in the ears (one bud or both) and the other on the phone, either way round (`earsAndSpeaker`);
/// - one language in the left ear and the other in the right, either way round (`splitEars`);
/// - both in both ears (`bothEars`); both on the phone, taking turns (`speakerTurns`);
/// - either language `none` with the other in any place it can be (a phone voice alone still takes turns, the owner's
///   rule for the phone: "if i have none its not live translation its after each person finishes");
/// - with the AirPods' microphone (`airpods`, Bluetooth hands-free: mono, AirPods only) the phone is not a place, so
///   each language is `bothEars` or `none`.
/// Both `auto` is today's automatic behaviour. A `none` voice keeps its text; only its sound is not played.
enum AudioPlaces {
  enum Place: Equatable {
    case auto, leftEar, rightEar, bothEars, phone, none

    var isEar: Bool { self == .leftEar || self == .rightEar || self == .bothEars }
  }

  enum Input: Equatable { case phone, airpods }

  /// What the owner chose, per voice of the engine.
  struct Choice: Equatable {
    var owner: Place
    var other: Place
    var input: Input

    static let automatic = Choice(owner: .auto, other: .auto, input: .phone)

    var isAutomatic: Bool { owner == .auto && other == .auto && input == .phone }
  }

  /// What plays. `mode` nil: automatic (`ModeResolver` decides, and `owner`/`other` are `auto`).
  struct Outcome: Equatable {
    let mode: ModeResolver.Mode?
    let owner: Place
    let other: Place
    /// The microphone listening.
    let input: Input
    /// Why the choice is not playing as asked, for the route event; empty when it is.
    let note: String

    static let automatic = Outcome(mode: nil, owner: .auto, other: .auto, input: .phone, note: "")

    /// In `splitEars`: the owner's voice is on the left.
    var ownerLeft: Bool { owner == .leftEar || other == .rightEar }
    /// In `earsAndSpeaker` and `speakerTurns`: which voice the phone plays.
    var ownerOnPhone: Bool { owner == .phone }
  }

  static func isSupported(_ choice: Choice) -> Bool {
    let (a, b) = (choice.owner, choice.other)
    if a == .auto || b == .auto { return a == b && choice.input == .phone }
    if choice.input == .airpods { return [Place.bothEars, .none].contains(a) && [Place.bothEars, .none].contains(b) }
    if a == .none || b == .none { return true }
    if a.isEar && b.isEar { return (a == .leftEar && b == .rightEar) || (a == .rightEar && b == .leftEar) || (a == .bothEars && b == .bothEars) }
    return true // ears and phone either way round, or both on the phone
  }

  static func resolve(_ choice: Choice, earbudsConnected: Bool, airpodsMicAvailable: Bool) -> Outcome {
    guard !choice.isAutomatic else { return .automatic }
    guard isSupported(choice) else {
      return Outcome(mode: nil, owner: .auto, other: .auto, input: .phone,
                     note: "That combination can't play, so Ting chooses automatically")
    }
    var input = choice.input
    var note = ""
    if input == .airpods && !airpodsMicAvailable {
      input = .phone
      note = "The AirPods microphone isn't available, so the phone listens"
    }
    if (choice.owner.isEar || choice.other.isEar) && !earbudsConnected {
      let missing = "AirPods aren't connected, so Ting chooses automatically until they are"
      return Outcome(mode: nil, owner: .auto, other: .auto, input: .phone, note: note.isEmpty ? missing : "\(note). \(missing)")
    }
    return Outcome(mode: mode(owner: choice.owner, other: choice.other), owner: choice.owner, other: choice.other, input: input, note: note)
  }

  /// The delivery for a supported pair of concrete places.
  static func mode(owner a: Place, other b: Place) -> ModeResolver.Mode {
    switch (a, b) {
    case (.phone, .phone), (.phone, .none), (.none, .phone): return .speakerTurns
    case (.phone, _), (_, .phone): return .earsAndSpeaker
    case (.leftEar, _), (.rightEar, _), (_, .leftEar), (_, .rightEar): return .splitEars
    default: return .bothEars // both in both ears, one in both and the other silent, or both silent
    }
  }

  /// The place a voice's channel gains make (`OutputPlan`): a side or both sides of the earbuds, else the phone (its
  /// speaker or receiver), else none.
  static func playing(_ gains: [Float], ports: [OutputPlan.Port]) -> Place {
    var start = 0
    var onPhone = false
    for port in ports {
      let count = max(1, port.channels)
      let on = (start..<(start + count)).map { $0 < gains.count && gains[$0] != 0 }
      start += count
      guard port.kind == .earbuds else {
        onPhone = onPhone || on.contains(true)
        continue
      }
      guard on.contains(true) else { continue }
      guard count >= 2 else { return .bothEars }
      switch (on[0], on[1]) {
      case (true, false): return .leftEar
      case (false, true): return .rightEar
      default: return .bothEars
      }
    }
    if ports.isEmpty { return gains.contains { $0 != 0 } ? .phone : .none }
    return onPhone ? .phone : .none
  }
}
