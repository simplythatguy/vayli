package com.margelo.nitro.app.platform

import android.media.MediaPlayer
import android.media.PlaybackParams
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.core.Callback
import com.margelo.nitro.renderer.AndroidHost

/**
 * One sound at a time. Files play with MediaPlayer at `PlaybackParams` speed with pitch 1 (Sonic
 * time stretch); text with TextToSpeech. JS calls and every callback run on the main looper.
 */
@Keep
@DoNotStrip
class HybridSoundPlayer : HybridSoundPlayerSpec() {
  private val context = AndroidHost.context.applicationContext
  private val main = Handler(Looper.getMainLooper())
  private val state = PlaybackState()
  private val focus = AudioFocus(context)
  private val finishedListeners = ListenerSet<PlaybackEnd>()
  private val progressListeners = ListenerSet<PlaybackProgress>()
  private var media: MediaPlayer? = null
  /** The engine's start: null while it binds, then whether it started. */
  private var ttsStarted: Boolean? = null
  private val ttsReady get() = ttsStarted == true
  private var afterTtsStart: (() -> Unit)? = null
  private val tts: TextToSpeech = TextToSpeech(context) { status ->
    main.post {
      ttsStarted = status == TextToSpeech.SUCCESS
      afterTtsStart?.invoke()
      afterTtsStart = null
    }
  }
  private val ticker = object : Runnable {
    override fun run() {
      if (state.snapshot() == null) return
      if (!progressListeners.isEmpty) progressListeners.emit(state.progress())
      main.postDelayed(this, 100)
    }
  }

