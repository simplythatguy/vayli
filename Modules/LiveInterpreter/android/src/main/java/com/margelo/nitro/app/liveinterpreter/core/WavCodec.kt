package com.margelo.nitro.app.liveinterpreter.core

import java.nio.ByteBuffer
import java.nio.ByteOrder

/** 16-bit PCM RIFF/WAVE encoding and decoding (decoded audio is mixed down to mono). */
object WavCodec {
  data class Audio(val samples: ShortArray, val sampleRate: Int)

  fun encode(samples: ShortArray, sampleRate: Int, channels: Int = 1): ByteArray {
    val buffer = ByteBuffer.allocate(44 + samples.size * 2).order(ByteOrder.LITTLE_ENDIAN)
    buffer.put("RIFF".toByteArray()).putInt(36 + samples.size * 2).put("WAVEfmt ".toByteArray())
    buffer.putInt(16).putShort(1).putShort(channels.toShort()).putInt(sampleRate)
    buffer.putInt(sampleRate * 2 * channels).putShort((2 * channels).toShort()).putShort(16)
    buffer.put("data".toByteArray()).putInt(samples.size * 2)
    for (sample in samples) buffer.putShort(sample)
    return buffer.array()
  }

  fun decode(bytes: ByteArray): Audio {
    val buffer = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
    fun tag(at: Int) = String(bytes, at, 4, Charsets.US_ASCII)
    require(bytes.size >= 12 && tag(0) == "RIFF" && tag(8) == "WAVE") { "Not a RIFF/WAVE file" }
    var offset = 12
    var channels = 0
    var rate = 0
    var bits = 0
    while (offset + 8 <= bytes.size) {
      val id = tag(offset)
      val size = buffer.getInt(offset + 4)
      val body = offset + 8
      if (id == "fmt ") {
        channels = buffer.getShort(body + 2).toInt()
        rate = buffer.getInt(body + 4)
        bits = buffer.getShort(body + 14).toInt()
      } else if (id == "data") {
        require(bits == 16 && channels > 0) { "Unsupported WAV: $bits-bit, $channels channels" }
        val frames = minOf(size, bytes.size - body) / 2 / channels
        val mono = ShortArray(frames) { frame ->
          var sum = 0
          for (channel in 0 until channels) sum += buffer.getShort(body + (frame * channels + channel) * 2)
          (sum / channels).toShort()
        }
        return Audio(mono, rate)
      }
      offset = body + size + (size % 2)
    }
    throw IllegalArgumentException("WAV has no data chunk")
  }
}
