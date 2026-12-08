package com.margelo.nitro.app.liveinterpreter.core

/**
 * Holds, drops or plays each translated chunk so the translation never talks over the speaker (VoiceGuard.swift). A
 * candidate's voice waits for the app's answer (`resolve`), at most `APP_CAP_MS` from its first voice.
 */
class VoiceGuard(settings: ReactionSettings = ReactionSettings(), var holdsReactions: Boolean = true, var dropsRepeats: Boolean = true, prefix: String) {
  class Chunk(val pcm: ShortArray, val voiced: Boolean, val receivedMs: Double)
  enum class Action { PLAY, HOLD, DROP }
  /** The app's answer for a run (`resolveReaction`). */
  enum class Resolution { REACTION, TURN }
  class Release(val target: String, val reactionId: String, val chunks: List<Chunk>)
  private class Stash(val reactionId: String, val startedMs: Double, val chunks: MutableList<Chunk>, var firstVoicedMs: Double?)

  val floor = FloorTracker(settings)
  val book = ReactionBook(prefix)
  private val repeats = RepeatFilter()
  private val stashes = HashMap<String, Stash>()
  private val lastPlayedVoicedMs = HashMap<String, Double>()
  private val lateBursts = HashMap<String, Pair<String, Double>>()
  var holderFamily: String? = null
    private set
  val repeatDroppedMs = HashMap<String, Double>()
  val reactionDroppedMs = HashMap<String, Double>()
  var lastReason = ""
    private set
  private val resolutions = HashMap<String, Resolution>()
  private val resolutionOrder = ArrayDeque<String>()

  /**
   * The app's answer for a run. A turn after a reaction is an upgrade (the line grew into a turn): the run's audio from
   * now on plays and a late-burst drop for it ends; audio already dropped stays dropped. A reaction after a turn changes
   * nothing.
   */
  fun resolve(reactionId: String, resolution: Resolution) {
    if (resolution == Resolution.TURN) lateBursts.entries.removeAll { it.value.first == reactionId }
    when (resolutions[reactionId]) {
      null -> {
        resolutions[reactionId] = resolution
        resolutionOrder.addLast(reactionId)
        if (resolutionOrder.size > KEPT_RESOLUTIONS) resolutions.remove(resolutionOrder.removeFirst())
      }
      Resolution.REACTION -> if (resolution == Resolution.TURN) resolutions[reactionId] = Resolution.TURN
      Resolution.TURN -> {}
    }
  }

  private fun dropsVoice(entry: ReactionBook.Entry): Boolean =
    resolutions[entry.id] == Resolution.REACTION || (resolutions[entry.id] == null && entry.decision == ReactionSignals.Decision.REACTION)

  private fun awaitsApp(entry: ReactionBook.Entry): Boolean =
    resolutions[entry.id] == null && entry.decision == ReactionSignals.Decision.CANDIDATE

  fun input(session: String, text: String, atMs: Double, utteranceId: String) {
    floor.source(session, text, atMs, utteranceId)
    repeats.input(session, text, atMs)
  }

  fun output(target: String, text: String, atMs: Double) = repeats.output(target, text, atMs)

  private val silencedUntil = HashMap<String, Double>()
  val unusableDroppedMs = HashMap<String, Double>()

  /** The voice after a translation text that was not kept is not heard, for at most 1.5 s (VoiceGuard.swift). */
  fun translation(target: String, usable: Boolean, atMs: Double) {
    if (usable) silencedUntil.remove(target) else silencedUntil[target] = atMs + UNUSABLE_HOLD_MS
  }

