package com.margelo.nitro.app.liveinterpreter.core

import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.UUID

/**
 * Translated audio not written to the track yet: held while a voice waits (a turn in speakerTurns,
 * a pause), and the backlog a released voice is still feeding to its track. Oldest first. Same rules
 * as HeldAudio.swift: 24 kHz mono 16-bit, the newest [memoryLimitSamples] in memory, older items
 * spilled to segment files of about [segmentBytes] and read back one at a time; a segment is deleted
 * once read, so the files hold the waiting audio plus at most one segment. Past [maxSamples] the
 * oldest audio is dropped and counted; an item that cannot be spilled (the oldest in memory) is
 * dropped and counted too, so memory stays bounded. Used on the engine thread only.
 */
class HeldAudio(
  private val name: String,
  private val directory: File,
  val memoryLimitSamples: Int = 20 * LiveProtocol.OUTPUT_SAMPLE_RATE,
  val maxSamples: Int = 600 * LiveProtocol.OUTPUT_SAMPLE_RATE,
  val segmentBytes: Int = 1 shl 20,
) {
  class Item(val leadingSilenceSamples: Int, val pcm: ShortArray, val fadeIn: Boolean) {
    val samples: Int get() = leadingSilenceSamples + pcm.size
  }

  /** One spill file: records written at [writeOffset], read from [readOffset]. */
  private class Segment(val handle: RandomAccessFile, val file: File) {
    var readOffset = 0L
    var writeOffset = 0L
    var count = 0
    var samples = 0

    fun delete() {
      runCatching { handle.close() }
      file.delete()
    }
  }

  private val memory = ArrayDeque<Item>()
  private var memoryPcmSamples = 0
  private val segments = ArrayDeque<Segment>()
  var totalSamples = 0
    private set
  /** Samples dropped: more than [maxSamples] waiting, or a spill that could not be written or read back. */
  var droppedSamples = 0
    private set

  val isEmpty: Boolean get() = memory.isEmpty() && segments.isEmpty()
  val memoryBytes: Int get() = memoryPcmSamples * 2
  val spilledBytes: Long get() = segments.sumOf { it.writeOffset - it.readOffset }

  fun append(item: Item) {
    memory.addLast(item)
    memoryPcmSamples += item.pcm.size
    totalSamples += item.samples
    while (memoryPcmSamples > memoryLimitSamples && memory.size > 1) {
      val oldest = memory.removeFirst()
      memoryPcmSamples -= oldest.pcm.size
      if (!spill(oldest)) drop(oldest.samples)
    }
    while (totalSamples > maxSamples) {
      val dropped = popFirst() ?: break
      droppedSamples += dropped.samples
    }
  }

  fun popFirst(): Item? {
    while (true) {
      val segment = segments.firstOrNull() ?: break
      val item = readSpilled(segment) ?: continue
      totalSamples -= item.samples
      return item
    }
    val item = memory.removeFirstOrNull() ?: return null
    memoryPcmSamples -= item.pcm.size
    totalSamples -= item.samples
    return item
  }

  fun removeAll() {
    memory.clear()
    memoryPcmSamples = 0
    totalSamples = 0
    segments.forEach { it.delete() }
    segments.clear()
  }

  private fun drop(samples: Int) {
    totalSamples -= samples
    droppedSamples += samples
  }

  // Spill records: [leading silence Int32][count Int32][fade Byte][count × Int16], little-endian.
  private fun spill(item: Item): Boolean {
    val last = segments.lastOrNull()
    val segment = if (last == null || last.writeOffset >= segmentBytes) {
      (openSegment() ?: return false).also { segments.addLast(it) }
    } else {
      last
    }
    val record = ByteBuffer.allocate(9 + item.pcm.size * 2).order(ByteOrder.LITTLE_ENDIAN)
    record.putInt(item.leadingSilenceSamples).putInt(item.pcm.size).put(if (item.fadeIn) 1 else 0)
    record.asShortBuffer().put(item.pcm)
    val written = runCatching {
      segment.handle.seek(segment.writeOffset)
      segment.handle.write(record.array())
    }.isSuccess
    if (!written) {
      if (segment.count == 0) segments.removeLast().delete()
      return false
    }
    segment.writeOffset += record.capacity()
    segment.count += 1
    segment.samples += item.samples
    return true
  }

  /** The segment's next item; a segment read to its end is deleted, one that cannot be read is dropped whole. */
  private fun readSpilled(segment: Segment): Item? = runCatching {
    val handle = segment.handle
    handle.seek(segment.readOffset)
    val header = ByteArray(9).also { handle.readFully(it) }
    val head = ByteBuffer.wrap(header).order(ByteOrder.LITTLE_ENDIAN)
    val silence = head.getInt()
    val count = head.getInt()
    val fade = head.get() == 1.toByte()
    val body = ByteArray(count * 2).also { handle.readFully(it) }
    val pcm = ShortArray(count)
    ByteBuffer.wrap(body).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(pcm)
    val item = Item(silence, pcm, fade)
    segment.readOffset += 9 + body.size
    segment.count -= 1
    segment.samples -= item.samples
    if (segment.count == 0) segments.removeFirst().delete()
    item
  }.getOrElse {
    drop(segment.samples)
    segments.removeFirst().delete()
    null
  }

  private fun openSegment(): Segment? = runCatching {
    directory.mkdirs()
    val target = File(directory, "$name-${UUID.randomUUID()}.pcm")
    Segment(RandomAccessFile(target, "rw"), target)
  }.getOrNull()
}
