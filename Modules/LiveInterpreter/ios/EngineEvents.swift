import Foundation

/// The listener sets the engine publishes to, one per event type.
final class EngineEvents {
  let state = ListenerSet<StateEvent>()
  let transcript = ListenerSet<TranscriptEvent>()
  let level = ListenerSet<LevelEvent>()
  let meter = ListenerSet<MeterEvent>()
  let timing = ListenerSet<UtteranceTiming>()
  let voice = ListenerSet<VoiceMark>()
  let route = ListenerSet<AudioRouteInfo>()
  let reaction = ListenerSet<ReactionEvent>()
  let speaker = ListenerSet<SpeakerEvent>()
}
