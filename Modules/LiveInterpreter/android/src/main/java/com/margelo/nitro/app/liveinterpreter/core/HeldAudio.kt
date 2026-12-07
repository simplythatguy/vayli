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
 * spilled to a file and read back one at a time; past [maxSamples] the oldest audio is dropped.
 * Used on the engine thread only.
 */
class HeldAudio(
  private val name: String,
  private val directory: File,
  val memoryLimitSamples: Int = 20 * LiveProtocol.OUTPUT_SAMPLE_RATE,
  val maxSamples: Int = 600 * LiveProtocol.OUTPUT_SAMPLE_RATE,
) {
  class Item(val leadingSilenceSamples: Int, val pcm: ShortArray, val fadeIn: Boolean) {
    val samples: Int get() = leadingSilenceSamples + pcm.size
  }

  private val memory = ArrayDeque<Item>()
  private var memoryPcmSamples = 0
  private var file: RandomAccessFile? = null
  private var fileRef: File? = null
  private var readOffset = 0L
  private var writeOffset = 0L
  private var spilledCount = 0
  var totalSamples = 0
    private set
  var droppedSamples = 0
    private set

  val isEmpty: Boolean get() = memory.isEmpty() && spilledCount == 0
  val memoryBytes: Int get() = memoryPcmSamples * 2
  val spilledBytes: Long get() = writeOffset - readOffset

  fun append(item: Item) {
    memory.addLast(item)
    memoryPcmSamples += item.pcm.size
    totalSamples += item.samples
    while (memoryPcmSamples > memoryLimitSamples && memory.size > 1) {
      val oldest = memory.removeFirst()
      memoryPcmSamples -= oldest.pcm.size
      if (!spill(oldest)) {
        memory.addFirst(oldest)
        memoryPcmSamples += oldest.pcm.size
        break
      }
    }
    while (totalSamples > maxSamples) {
      val dropped = popFirst() ?: break
      droppedSamples += dropped.samples
    }
  }

  fun popFirst(): Item? {
    val item = if (spilledCount > 0) readSpilled() else memory.removeFirstOrNull()?.also { memoryPcmSamples -= it.pcm.size }
    if (item != null) totalSamples -= item.samples
    if (spilledCount == 0) closeFile()
    return item
  }

  fun removeAll() {
    memory.clear()
    memoryPcmSamples = 0
    totalSamples = 0
    spilledCount = 0
    closeFile()
  }

  // Spill file records: [leading silence Int32][count Int32][fade Byte][count × Int16], little-endian.
  private fun spill(item: Item): Boolean = runCatching {
    val handle = file ?: openFile()
    val record = ByteBuffer.allocate(9 + item.pcm.size * 2).order(ByteOrder.LITTLE_ENDIAN)
    record.putInt(item.leadingSilenceSamples).putInt(item.pcm.size).put(if (item.fadeIn) 1 else 0)
    record.asShortBuffer().put(item.pcm)
    handle.seek(writeOffset)
    handle.write(record.array())
    writeOffset += record.capacity()
    spilledCount += 1
  }.isSuccess

  private fun readSpilled(): Item? = runCatching {
    val handle = file ?: error("no spill file")
    handle.seek(readOffset)
    val header = ByteArray(9).also { handle.readFully(it) }
    val head = ByteBuffer.wrap(header).order(ByteOrder.LITTLE_ENDIAN)
    val silence = head.getInt()
    val count = head.getInt()
    val fade = head.get() == 1.toByte()
    val body = ByteArray(count * 2).also { handle.readFully(it) }
    val pcm = ShortArray(count)
    ByteBuffer.wrap(body).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(pcm)
    readOffset += 9 + body.size
    spilledCount -= 1
    Item(silence, pcm, fade)
  }.getOrElse {
    spilledCount = 0
    closeFile()
    null
  }

  private fun openFile(): RandomAccessFile {
    directory.mkdirs()
    val target = File(directory, "$name-${UUID.randomUUID()}.pcm")
    val handle = RandomAccessFile(target, "rw")
    file = handle
    fileRef = target
    readOffset = 0
    writeOffset = 0
    return handle
  }

  private fun closeFile() {
    runCatching { file?.close() }
    file = null
    fileRef?.delete()
    fileRef = null
    readOffset = 0
    writeOffset = 0
  }
}
