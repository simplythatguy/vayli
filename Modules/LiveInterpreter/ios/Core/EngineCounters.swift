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
}
