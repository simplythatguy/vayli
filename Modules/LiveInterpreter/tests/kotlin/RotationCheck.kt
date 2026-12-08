// Checks the Android engine's RotationRepeat and RotationPlan.owesOutput with the pieces RotationRepeat.swift is
// tested on (two recorded deadline rotations). Run: sh Modules/LiveInterpreter/tests/kotlin/run.sh
import com.margelo.nitro.app.liveinterpreter.core.RotationPlan
import com.margelo.nitro.app.liveinterpreter.core.RotationRepeat
import com.margelo.nitro.app.liveinterpreter.core.ServerEvent

fun main() {
  var failures = 0
  var passes = 0
  fun check(condition: Boolean, message: String) {
    if (condition) passes++ else { failures++; println("FAIL: $message") }
  }
  val voiced = ServerEvent.Audio(ShortArray(6000) { 8000 })
  fun out(text: String) = ServerEvent.Transcript(ServerEvent.TranscriptKind.OUTPUT, text, "en")

  val probe = RotationRepeat(15_962.0, listOf(" the kitchen and", " living room because"))
  listOf(" the floor is really", " dirty.", " After I finish", " cleaning,").forEach(probe::oldSaid)
  val kept = ArrayList<String>()
  var audioKept = 0
  listOf("the kitchen and", " living room,", " because we can walk", " to the market", " next to the train").forEachIndexed { index, piece ->
    if (probe.deliver(out(piece), 21_011.0 + index)) kept.add(piece)
    if (probe.deliver(voiced, 21_011.0 + index)) audioKept++
  }
  check(kept == listOf(" because we can walk", " to the market", " next to the train"), "probe: repeated start dropped ($kept)")
  check(audioKept == 3 && probe.droppedPieces == 2 && probe.state == RotationRepeat.State.DONE, "audio after a repeat dropped ($audioKept)")

  val sim = RotationRepeat(45_400.0, listOf(" In the afternoon, my colleague is coming over. So,", " please don't leave your shoes in the hallway.", " On Sunday,", " I'll probably sleep in, and then maybe we can watch a movie together in the evening."))
  // Reworded and reordered: not clearly the same words in the same order, so it is heard again.
  check(listOf("colleague... on Sunday, I'll probably sleep in, and", " in the evening, maybe", " we can watch a", " movie together.").all { sim.deliver(out(it), 51_435.0) } && sim.state == RotationRepeat.State.DONE, "simulator: reworded repeat delivered")
  check(sim.deliver(out("Hello,"), 61_253.0), "next line delivered")
  val quiet = RotationRepeat(0.0, emptyList())
  check(quiet.deliver(voiced, 10.0) && quiet.deliver(out("After cleaning,"), 20.0), "quiet rotation untouched")
  check(RotationRepeat(0.0, listOf("we can watch a movie")).deliver(out("we can watch a movie"), 10_001.0), "after the window everything passes")
  val zh = RotationRepeat(0.0, listOf("我今天早上买了牛奶和鸡蛋。"))
  check(!zh.deliver(ServerEvent.Transcript(ServerEvent.TranscriptKind.OUTPUT, "牛奶和鸡蛋。", "zh"), 1.0) &&
    zh.deliver(ServerEvent.Transcript(ServerEvent.TranscriptKind.OUTPUT, "你想吃什么？", "zh"), 2.0), "Chinese repeat dropped, new line kept")
  check(RotationRepeat.units("I'll  sleep—in, 明天") == listOf("i'll", "sleep", "in", "明", "天"), "units (${RotationRepeat.units("I'll  sleep—in, 明天")})")

  // Same words in a new order, Chinese made of characters already said, a one-word answer: delivered with audio.
  val chunk = ServerEvent.Audio(ShortArray(6000) { 8000 })
  val swapped = RotationRepeat(0.0, listOf("We can eat after we clean."))
  check(swapped.deliver(out("We can clean after we eat."), 1.0) && swapped.deliver(chunk, 2.0), "same words, new order: delivered")
  val split = RotationRepeat(0.0, listOf("We can eat after we clean."))
  check(split.deliver(out("We can"), 1.0) && split.deliver(out(" clean after we eat."), 2.0) && split.state == RotationRepeat.State.DONE, "two short words then a new order: delivered")
  val zhNew = RotationRepeat(0.0, listOf("我们先吃饭，然后再打扫厨房。"))
  check(zhNew.deliver(ServerEvent.Transcript(ServerEvent.TranscriptKind.OUTPUT, "然后我们再吃饭。", "zh"), 1.0) && zhNew.deliver(chunk, 2.0), "Chinese of characters already said, new order: delivered")
  val yes = RotationRepeat(0.0, listOf("Yes."))
  check(yes.deliver(out("Yes."), 1.0) && yes.deliver(chunk, 2.0), "a one-word answer is delivered")
  val ahead = RotationRepeat(0.0, listOf(" the kitchen and", " living room because", " the floor is really dirty."))
  check(!ahead.deliver(out("the kitchen and"), 1.0), "repeated piece dropped")
  val afterRepeat = (0 until 5).map { ahead.deliver(chunk, 2.0) }
  check(afterRepeat == listOf(false, false, false, true, true), "only the matched piece's audio is dropped ($afterRepeat)")
  check(ahead.deliver(out(" because we can walk"), 3.0) && ahead.state == RotationRepeat.State.DONE, "new piece ends the filter")
  val early = RotationRepeat(0.0, listOf(" the kitchen and", " living room because"))
  check(early.deliver(chunk, 1.0) && early.deliver(chunk, 1.0) && !early.deliver(out("the kitchen and"), 2.0), "audio before text passes; its text is a repeat")
  check(!early.deliver(chunk, 3.0) && early.deliver(chunk, 3.0), "audio already played counts against the piece")
  val quietGap = RotationRepeat(0.0, listOf(" the kitchen and"))
  check(!quietGap.deliver(out("the kitchen and"), 1.0) && quietGap.deliver(ServerEvent.Audio(ShortArray(6000)), 2.0), "silence is never dropped")
  val bounded = RotationRepeat(0.0, listOf(" we can eat after") + (0 until RotationRepeat.MAX_TAIL_UNITS).map { " w$it" })
  check(bounded.deliver(out("we can eat after"), 1.0), "words older than the bounded tail are not a repeat")

  fun input(text: String) = ServerEvent.Transcript(ServerEvent.TranscriptKind.INPUT, text, "")
  check(RotationPlan.owesOutput(out(" cleaning,"), "en"), "output owed")
  check(RotationPlan.owesOutput(input("打扫完以后，"), "en"), "Chinese heard by the English session is owed")
  check(!RotationPlan.owesOutput(input(" want to clean the kitchen"), "en"), "English heard by the English session owes nothing")
  check(RotationPlan.owesOutput(input("cái nhỉ"), "en"), "a mishearing may still be translated")
  check(!RotationPlan.owesOutput(ServerEvent.Audio(ShortArray(6000)), "en") && RotationPlan.owesOutput(voiced, "en"), "silent chunks owe nothing")
  println("Rotation (Kotlin): $passes passed, $failures failed")
  if (failures > 0) kotlin.system.exitProcess(1)
}
