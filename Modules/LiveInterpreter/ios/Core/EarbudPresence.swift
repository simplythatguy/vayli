import Foundation

/// Whether earbuds are connected, from what the audio session shows (`AudioSessionController.earbudsConnected`).
///
/// The output route shows the earbuds only while they play. When the engine itself forces the loudspeaker (speaker
/// turns, the switching tier), the route shows the speaker alone; the earbuds are then seen as a headset input, which
/// `availableInputs` lists only with `.allowBluetoothHFP`. Before 2026-12-16 the session had only A2DP, so the first
/// switch to the speaker read as "earbuds gone", `auto` moved to speaker turns, which forces the speaker for good, and
/// Ting said the AirPods were not connected while they were. When the hands-free listing is not available (dropped
/// because a phone put the earbuds' output in hands-free), what was connected when the engine forced the speaker
/// counts until a device leaves.
struct EarbudPresence: Equatable {
  private(set) var isOverridden = false
  private(set) var connectedAtOverride = false

  /// The engine forces the loudspeaker (`on`) or gives the output back. `connectedNow`: as read just before.
  mutating func override(_ on: Bool, connectedNow: Bool) {
    if on && !isOverridden { connectedAtOverride = connectedNow }
    isOverridden = on
  }

  /// A device left the route (`oldDeviceUnavailable`): it may have been the remembered earbuds.
  mutating func deviceLeft() {
    connectedAtOverride = false
  }

  mutating func reset() {
    self = EarbudPresence()
  }

  /// `onRoute`: an earbud output is playing. `headsetListed`: a headset input is listed.
  func connected(onRoute: Bool, headsetListed: Bool) -> Bool {
    onRoute || headsetListed || (isOverridden && connectedAtOverride)
  }
}
