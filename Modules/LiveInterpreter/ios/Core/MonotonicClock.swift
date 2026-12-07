import Foundation

/// The single clock for every timestamp the engine reports: seconds since boot (excluding
/// sleep), the same base as mach_absolute_time and AVAudioTime host time, in milliseconds.
enum MonotonicClock {
  static func nowMs() -> Double {
    ProcessInfo.processInfo.systemUptime * 1000
  }
}
