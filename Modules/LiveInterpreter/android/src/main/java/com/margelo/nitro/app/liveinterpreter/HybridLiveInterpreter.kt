package com.margelo.nitro.app.liveinterpreter

import android.content.Context
import android.os.Handler
import android.os.HandlerThread
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.app.liveinterpreter.core.VoiceGuard
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost

/** JS entry point. Engine work hops once onto the engine thread; getters read locked snapshots. */
@Keep
@DoNotStrip
class HybridLiveInterpreter : HybridLiveInterpreterSpec() {
  private val thread = HandlerThread("Ting engine", android.os.Process.THREAD_PRIORITY_URGENT_AUDIO).apply { start() }
  private val handler = Handler(thread.looper)
  private val events = EngineEvents()
  private val engine = LiveEngine(handler, events) { context }

  private val context: Context
    get() = AndroidHost.context.applicationContext

  override val state: LiveState
    get() = engine.state

  override fun start(config: LiveConfig): Promise<Unit> = begin(config, null)

  override fun startFromFile(path: String, config: LiveConfig): Promise<Unit> = begin(config, path)

  private fun begin(config: LiveConfig, path: String?): Promise<Unit> {
    val promise = Promise<Unit>()
    handler.post { engine.start(config, path) { promise.resolve(Unit) } }
    return promise
  }

  override fun setOutputMode(mode: OutputMode) {
    handler.post { engine.setOutputMode(mode) }
  }

  override fun setPlaces(englishPlace: Place, chinesePlace: Place, inputSource: InputSource) {
    handler.post { engine.setPlaces(englishPlace, chinesePlace, inputSource) }
  }

  override fun stop(): Promise<Unit> {
    val promise = Promise<Unit>()
    handler.post {
      engine.stop()
      promise.resolve(Unit)
    }
    return promise
  }

  /** Tone practice is not built on Android (docs/platform.md §10.6), so nothing asks for the microphone. */
  override fun holdMicrophone(hold: Boolean): Promise<Boolean> = Promise.resolved(false)

  /** Android exposes no earbud head-motion or in-ear signal to apps. */
  override fun requestHeadMotionAccess(): Promise<Boolean> = Promise.resolved(false)

  override fun requestMicrophonePermission(): Promise<Boolean> {
    val promise = Promise<Boolean>()
    if (MicrophonePermission.isGranted(context)) {
      promise.resolve(true)
    } else {
      MicrophonePermission.request { promise.resolve(it) }
    }
    return promise
  }

  override fun saveClip(utteranceId: String): Promise<String> {
    val promise = Promise<String>()
    handler.post {
      try {
        promise.resolve(engine.saveClip(utteranceId))
      } catch (error: Throwable) {
        promise.reject(error)
      }
    }
    return promise
  }

  /** On the engine's thread after any `saveClip` called before it, so a clip written for a removed line is deleted. */
  override fun deleteClip(utteranceId: String): Promise<Unit> {
    val promise = Promise<Unit>()
    handler.post {
      try {
        engine.deleteClip(utteranceId)
        promise.resolve(Unit)
      } catch (error: Throwable) {
        promise.reject(error)
      }
    }
    return promise
  }

  override fun resolveReaction(reactionId: String, decision: ReactionOutcome) {
    val resolution = if (decision == ReactionOutcome.REACTION) VoiceGuard.Resolution.REACTION else VoiceGuard.Resolution.TURN
    handler.post { engine.resolveReaction(reactionId, resolution) }
  }

  override fun getLatencySummary(): LatencySummary = engine.latencySummary()

  override fun getRoute(): AudioRouteInfo = engine.currentRoute()

  override fun addOnStateListener(listener: Callback<(event: StateEvent) -> Unit>) = events.state.add(listener)

  override fun addOnTranscriptListener(listener: Callback<(event: TranscriptEvent) -> Unit>) = events.transcript.add(listener)

  override fun addOnLevelListener(listener: Callback<(event: LevelEvent) -> Unit>) = events.level.add(listener)

  override fun addOnMeterListener(listener: Callback<(event: MeterEvent) -> Unit>) = events.meter.add(listener)

  override fun addOnVoiceListener(listener: Callback<(event: VoiceMark) -> Unit>) = events.voice.add(listener)

  override fun addOnTimingListener(listener: Callback<(event: UtteranceTiming) -> Unit>) = events.timing.add(listener)

  override fun addOnRouteListener(listener: Callback<(event: AudioRouteInfo) -> Unit>) = events.route.add(listener)

  override fun addOnReactionListener(listener: Callback<(event: ReactionEvent) -> Unit>) = events.reaction.add(listener)

  /** Speaker identity is not available on Android (docs/speaker-id.md §9): nothing is ever emitted. */
  override fun addOnSpeakerListener(listener: Callback<(event: SpeakerEvent) -> Unit>) = events.speaker.add(listener)

  companion object : HybridLiveInterpreterSpec.Companion {
    override fun constructor() = HybridLiveInterpreter()
  }
}
