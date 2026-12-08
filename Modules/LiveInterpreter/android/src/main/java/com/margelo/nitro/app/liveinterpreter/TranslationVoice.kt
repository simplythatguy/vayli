package com.margelo.nitro.app.liveinterpreter

import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioRouting
import android.media.AudioTrack
import android.media.PlaybackParams
import android.util.Log
import com.margelo.nitro.app.liveinterpreter.core.HeldAudio
import com.margelo.nitro.app.liveinterpreter.core.JitterBuffer
import com.margelo.nitro.app.liveinterpreter.core.LiveProtocol
import com.margelo.nitro.app.liveinterpreter.core.ResumePoint
import com.margelo.nitro.app.liveinterpreter.core.VoiceStats
import java.io.File

/**
 * Plays one translation stream (24 kHz mono) on its own stereo AudioTrack with per-channel gains,
 * optionally pinned to one output device. Chunks are written the moment they arrive behind the
 * audio already queued; [JitterBuffer] decides cushion, drops and time-stretch (pitch kept).
 * While held, and while a released backlog drains, audio waits in [pending] (bounded, spilled to a
 * file past 20 s) and is written to the track at most [PUMP_AHEAD_MS] ahead: the track's own buffer
 * holds 3 s, and a non-blocking write past it would be cut off.
 * Used on the engine thread only.
 */
internal class TranslationVoice(private val name: String, spillDirectory: File) {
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
  /** Held (speakerTurns, a pause): the track is paused; new audio waits in [pending]. */
  var isHeld = false
    private set
  private val pending = HeldAudio(name, spillDirectory)
  private var heldAtMs = 0.0
  private var heldSpeech = false
  var heldSpeechSinceMs: Double? = null
    private set

  val routedDeviceType: Int? get() = track?.routedDevice?.type

  /**
   * Each piece of audio written to the track, with the monotonic ms it starts playing (before output latency)
   * and its rate: what this voice really plays (the talk-over detector's reference, LiveEngine). Audio still on
   * a paused track is announced again, at its new time, when the track resumes.
   */
  var onTrackAudio: ((pcm: ShortArray, startMs: Double, rate: Double) -> Unit)? = null
  private class Written(val pcm: ShortArray, var startMs: Double, val rate: Double) {
    val endMs get() = startMs + pcm.size * 1000.0 / LiveProtocol.OUTPUT_SAMPLE_RATE / rate
  }
  private val onTrack = ArrayDeque<Written>()
  private var trackEndMs = 0.0
  /** What a pause for a talker took off the track, played before [pending] (from the start of the syllable it stopped in). */
  private var resumeFirst: HeldAudio.Item? = null
  /** Of the last pause for a talker: how much already heard plays again, ms. */
  var lastResumeRepeatMs = 0.0
    private set

