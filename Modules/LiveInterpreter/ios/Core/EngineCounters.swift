import Foundation

/// Engine counters for `PlaybackStats` beyond the voices' own: output switches (switching tier of
/// earsAndSpeaker), translated speech the voice guard did not play, microphone audio gated while
/// Ting played a word aloud, and time paused for another app.
struct EngineCounters: Equatable {
  var switches = 0
  var switchMsMax = 0.0
  var requeuedMs = 0.0
  var reactionDroppedMs = 0.0
  var repeatDroppedMs = 0.0
  var platformGatedMs = 0.0
  var pausedMs = 0.0
  var rotations = 0
  var heldDroppedMs = 0.0
  var speakerMutedMs = 0.0
  var speakerHoldMsMax = 0.0
  /// Talk-over (docs/live-engine.md §4): times the loudspeaker's voice was paused for someone speaking over
  /// it, the audio it kept for later, and the detector's numbers (nil when the detector is off).
  var talkOvers = 0
  var talkOverPausedMs = 0.0
  var talkOver: TalkOverDetector.Stats?
}