  init {
    tts.setAudioAttributes(AudioFocus.ATTRIBUTES)
    tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
      override fun onStart(utteranceId: String) {
        val id = idOf(utteranceId) ?: return
        main.post { started(id) }
      }

      override fun onDone(utteranceId: String) {
        val id = idOf(utteranceId) ?: return
        main.post { complete(id) }
      }

      @Deprecated("Deprecated in Java")
      override fun onError(utteranceId: String) = onError(utteranceId, TextToSpeech.ERROR)

      // Before any audio, or for voice data that is not on the phone, the play made no sound.
      override fun onError(utteranceId: String, errorCode: Int) {
        val id = idOf(utteranceId) ?: return
        main.post {
          val silent = !state.hasStarted(id) || errorCode == TextToSpeech.ERROR_NOT_INSTALLED_YET
          if (state.end(id)) wrapUp(id, false, unplayable = silent)
        }
      }

      override fun onStop(utteranceId: String, interrupted: Boolean) = Unit
    })
  }

  override fun playFile(path: String, rate: Double, session: SessionUse): PlaybackStart {
    checkRate(rate)
    val player = MediaPlayer()
    try {
      player.setAudioAttributes(AudioFocus.ATTRIBUTES)
      player.setDataSource(path)
      player.prepare()
    } catch (error: Exception) {
      player.release()
      throw error
    }
    val durationMs = player.duration / rate
    val (id, replaced) = state.begin(durationMs, false)
    replaced?.let { halt(it) }
    if (session == SessionUse.OWN) focus.request()
    media = player
    player.setOnCompletionListener { complete(id) }
    player.setOnErrorListener { _, _, _ ->
      if (state.end(id)) wrapUp(id, false)
      true
    }
    player.playbackParams = PlaybackParams().setSpeed(rate.toFloat()).setPitch(1f)
    if (!player.isPlaying) player.start()
    started(id)
    return PlaybackStart(id.toDouble(), durationMs, false)
  }

  override fun speak(text: String, language: SpeechLanguage, rate: Double, session: SessionUse): PlaybackStart {
    checkRate(rate)
    if (ttsStarted == false || (ttsReady && !VoiceChooser.canSpeak(tts, language))) {
      throw IllegalStateException("No ${language.stringValue} voice is installed")
    }
    val durationMs = estimateMs(text, language) / rate
    val (id, replaced) = state.begin(durationMs, true)
    replaced?.let { halt(it) }
    if (session == SessionUse.OWN) focus.request()
    // While the engine is still starting, whether it has a voice is known only once it has started: a play
    // that finds none then ends as `unplayable`, so the owner is told rather than left with silence.
    val say = say@{
      if (!state.isCurrent(id)) return@say
      val queued = ttsReady &&
        VoiceChooser.select(tts, language) &&
        tts.setSpeechRate(rate.toFloat()) == TextToSpeech.SUCCESS &&
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "ting-$id") == TextToSpeech.SUCCESS
      if (!queued && state.end(id)) wrapUp(id, false, unplayable = true)
    }
    if (ttsStarted != null) say() else afterTtsStart = say
    return PlaybackStart(id.toDouble(), durationMs, true)
  }

  override fun stop() {
    val id = state.endCurrent() ?: return
    silence()
    wrapUp(id, false)
  }

  override fun getProgress(): PlaybackProgress = state.progress()

  override fun voiceFor(language: SpeechLanguage): VoiceInfo? {
    if (!ttsReady) return null
    val voice = VoiceChooser.best(tts, language) ?: return null
    return VoiceInfo(voice.name, voice.name, voice.locale.toLanguageTag(), qualityLevel(voice.quality))
  }

  override fun recordOutput(path: String?) {
    if (path != null) throw UnsupportedOperationException("Output recording is iOS only")
  }

  override fun addOnFinishedListener(listener: Callback<(event: PlaybackEnd) -> Unit>): PlatformSubscription =
    finishedListeners.add(listener)

  override fun addOnProgressListener(listener: Callback<(event: PlaybackProgress) -> Unit>): PlatformSubscription =
    progressListeners.add(listener)

  private fun started(id: Int) {
    if (!state.isCurrent(id)) return
    state.markStarted(id)
    val current = state.snapshot() ?: return
    val start = current.startMs ?: PlaybackState.nowMs()
    PlaybackNotice.post(true, start, start + current.durationMs, focus.isAudibleToMicrophone())
    main.removeCallbacks(ticker)
    main.postDelayed(ticker, 100)
  }

  private fun complete(id: Int) {
    if (!state.end(id)) return
    releaseMedia()
    wrapUp(id, true)
  }

  /** A newer play replaced `id`. */
  private fun halt(id: Int) {
    silence()
    finished(id, false)
  }

  private fun silence() {
    releaseMedia()
    tts.stop()
  }

  private fun releaseMedia() {
    media?.let {
      runCatching { it.stop() }
      it.release()
    }
    media = null
  }

  private fun wrapUp(id: Int, completed: Boolean, unplayable: Boolean = false) {
    if (state.snapshot() == null) {
      focus.abandon()
      main.removeCallbacks(ticker)
    }
    finished(id, completed, unplayable)
  }

  private fun finished(id: Int, completed: Boolean, unplayable: Boolean = false) {
    val now = PlaybackState.nowMs()
    PlaybackNotice.post(false, now, now, focus.isAudibleToMicrophone())
    finishedListeners.emit(PlaybackEnd(id.toDouble(), completed, unplayable))
  }

  private fun idOf(utteranceId: String): Int? = utteranceId.removePrefix("ting-").toIntOrNull()

  private fun checkRate(rate: Double) {
    require(rate.isFinite() && rate in 0.25..4.0) { "Rate $rate is outside 0.25–4" }
  }

  private fun estimateMs(text: String, language: SpeechLanguage): Double {
    val perUnit = if (language == SpeechLanguage.ZH_CN) 210.0 else 62.0
    return maxOf(300.0, text.length * perUnit)
  }

  private fun qualityLevel(quality: Int): Double = when {
    quality >= android.speech.tts.Voice.QUALITY_VERY_HIGH -> 3.0
    quality >= android.speech.tts.Voice.QUALITY_HIGH -> 2.0
    else -> 1.0
  }

  override fun dispose() {
    stop()
    tts.shutdown()
    super.dispose()
  }

  companion object : HybridSoundPlayerSpec.Companion {
    override fun constructor() = HybridSoundPlayer()
  }
}
