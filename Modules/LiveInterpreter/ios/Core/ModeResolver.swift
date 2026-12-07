import Foundation

/// Chooses the output mode from what is asked for and what is connected.
///
/// iOS has no public API for whether earbuds are in the ears or how many (no in-ear symbol in the
/// iOS 27.2 SDK; CMHeadphoneMotionManager only says which bud supplies head motion). What the
/// engine can know is whether earbuds are on the audio route: with Automatic Ear Detection on,
/// taking both buds out moves the route off them. So `auto` maps no earbuds to `speakerTurns`,
/// and earbuds to `earsAndSpeaker` as a labelled guess the owner can correct with one tap.
enum ModeResolver {
  enum Mode: Equatable { case splitEars, bothEars, earsAndSpeaker, speakerTurns }
  enum Buds: Equatable { case none, one, two, unknown }

  struct Resolution: Equatable {
    let mode: Mode
    let buds: Buds
    let confidence: Double
    let isGuess: Bool
    let reason: String
  }

  /// `requested` nil means `auto`. `manual` is the owner's one-tap choice, which wins.
  static func resolve(requested: Mode?, manual: Mode?, earbudsConnected: Bool) -> Resolution {
    if let manual {
      let buds: Buds
      switch manual {
      case .splitEars: buds = .two
      case .earsAndSpeaker: buds = .one
      case .speakerTurns: buds = earbudsConnected ? .unknown : .none
      case .bothEars: buds = earbudsConnected ? .unknown : .none
      }
      return Resolution(mode: manual, buds: buds, confidence: 1, isGuess: false, reason: "Chosen by you")
    }
    if let requested {
      return Resolution(mode: requested, buds: earbudsConnected ? .unknown : .none,
                        confidence: earbudsConnected ? 0.5 : 1, isGuess: false, reason: "Chosen in settings")
    }
    if !earbudsConnected {
      return Resolution(mode: .speakerTurns, buds: .none, confidence: 1, isGuess: false,
                        reason: "No earbuds: both translations play from the phone, each after its speaker finishes")
    }
    return Resolution(mode: .earsAndSpeaker, buds: .unknown, confidence: 0.5, isGuess: true,
                      reason: "Earbuds connected. iOS does not say how many are in your ears, so one is assumed: English in the earbud, Chinese from the phone")
  }
}