  fun audio(target: String, pcm: ShortArray, voiced: Boolean, receivedMs: Double): Action {
    val family = LanguageFamily.of(target)
    val ms = pcm.size * 1000.0 / LiveProtocol.OUTPUT_SAMPLE_RATE
    val busy = lastPlayedVoicedMs[target]?.let { receivedMs - it < BUSY_MS } ?: false
    val until = silencedUntil[target]
    if (voiced && until != null && receivedMs < until) {
      unusableDroppedMs[target] = (unusableDroppedMs[target] ?: 0.0) + ms
      lastReason = "unusable translation"
      return Action.DROP
    }
    if (dropsRepeats && voiced && repeats.isRepeating(target) &&
      (holderFamily == family || (repeats.repeatUnits[target] ?: 0) >= LONG_REPEAT_UNITS)) {
      repeatDroppedMs[target] = (repeatDroppedMs[target] ?: 0.0) + ms
      lastReason = "repeat \"${repeats.lastOutput[target] ?: ""}\" (holder ${holderFamily ?: "-"})"
      return Action.DROP
    }
    stashes[target]?.let { stash ->
      stash.chunks.add(Chunk(pcm, voiced, receivedMs))
      if (voiced && stash.firstVoicedMs == null) stash.firstVoicedMs = receivedMs
      return Action.HOLD
    }
    lateBursts[target]?.let { (id, startedMs) ->
      if (voiced && receivedMs - startedMs < MAX_REACTION_AUDIO_MS) {
        reactionDroppedMs[target] = (reactionDroppedMs[target] ?: 0.0) + ms
        lastReason = "late reaction $id"
        return Action.DROP
      }
      lateBursts.remove(target)
    }
    if (holdsReactions && voiced && !busy) {
      val pending = book.pending(family)
      if (pending != null) {
        stashes[target] = Stash(pending.id, receivedMs, mutableListOf(Chunk(pcm, voiced, receivedMs)), receivedMs)
        book.setVoice(pending.id, ReactionBook.Voice.HELD, 0.0)
        return Action.HOLD
      }
      // Decided before its translation arrived: a reaction's next burst is dropped, a candidate's waits for the app.
      val late = if (holderFamily == family) book.unvoiced(family, receivedMs, LATE_REACTION_MS) { dropsVoice(it) || awaitsApp(it) } else null
      if (late != null && awaitsApp(late)) {
        stashes[target] = Stash(late.id, receivedMs, mutableListOf(Chunk(pcm, voiced, receivedMs)), receivedMs)
        book.setVoice(late.id, ReactionBook.Voice.HELD, 0.0)
        return Action.HOLD
      }
      if (late != null) {
        lateBursts[target] = Pair(late.id, receivedMs)
        book.setVoice(late.id, ReactionBook.Voice.DROPPED, 0.0)
        reactionDroppedMs[target] = (reactionDroppedMs[target] ?: 0.0) + ms
        lastReason = "late reaction ${late.id}"
        return Action.DROP
      }
    }
    if (voiced) lastPlayedVoicedMs[target] = receivedMs
    return Action.PLAY
  }

  fun update(nowMs: Double, lastSpeechMs: Double, speechKnownSinceMs: Double): List<Release> {
    book.update(floor.signals(nowMs, lastSpeechMs, speechKnownSinceMs), nowMs)
    holderFamily = floor.holderFamily(nowMs, lastSpeechMs, speechKnownSinceMs)
    val releases = ArrayList<Release>()
    for ((target, stash) in stashes.entries.toList()) {
      val entry = book.entry(stash.reactionId)
      val heldMs = nowMs - (stash.firstVoicedMs ?: stash.startedMs)
      // No reaction by its own form: the app decides it, and its voice waits at most APP_CAP_MS from its first voice.
      val form = entry?.let { LineForm(it.signals.text, it.signals.family) }
      val appDecides = form == null || (!form.reacts && !form.echo)
      val decision = entry?.decision ?: ReactionSignals.Decision.TURN
      val play: Boolean = when (resolutions[stash.reactionId]) {
        Resolution.REACTION -> false
        Resolution.TURN -> true
        null -> when (decision) {
          ReactionSignals.Decision.REACTION -> false
          ReactionSignals.Decision.TURN, ReactionSignals.Decision.EMBEDDED -> true
          ReactionSignals.Decision.CANDIDATE -> if (heldMs >= APP_CAP_MS) true else continue
          ReactionSignals.Decision.PENDING ->
            if ((appDecides && heldMs >= APP_CAP_MS) || nowMs - stash.startedMs > MAX_HOLD_MS) true else continue
        }
      }
      stashes.remove(target)
      if (play) {
        lastPlayedVoicedMs[target] = nowMs
        releases.add(Release(target, stash.reactionId, stash.chunks.toList()))
        book.setVoice(stash.reactionId, ReactionBook.Voice.RELEASED, heldMs)
      } else {
        reactionDroppedMs[target] = (reactionDroppedMs[target] ?: 0.0) + stash.chunks.sumOf { it.pcm.size } * 1000.0 / LiveProtocol.OUTPUT_SAMPLE_RATE
        book.setVoice(stash.reactionId, ReactionBook.Voice.DROPPED, heldMs)
      }
    }
    return releases
  }

  companion object {
    const val UNUSABLE_HOLD_MS = 1500.0
    const val BUSY_MS = 700.0
    const val MAX_HOLD_MS = 3500.0
    const val LATE_REACTION_MS = 4000.0
    const val LONG_REPEAT_UNITS = 5
    const val MAX_REACTION_AUDIO_MS = 1500.0
    /** The same 1.2 s the app holds the line's text (REACTION_HOLD_MS in src/app/liveFeed.ts). */
    const val APP_CAP_MS = 1200.0
    const val KEPT_RESOLUTIONS = 256
  }
}
