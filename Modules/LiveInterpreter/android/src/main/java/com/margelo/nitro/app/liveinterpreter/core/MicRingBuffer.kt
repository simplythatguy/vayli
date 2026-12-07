package com.margelo.nitro.app.liveinterpreter.core

/** The most recent microphone audio (16 kHz mono), addressed by absolute sample index, for clips. */
class MicRingBuffer(seconds: Int, sampleRate: Int) {
  private val storage = ShortArray(seconds * sampleRate)
  var totalWritten = 0L
    private set

  fun append(samples: ShortArray) {
    for (sample in samples) {
      storage[(totalWritten % storage.size).toInt()] = sample
      totalWritten += 1
    }
  }

  /** Samples in [start, end) still held, or null when the range has been overwritten. */
  fun extract(start: Long, end: Long): ShortArray? {
    val oldest = maxOf(0L, totalWritten - storage.size)
    val from = maxOf(start, oldest)
    val to = minOf(end, totalWritten)
    if (from >= to) return null
    return ShortArray((to - from).toInt()) { storage[((from + it) % storage.size).toInt()] }
  }
}
