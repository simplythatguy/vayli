import Foundation

/// The listener sets the engine publishes to, one per event type.
final class EngineEvents {
  let state = ListenerSet<StateEvent>()
  let transcript = ListenerSet<TranscriptEvent>()
  let level = ListenerSet<LevelEvent>()
  let timing = ListenerSet<UtteranceTiming>()
  let route = ListenerSet<AudioRouteInfo>()
  let reaction = ListenerSet<ReactionEvent>()
}