  /** Audio waiting to be heard (on the track or held), ms. */
  fun waitingMs(nowMs: Double): Double = maxOf(0.0, playheadMs - (if (isHeld) heldAtMs else nowMs))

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
    pending.removeAll()
    resumeFirst = null
    onTrack.clear()
    trackEndMs = 0.0
    playheadMs = 0.0
    speechEndsMs = 0.0
    isHeld = false
    heldSpeech = false
    heldSpeechSinceMs = null
  }

  /** Drops everything queued (stale after a pause); keeps the track and the hold state. */
  fun discard() {
    pending.removeAll()
    resumeFirst = null
    onTrack.clear()
    trackEndMs = 0.0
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

  /**
   * Stops at once for someone talking over the loudspeaker (TranslationVoice.swift `pause`): held, and what is on the
   * track is taken off and plays again from the start of the syllable it stopped in ([ResumePoint]), not from where
   * the track paused mid-syllable. Returns the waiting audio in ms.
   */
  fun pauseForTalker(): Double {
    val nowMs = MonotonicClock.nowMs()
    val output = track
    if (isHeld || output == null) { hold(); return waitingMs(nowMs) }
    runCatching { output.pause() }
    // What was written, as one line of audio from up to 400 ms before now (gaps as zeros), and where now falls in it.
    val recent = onTrack.filter { it.endMs > nowMs - 400 }
    var audio = ShortArray(0)
    var stop = 0
    var lastEnd: Double? = null
    for (written in recent) {
      val perMs = LiveProtocol.OUTPUT_SAMPLE_RATE / 1000.0 * written.rate
      val gap = lastEnd?.let { maxOf(0, ((written.startMs - it) * perMs).toInt()) } ?: 0
      val start = audio.size + gap
      audio = audio.copyOf(start) + written.pcm
      if (nowMs >= written.startMs) stop = start + minOf(written.pcm.size, ((nowMs - written.startMs) * perMs).toInt())
      lastEnd = written.endMs
    }
    val from = ResumePoint.sample(audio, stop, LiveProtocol.OUTPUT_SAMPLE_RATE)
    lastResumeRepeatMs = (stop - from) * 1000.0 / LiveProtocol.OUTPUT_SAMPLE_RATE
    runCatching { output.flush() }
    onTrack.clear()
    trackEndMs = 0.0
    resumeFirst = if (from < audio.size) HeldAudio.Item(0, audio.copyOfRange(from, audio.size), true) else null
    isHeld = true
    heldAtMs = nowMs
    playheadMs = maxOf(playheadMs, nowMs) + lastResumeRepeatMs
    if (resumeFirst != null || !pending.isEmpty) {
      heldSpeech = true
      if (heldSpeechSinceMs == null) heldSpeechSinceMs = nowMs
    }
    speechEndsMs = minOf(speechEndsMs, nowMs)
    return waitingMs(nowMs)
  }

  /** Resumes playback of everything written meanwhile. Returns the waiting audio in ms. */
  fun release(): Double {
    if (!isHeld) return 0.0
    val nowMs = MonotonicClock.nowMs()
    val waiting = maxOf(0.0, playheadMs - heldAtMs)
    isHeld = false
    playheadMs = nowMs + waiting
    if (heldSpeech) speechEndsMs = maxOf(speechEndsMs, nowMs + waiting)
    // What was still on the paused track plays from now on.
    val shift = nowMs - heldAtMs
    onTrack.removeAll { it.endMs <= heldAtMs }
    for (written in onTrack) {
      written.startMs += shift
      onTrackAudio?.invoke(written.pcm, written.startMs, written.rate)
    }
    trackEndMs = if (onTrack.isEmpty()) 0.0 else trackEndMs + shift
    heldSpeech = false
    heldSpeechSinceMs = null
    runCatching { track?.play() }
    pump()
    return waiting
  }

  /** Waiting audio in memory and in the spill file, bytes; dropped past the 10-minute cap, ms. */
  val pendingMemoryBytes: Int get() = pending.memoryBytes
  val pendingSpilledBytes: Long get() = pending.spilledBytes
  val pendingDroppedMs: Double get() = pending.droppedSamples * 1000.0 / LiveProtocol.OUTPUT_SAMPLE_RATE

  /** Writes waiting audio to the track, keeping at most [PUMP_AHEAD_MS] on it (engine ticker, release, enqueue). */
  fun pump() {
    val output = track ?: return
    while (!isHeld) {
      val pendingMs = (pending.totalSamples + (resumeFirst?.samples ?: 0)) * 1000.0 / LiveProtocol.OUTPUT_SAMPLE_RATE
      val onTrackMs = maxOf(0.0, playheadMs - MonotonicClock.nowMs()) - pendingMs
      if (onTrackMs >= PUMP_AHEAD_MS) return
      val next = resumeFirst?.also { resumeFirst = null } ?: pending.popFirst() ?: return
      write(output, next)
    }
  }

  private fun add(output: AudioTrack, item: HeldAudio.Item) {
    if (isHeld || !pending.isEmpty || resumeFirst != null) {
      pending.append(item)
      if (!isHeld) pump()
    } else {
      write(output, item)
    }
  }

  private fun write(output: AudioTrack, item: HeldAudio.Item) {
    val nowMs = MonotonicClock.nowMs()
    val startMs = maxOf(nowMs, trackEndMs) + item.leadingSilenceSamples * 1000.0 / LiveProtocol.OUTPUT_SAMPLE_RATE / rate
    val written = Written(item.pcm, startMs, rate)
    trackEndMs = written.endMs
    onTrack.removeAll { it.endMs <= nowMs }
    onTrack.addLast(written)
    onTrackAudio?.invoke(item.pcm, startMs, rate)
    if (item.leadingSilenceSamples > 0) {
      output.write(ShortArray(item.leadingSilenceSamples * 2), 0, item.leadingSilenceSamples * 2, AudioTrack.WRITE_NON_BLOCKING)
    }
    val stereo = interleave(item.pcm, item.fadeIn)
    output.write(stereo, 0, stereo.size, AudioTrack.WRITE_NON_BLOCKING)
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
        val leading = if (backlogMs <= 0 && decision.leadingMs > 0) (decision.leadingMs / 1000 * LiveProtocol.OUTPUT_SAMPLE_RATE).toInt() else 0
        add(output, HeldAudio.Item(leading, pcm, decision.underrun))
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
    /** Well inside the track's 3 s buffer, and above the 400 ms cushion plus the 100 ms ticker. */
    const val PUMP_AHEAD_MS = 2000.0
  }
}
