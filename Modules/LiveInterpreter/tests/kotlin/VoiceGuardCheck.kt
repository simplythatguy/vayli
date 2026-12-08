// Checks the Android engine's VoiceGuard on the same timelines as VoiceGuard.swift ("VoiceGuard with candidates"): a
// candidate's voice waits for the app's answer (dropped on reaction, played on turn, played at the 1.2 s cap).
// Run: sh Modules/LiveInterpreter/tests/kotlin/run.sh
import com.margelo.nitro.app.liveinterpreter.core.ReactionBook
import com.margelo.nitro.app.liveinterpreter.core.ReactionSignals
import com.margelo.nitro.app.liveinterpreter.core.VoiceGuard

fun main() {
  var failures = 0
  var passes = 0
  fun check(condition: Boolean, message: String) {
    if (condition) passes++ else { failures++; println("FAIL: $message") }
  }
  val voice = ShortArray(6000) { 3000 }
  /** The holder speaks Chinese; `line` is said in English in her pause; its voice (ZH) arrives at `voiceAt`. */
  fun scene(line: String, voiceAt: Double? = 2200.0, resumes: Boolean = true): Pair<VoiceGuard, VoiceGuard.Action?> {
    val guard = VoiceGuard(prefix = "v")
    guard.input("en", "我们明天去超市，", 1000.0, "u1")
    guard.input("en", " $line", 2000.0, "u1")
    guard.update(2100.0, 2050.0, 0.0)
    val action = if (voiceAt != null && voiceAt < 3000) guard.audio("zh-Hans", voice, true, voiceAt) else null
    if (resumes) guard.input("en", "然后做饭。", 3000.0, "u1")
    return Pair(guard, action)
  }
  fun released(guard: VoiceGuard, nowMs: Double, lastSpeechMs: Double = nowMs - 50) =
    guard.update(nowMs, lastSpeechMs, 0.0).sumOf { it.chunks.size }

  val (silent, heldSilent) = scene("her phone died")
  check(heldSilent == VoiceGuard.Action.HOLD && released(silent, 3100.0) == 0 &&
    silent.book.entries[0].decision == ReactionSignals.Decision.CANDIDATE && silent.book.entries[0].voice == ReactionBook.Voice.HELD,
    "her phone died: a candidate, its voice still held once the speaker went on")
  check(released(silent, 3300.0) == 0, "still held 1.1 s after its first voice")
  check(released(silent, 3400.0) == 1 && silent.book.entries[0].heldMs == 1200.0, "played when the cap passes with no answer")

  val (dropped, _) = scene("hundred percent")
  released(dropped, 3100.0)
  dropped.resolve(dropped.book.entries[0].id, VoiceGuard.Resolution.REACTION)
  check(released(dropped, 3200.0) == 0 && dropped.book.entries[0].voice == ReactionBook.Voice.DROPPED && dropped.reactionDroppedMs["zh-Hans"] == 250.0,
    "hundred percent: the app says reaction, its voice is dropped")

  val (played, _) = scene("her phone died")
  released(played, 3100.0)
  played.resolve(played.book.entries[0].id, VoiceGuard.Resolution.TURN)
  check(released(played, 3150.0) == 1 && played.book.entries[0].heldMs == 950.0, "the app says turn: played at once")
  played.resolve(played.book.entries[0].id, VoiceGuard.Resolution.REACTION)
  check(played.book.entries[0].voice == ReactionBook.Voice.RELEASED, "a later answer changes nothing")

  val (early, _) = scene("her phone died", resumes = false)
  early.resolve(early.book.entries[0].id, VoiceGuard.Resolution.TURN)
  check(released(early, 2300.0) == 1, "the app's turn while the engine still waits: played at once")

  val (undecided, _) = scene("her phone died", resumes = false)
  check(released(undecided, 3300.0, 3290.0) == 0 && undecided.book.entries[0].decision == ReactionSignals.Decision.PENDING, "pending: held")
  check(released(undecided, 3400.0, 3390.0) == 1, "pending past the cap from its first voice: played")

  val (late, noVoice) = scene("her phone died", voiceAt = null)
  released(late, 3100.0)
  check(noVoice == null && late.book.entries[0].decision == ReactionSignals.Decision.CANDIDATE, "candidate before any voice")
  check(late.audio("zh-Hans", voice, true, 3300.0) == VoiceGuard.Action.HOLD, "its late voice waits for the app")
  late.resolve(late.book.entries[0].id, VoiceGuard.Resolution.TURN)
  check(released(late, 3400.0) == 1, "and plays once the app says turn")
  val (lateDrop, _) = scene("hundred percent", voiceAt = null)
  released(lateDrop, 3100.0)
  lateDrop.resolve(lateDrop.book.entries[0].id, VoiceGuard.Resolution.REACTION)
  check(lateDrop.audio("zh-Hans", voice, true, 3300.0) == VoiceGuard.Action.DROP, "a late voice of a run the app called a reaction is dropped")
  // Reaction -> turn upgrade (council round 4, U1): the run's later audio plays and the late-burst drop ends; audio
  // already dropped stays dropped; a reaction after a turn changes nothing.
  val (grew, _) = scene("hundred percent", voiceAt = null)
  released(grew, 3100.0)
  grew.resolve(grew.book.entries[0].id, VoiceGuard.Resolution.REACTION)
  check(grew.audio("zh-Hans", voice, true, 3300.0) == VoiceGuard.Action.DROP, "the reaction's late voice is dropped")
  grew.resolve(grew.book.entries[0].id, VoiceGuard.Resolution.TURN)
  check(grew.audio("zh-Hans", voice, true, 3400.0) == VoiceGuard.Action.PLAY, "after the upgrade to a turn, the run's voice plays")
  check((grew.reactionDroppedMs["zh-Hans"] ?: 0.0) == 250.0, "audio dropped before the upgrade stays dropped")
  val (stays, _) = scene("her phone died", voiceAt = null)
  released(stays, 3100.0)
  stays.resolve(stays.book.entries[0].id, VoiceGuard.Resolution.TURN)
  stays.resolve(stays.book.entries[0].id, VoiceGuard.Resolution.REACTION)
  check(stays.audio("zh-Hans", voice, true, 3300.0) == VoiceGuard.Action.PLAY, "a reaction after a turn changes nothing")
  val (lateTurn, _) = scene("her phone died", voiceAt = null)
  released(lateTurn, 3100.0)
  lateTurn.resolve(lateTurn.book.entries[0].id, VoiceGuard.Resolution.TURN)
  check(lateTurn.audio("zh-Hans", voice, true, 3300.0) == VoiceGuard.Action.PLAY, "a late voice of a run the app called a turn plays at once")

  val (yeah, heldYeah) = scene("yeah")
  check(heldYeah == VoiceGuard.Action.HOLD && released(yeah, 3100.0) == 0 && yeah.book.entries[0].decision == ReactionSignals.Decision.REACTION &&
    yeah.book.entries[0].voice == ReactionBook.Voice.DROPPED, "yeah: a reaction by form, its voice dropped")
  val (what, heldWhat) = scene("what time?")
  check(heldWhat == VoiceGuard.Action.PLAY && what.book.entries[0].decision == ReactionSignals.Decision.TURN, "what time?: a turn by form, never held")

  println("VoiceGuard (Kotlin): $passes passed, $failures failed")
  if (failures > 0) kotlin.system.exitProcess(1)
}
