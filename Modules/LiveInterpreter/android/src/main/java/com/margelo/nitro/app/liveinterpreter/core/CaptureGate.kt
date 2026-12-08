package com.margelo.nitro.app.liveinterpreter.core

/**
 * The microphone path while the phone's loudspeaker may be heard (CaptureGate.swift): each chunk is decided
 * once, `CLEAR`, `ECHO` (a session that would translate the phone's voice back hears silence; the voice
 * detector skips it) or `TALK` (someone talks over the loudspeaker: everyone hears it, from [PREROLL_MS] before
 * the onset, with the phone's echo subtracted while the loudspeaker is audible). The phone keeps speaking through a
 * stretch that ends within [REACTION_MAX_MS] (a reaction); one still going then is a reply and [Event.Reply] stops it.
 * While the loudspeaker is audible, chunks wait up to [LOOKAHEAD_MS] for the gated sessions only.
 */
class CaptureGate(
  val detector: TalkOverDetector?,
  val reactionMaxMs: Double = REACTION_MAX_MS,
  val gapMs: Double = GAP_MS,
) {
  enum class Decision { CLEAR, ECHO, TALK }

  class Chunk(
    val samples: ShortArray, val start: Long, val fromMs: Double, val toMs: Double,
    val audible: List<String>, val ownPlayback: Boolean,
  ) {
    var decision: Decision = if (audible.isEmpty() && !ownPlayback) Decision.CLEAR else Decision.ECHO
      internal set
    /** The microphone with the phone's echo subtracted, for a chunk decided while the loudspeaker was audible. */
    var cleaned: ShortArray? = null
      internal set

    fun isSilenced(target: String): Boolean = decision == Decision.ECHO && (ownPlayback || audible.any { it != target })

    fun isImmediate(target: String): Boolean = !ownPlayback && audible.none { it != target }

    /** What a gated session hears of a chunk it is not silenced for. */
    val heard: ShortArray get() = if (decision == Decision.TALK) cleaned ?: samples else samples
  }

  sealed class Event {
    data class Started(val onset: TalkOverDetector.Onset) : Event()
    data class Reply(val onset: TalkOverDetector.Onset) : Event()
    data class Reaction(val onset: TalkOverDetector.Onset, val lengthMs: Double) : Event()
  }

  private class Stretch(val onset: TalkOverDetector.Onset, var lastMs: Double, var isReply: Boolean)

  private val waiting = ArrayDeque<Chunk>()
  private var stretch: Stretch? = null
  private var checkedEnd = 0L
  val isTalking: Boolean get() = stretch != null

  /** One chunk in, in order: the chunks now decided, oldest first, and what the talker over the loudspeaker did. */
  fun push(chunk: Chunk): Pair<List<Chunk>, List<Event>> {
    val events = ArrayList<Event>()
    val onset = detector?.process(chunk.samples, chunk.start, chunk.fromMs)
    if (detector != null) {
      // The talker goes on while the cleaned microphone still has speech in it (CaptureGate.swift).
      val from = maxOf(checkedEnd, detector.cleanedEnd - 2L * chunk.samples.size)
      var voicedMs = Double.NEGATIVE_INFINITY
      val open = stretch
      if (open != null && from < detector.cleanedEnd) {
        detector.cleaned(from, (detector.cleanedEnd - from).toInt())?.let { cleaned ->
          var offset = 0
          while (offset + VOICE_FRAME <= cleaned.size) {
            if (AudioLevel.level(cleaned, offset, offset + VOICE_FRAME) >= VOICE_LEVEL) {
              voicedMs = chunk.fromMs + (from + offset - chunk.start) / 16.0
            }
            offset += VOICE_FRAME
          }
        }
      }
      checkedEnd = maxOf(checkedEnd, detector.cleanedEnd)
      if (open != null) open.lastMs = maxOf(open.lastMs, detector.lastExcessAtMs, voicedMs)
    }
    if (chunk.audible.isEmpty() && stretch?.isReply == true) stretch = null
    if (onset != null && !chunk.ownPlayback && (chunk.audible.isNotEmpty() || waiting.isNotEmpty())) {
      val from = onset.atMs - PREROLL_MS
      for (queued in waiting) if (queued.toMs > from && !queued.ownPlayback) queued.decision = Decision.TALK
      if (stretch == null) {
        events.add(Event.Started(onset))
        if (chunk.audible.isNotEmpty()) stretch = Stretch(onset, onset.atMs, false)
      }
      if (chunk.decision == Decision.ECHO) chunk.decision = Decision.TALK
    }
    stretch?.let { open ->
      if (!open.isReply) {
        if (open.lastMs - open.onset.atMs >= reactionMaxMs) {
          open.isReply = true
          events.add(Event.Reply(open.onset))
        } else if (chunk.toMs - open.lastMs >= gapMs) {
          stretch = null
          events.add(Event.Reaction(open.onset, open.lastMs + 10 - open.onset.atMs))
        }
      }
    }
    if (stretch != null && !chunk.ownPlayback && chunk.decision == Decision.ECHO) chunk.decision = Decision.TALK
    if (detector == null) return listOf(chunk) to events
    waiting.addLast(chunk)
    val decided = ArrayList<Chunk>()
    while (waiting.isNotEmpty()) {
      val first = waiting.first()
      val ready = when (first.decision) {
        Decision.CLEAR -> true
        Decision.ECHO -> first.ownPlayback || chunk.toMs - first.toMs >= LOOKAHEAD_MS
        Decision.TALK -> first.audible.isEmpty() || detector.isCleaned(first.start + first.samples.size)
      }
      if (!ready) break
      waiting.removeFirst()
      if (first.audible.isNotEmpty()) first.cleaned = detector.cleaned(first.start, first.samples.size)
      decided.add(first)
    }
    return decided to events
  }

  fun flush(): List<Chunk> {
    val all = waiting.toList()
    waiting.clear()
    for (chunk in all) if (chunk.audible.isNotEmpty()) chunk.cleaned = detector?.cleanedSoFar(chunk.start, chunk.samples.size)
    return all
  }

  companion object {
    const val LOOKAHEAD_MS = 300.0
    const val PREROLL_MS = 200.0
    /** The app's short-line bound (ReactionSettings.maxSpeechMs in FloorTracker.kt). */
    const val REACTION_MAX_MS = 1200.0
    const val GAP_MS = 300.0
    /** Speech in the cleaned microphone: VoiceActivity's level (−42 dBFS) over its 10 ms frames. */
    const val VOICE_LEVEL = 0.3
    private const val VOICE_FRAME = 160
  }
}
