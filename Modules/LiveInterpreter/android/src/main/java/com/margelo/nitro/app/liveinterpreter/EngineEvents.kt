package com.margelo.nitro.app.liveinterpreter

/** The listener sets the engine publishes to, one per event type. */
internal class EngineEvents {
  val state = ListenerSet<StateEvent>()
  val transcript = ListenerSet<TranscriptEvent>()
  val level = ListenerSet<LevelEvent>()
  val timing = ListenerSet<UtteranceTiming>()
  val route = ListenerSet<AudioRouteInfo>()
  val reaction = ListenerSet<ReactionEvent>()
}
