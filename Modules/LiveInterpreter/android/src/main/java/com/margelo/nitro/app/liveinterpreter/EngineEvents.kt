package com.margelo.nitro.app.liveinterpreter

/** The listener sets the engine publishes to, one per event type. */
internal class EngineEvents {
  val state = ListenerSet<StateEvent>()
  val transcript = ListenerSet<TranscriptEvent>()
  val level = ListenerSet<LevelEvent>()
  val meter = ListenerSet<MeterEvent>()
  val timing = ListenerSet<UtteranceTiming>()
  val voice = ListenerSet<VoiceMark>()
  val route = ListenerSet<AudioRouteInfo>()
  val reaction = ListenerSet<ReactionEvent>()
  val speaker = ListenerSet<SpeakerEvent>()
}
