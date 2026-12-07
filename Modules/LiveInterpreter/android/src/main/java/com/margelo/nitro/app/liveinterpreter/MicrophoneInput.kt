package com.margelo.nitro.app.liveinterpreter

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Handler
import com.margelo.nitro.app.liveinterpreter.core.LiveProtocol

/**
 * Records the built-in microphone at 16 kHz mono 16-bit (no resampling needed on Android) with
 * the least processing available: UNPROCESSED when the device supports it, else VOICE_RECOGNITION
 * (no echo cancellation or noise suppression). Delivers 20 ms reads to [handler]'s thread.
 */
internal class MicrophoneInput(private val context: Context, private val handler: Handler) {
  private var record: AudioRecord? = null
  private var thread: Thread? = null
  @Volatile private var running = false

  @SuppressLint("MissingPermission")
  fun start(deliver: (ShortArray, Double) -> Unit) {
    val manager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val unprocessed = manager.getProperty(AudioManager.PROPERTY_SUPPORT_AUDIO_SOURCE_UNPROCESSED) == "true"
    val source = if (unprocessed) MediaRecorder.AudioSource.UNPROCESSED else MediaRecorder.AudioSource.VOICE_RECOGNITION
    val minimum = AudioRecord.getMinBufferSize(LiveProtocol.INPUT_SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    val created = AudioRecord(source, LiveProtocol.INPUT_SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(minimum, 16_000))
    check(created.state == AudioRecord.STATE_INITIALIZED) { "Microphone could not start" }
    created.startRecording()
    record = created
    running = true
    thread = Thread({
      val frame = ShortArray(LiveProtocol.INPUT_SAMPLE_RATE / 50)
      while (running) {
        val read = created.read(frame, 0, frame.size)
        if (read <= 0) continue
        val endMs = MonotonicClock.nowMs()
        val samples = frame.copyOf(read)
        handler.post { deliver(samples, endMs) }
      }
    }, "Ting capture").apply {
      priority = Thread.MAX_PRIORITY
      start()
    }
  }

  fun stop() {
    running = false
    thread?.join(200)
    thread = null
    record?.let {
      runCatching { it.stop() }
      it.release()
    }
    record = null
  }
}
