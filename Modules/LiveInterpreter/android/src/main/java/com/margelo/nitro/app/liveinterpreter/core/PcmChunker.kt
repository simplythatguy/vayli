package com.margelo.nitro.app.liveinterpreter.core

/** Collects samples and hands out fixed-size upload chunks with their absolute start index. */
class PcmChunker(val chunkSize: Int) {
  private var pending = ShortArray(0)
  var emittedSamples = 0L
    private set

  fun append(samples: ShortArray): List<Pair<Long, ShortArray>> {
    pending += samples
    val chunks = ArrayList<Pair<Long, ShortArray>>()
    var offset = 0
    while (pending.size - offset >= chunkSize) {
      chunks.add(emittedSamples to pending.copyOfRange(offset, offset + chunkSize))
      offset += chunkSize
      emittedSamples += chunkSize
    }
    if (offset > 0) pending = pending.copyOfRange(offset, pending.size)
    return chunks
  }
}
