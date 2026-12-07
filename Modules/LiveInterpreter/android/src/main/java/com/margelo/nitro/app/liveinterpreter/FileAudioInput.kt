package com.margelo.nitro.app.liveinterpreter

import android.os.Handler
import com.margelo.nitro.app.liveinterpreter.core.LiveProtocol
import com.margelo.nitro.app.liveinterpreter.core.WavCodec
import java.io.File

/** Feeds a 16 kHz 16-bit WAV through the pipeline in real time, then 8 s of silence. Engine thread only. */
internal class FileAudioInput(path: String, private val handler: Handler, private val chunkMs: Double) {
  private val samples: ShortArray
  private var delivered = 0
  private var startMs = 0.0
  private var running = false

  init {
    val audio = WavCodec.decode(File(path).readBytes())
    require(audio.sampleRate == LiveProtocol.INPUT_SAMPLE_RATE) { "Replay files must be 16 kHz, got ${audio.sampleRate}" }
    samples = audio.samples
  }

  fun start(deliver: (ShortArray, Double) -> Unit, finished: () -> Unit) {
    startMs = MonotonicClock.nowMs()
    running = true
    val total = samples.size + 8 * LiveProtocol.INPUT_SAMPLE_RATE
    val tick = object : Runnable {
      override fun run() {
        if (!running) return
        val nowMs = MonotonicClock.nowMs()
        val due = minOf(total, ((nowMs - startMs) * LiveProtocol.INPUT_SAMPLE_RATE / 1000).toInt())
        if (due > delivered) {
          val slice = ShortArray(due - delivered) { index -> samples.getOrElse(delivered + index) { 0.toShort() } }
          delivered = due
          deliver(slice, nowMs)
        }
        if (delivered >= total) {
          running = false
          finished()
        } else {
          // 10 ms deliveries at most, like the microphone's, so the meter's 30 Hz cadence is even.
          handler.postDelayed(this, minOf(10.0, chunkMs / 2).toLong())
        }
      }
    }
    handler.post(tick)
  }

  fun stop() {
    running = false
  }
}
