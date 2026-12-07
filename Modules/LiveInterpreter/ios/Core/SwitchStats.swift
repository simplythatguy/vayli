import Foundation

/// Output-switch counters for `PlaybackStats` (switching tier of earsAndSpeaker).
struct SwitchStats: Equatable {
  var count = 0
  var maxMs = 0.0
  var requeuedMs = 0.0
}
