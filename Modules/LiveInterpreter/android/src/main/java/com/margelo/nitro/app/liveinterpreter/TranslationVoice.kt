package com.margelo.nitro.app.liveinterpreter

import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioRouting
import android.media.AudioTrack
import android.media.PlaybackParams
import android.util.Log
import com.margelo.nitro.app.liveinterpreter.core.JitterBuffer
import com.margelo.nitro.app.liveinterpreter.core.LiveProtocol
import com.margelo.nitro.app.liveinterpreter.core.VoiceStats

/**
 * Plays one translation stream (24 kHz mono) on its own stereo AudioTrack with per-channel gains,
 * optionally pinned to one output device. Chunks are written the moment they arrive behind the
 * audio already queued; [JitterBuffer] decides cushion, drops and time-stretch (pitch kept).
 * Used on the engine thread only.
 */
internal class TranslationVoice(private val name: String) {
  data class Scheduled(val voicedStartMs: Double, val voicedEndMs: Double)

  var stats = VoiceStats()
    private set
  private var track: AudioTrack? = null
  private var jitter = JitterBuffer()
  private var gains = floatArrayOf(1f, 1f)
  private var rate = 1.0
  private var playheadMs = 0.0
  private var lastArrivalMs: Double? = null
  private var lastChunkMs = 250.0
  private var speechEndsMs = 0.0
  /** Held (speakerTurns): the track is paused; written audio waits in its buffer. */
  var isHeld = false
    private set
  private var heldAtMs = 0.0
  private var heldSpeech = false
  var heldSpeechSinceMs: Double? = null
    private set

  val routedDeviceType: Int? get() = track?.routedDevice?.type

  fun setGains(newGains: FloatArray) {
    gains = newGains
  }

