package com.margelo.nitro.app.liveinterpreter.core

/**
 * The microphone path while the phone's loudspeaker may be heard (CaptureGate.swift): each chunk is decided
 * once, `CLEAR`, `ECHO` (a session that would translate the phone's voice back hears silence; the voice
 * detector skips it) or `TALK` (someone talks over the loudspeaker: everyone hears it, from [PREROLL_MS] before
 * the onset). While the loudspeaker is audible, chunks wait up to [LOOKAHEAD_MS] for the gated sessions only.
 */
class CaptureGate(val detector: TalkOverDetector?) {
  enum class Decision { CLEAR, ECHO, TALK }

  class Chunk(
    val samples: ShortArray, val start: Long, val fromMs: Double, val toMs: Double,
    val audible: List<String>, val ownPlayback: Boolean,
  ) {
    var decision: Decision = if (audible.isEmpty() && !ownPlayback) Decision.CLEAR else Decision.ECHO
      internal set

    fun isSilenced(target: String): Boolean = decision == Decision.ECHO && (ownPlayback || audible.any { it != target })

    fun isImmediate(target: String): Boolean = !ownPlayback && audible.none { it != target }
  }

  private val waiting = ArrayDeque<Chunk>()
  var isTalking = false
    private set

  /** One chunk in, in order: the chunks now decided, oldest first, and the onset this chunk decided, if any. */
  fun push(chunk: Chunk): Pair<List<Chunk>, TalkOverDetector.Onset?> {
    val onset = detector?.process(chunk.samples, chunk.start, chunk.fromMs)
    if (chunk.audible.isEmpty()) isTalking = false
    var accepted: TalkOverDetector.Onset? = null
    if (onset != null && !chunk.ownPlayback && (chunk.audible.isNotEmpty() || waiting.isNotEmpty())) {
      accepted = onset
      isTalking = chunk.audible.isNotEmpty()
      val from = onset.atMs - PREROLL_MS
      for (queued in waiting) if (queued.toMs > from && !queued.ownPlayback) queued.decision = Decision.TALK
      if (chunk.decision == Decision.ECHO) chunk.decision = Decision.TALK
    }
    if (isTalking && !chunk.ownPlayback && chunk.decision == Decision.ECHO) chunk.decision = Decision.TALK
    if (detector == null || (waiting.isEmpty() && (chunk.decision != Decision.ECHO || chunk.ownPlayback))) {
      return (flush() + chunk) to accepted
    }
    waiting.addLast(chunk)
    val decided = ArrayList<Chunk>()
    while (waiting.isNotEmpty()) {
      val first = waiting.first()
      if (first.decision != Decision.ECHO || first.ownPlayback || chunk.toMs - first.toMs >= LOOKAHEAD_MS) decided.add(waiting.removeFirst()) else break
    }
    return decided to accepted
  }

  fun flush(): List<Chunk> {
    val all = waiting.toList()
    waiting.clear()
    return all
  }

  companion object {
    const val LOOKAHEAD_MS = 300.0
    const val PREROLL_MS = 200.0
  }
}