  fun start(device: AudioDeviceInfo?, onRouted: () -> Unit) {
    val format = AudioFormat.Builder()
      .setSampleRate(LiveProtocol.OUTPUT_SAMPLE_RATE)
      .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
      .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
      .build()
    val attributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_MEDIA)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
      .build()
    // Three seconds of room: writes never block; the jitter buffer keeps the real queue short.
    val bytes = LiveProtocol.OUTPUT_SAMPLE_RATE * 2 * 2 * 3
    val created = AudioTrack.Builder()
      .setAudioAttributes(attributes)
      .setAudioFormat(format)
      .setBufferSizeInBytes(bytes)
      .setTransferMode(AudioTrack.MODE_STREAM)
      .build()
    created.setPreferredDevice(device)
    created.addOnRoutingChangedListener(AudioRouting.OnRoutingChangedListener { onRouted() }, null)
    created.play()
    track = created
  }

  fun setPreferredDevice(device: AudioDeviceInfo?) {
    track?.setPreferredDevice(device)
  }

  fun stop() {
    track?.let {
      runCatching { it.pause() }
      runCatching { it.flush() }
      it.release()
    }
    track = null
    playheadMs = 0.0
    speechEndsMs = 0.0
    isHeld = false
    heldSpeech = false
    heldSpeechSinceMs = null
  }

  /** Drops everything queued (stale after a pause); keeps the track and the hold state. */
  fun discard() {
    track?.let {
      runCatching { it.pause() }
      runCatching { it.flush() }
      if (!isHeld) runCatching { it.play() }
    }
    playheadMs = 0.0
    speechEndsMs = 0.0
    heldSpeech = false
    heldSpeechSinceMs = null
  }

  fun isPlayingSpeech(nowMs: Double) = !isHeld && nowMs < speechEndsMs

  fun hasPendingSpeech(nowMs: Double) = if (isHeld) heldSpeech else nowMs < speechEndsMs

  fun hold() {
    if (isHeld) return
    isHeld = true
    heldAtMs = MonotonicClock.nowMs()
    runCatching { track?.pause() }
  }

  /** Resumes playback of everything written meanwhile. Returns the waiting audio in ms. */
  fun release(): Double {
    if (!isHeld) return 0.0
    val nowMs = MonotonicClock.nowMs()
    val waiting = maxOf(0.0, playheadMs - heldAtMs)
    isHeld = false
    playheadMs = nowMs + waiting
    if (heldSpeech) speechEndsMs = maxOf(speechEndsMs, nowMs + waiting)
    heldSpeech = false
    heldSpeechSinceMs = null
    runCatching { track?.play() }
    return waiting
  }

  fun enqueue(pcm: ShortArray, voiced: IntRange?, outputLatencyMs: Double): Scheduled? {
    val output = track ?: return null
    val nowMs = MonotonicClock.nowMs()
    val chunkMs = pcm.size * 1000.0 / LiveProtocol.OUTPUT_SAMPLE_RATE
    lastArrivalMs?.let { last ->
      val interval = nowMs - last
      if (interval > lastChunkMs + 50 && interval < JitterBuffer.TURN_GAP_MS) stats = stats.copy(lateChunks = stats.lateChunks + 1)
    }
    lastArrivalMs = nowMs
    lastChunkMs = chunkMs
    // While held the playhead is frozen at the hold time; queued audio is what was written after it.
    val reference = if (isHeld) heldAtMs else nowMs
    val backlogMs = maxOf(0.0, playheadMs - reference)
    val silenceMs = if (isHeld || backlogMs > 0) 0.0 else nowMs - playheadMs
    when (val decision = jitter.decide(backlogMs, voiced != null, silenceMs)) {
      is JitterBuffer.Decision.Drop -> {
        stats = stats.copy(droppedSilentChunks = stats.droppedSilentChunks + 1)
        return null
      }
      is JitterBuffer.Decision.Play -> {
        var next = stats.copy(cushionMs = jitter.cushionMs, playedMs = stats.playedMs + chunkMs)
        if (decision.underrun) {
          val gap = silenceMs + decision.leadingMs
          next = next.copy(
            underruns = next.underruns + 1, gapMsTotal = next.gapMsTotal + gap,
            jitterUnderruns = next.jitterUnderruns + if (silenceMs < JitterBuffer.JITTER_GAP_MS) 1 else 0,
          )
          Log.i(TAG, "underrun $name hole ${gap.toInt()} ms, cushion ${jitter.cushionMs.toInt()} ms")
        }
        if (decision.rate > 1) next = next.copy(stretchedChunks = next.stretchedChunks + 1)
        stats = next
        setRate(output, decision.rate)
        val startMs = if (backlogMs > 0) playheadMs else reference + decision.leadingMs
        if (isHeld && voiced != null) {
          heldSpeech = true
          if (heldSpeechSinceMs == null) heldSpeechSinceMs = nowMs
        }
        if (backlogMs <= 0 && decision.leadingMs > 0) {
          val frames = (decision.leadingMs / 1000 * LiveProtocol.OUTPUT_SAMPLE_RATE).toInt()
          output.write(ShortArray(frames * 2), 0, frames * 2, AudioTrack.WRITE_NON_BLOCKING)
        }
        val stereo = interleave(pcm, fadeIn = decision.underrun)
        output.write(stereo, 0, stereo.size, AudioTrack.WRITE_NON_BLOCKING)
        playheadMs = startMs + chunkMs / decision.rate
        voiced ?: return null
        val sampleMs = 1000.0 / LiveProtocol.OUTPUT_SAMPLE_RATE / decision.rate
        val voicedStart = startMs + voiced.first * sampleMs + outputLatencyMs
        val voicedEnd = startMs + (voiced.last + 1) * sampleMs + outputLatencyMs
        if (!isHeld) speechEndsMs = maxOf(speechEndsMs, voicedEnd)
        return Scheduled(voicedStart, voicedEnd)
      }
    }
  }

  private fun setRate(output: AudioTrack, newRate: Double) {
    if (newRate == rate) return
    rate = newRate
    runCatching { output.playbackParams = PlaybackParams().setSpeed(newRate.toFloat()).setPitch(1f) }
    Log.i(TAG, "stretch $name rate $newRate")
  }

  private fun interleave(pcm: ShortArray, fadeIn: Boolean): ShortArray {
    val stereo = ShortArray(pcm.size * 2)
    for (index in pcm.indices) {
      val fade = if (fadeIn && index < FADE_IN_SAMPLES) index.toFloat() / FADE_IN_SAMPLES else 1f
      val value = pcm[index] * fade
      stereo[index * 2] = (value * gains[0]).toInt().coerceIn(-32768, 32767).toShort()
      stereo[index * 2 + 1] = (value * gains.getOrElse(1) { gains[0] }).toInt().coerceIn(-32768, 32767).toShort()
    }
    return stereo
  }

  private companion object {
    const val TAG = "TingPlayback"
    const val FADE_IN_SAMPLES = 96
  }
}
