// Checks the Android engine's FloorTracker voice boundary with the timelines FloorTracker.swift is tested on.
// Run: sh Modules/LiveInterpreter/tests/kotlin/run.sh
import com.margelo.nitro.app.liveinterpreter.core.FloorTracker
import com.margelo.nitro.app.liveinterpreter.core.ReactionBook
import com.margelo.nitro.app.liveinterpreter.core.ReactionSignals

fun main() {
  var failures = 0
  var passes = 0
  fun check(condition: Boolean, message: String) {
    if (condition) passes++ else { failures++; println("FAIL: $message") }
  }
  fun englishCase(lin: String?) = FloorTracker().apply {
    listOf(Triple("So the landlord called again,", 1000.0, "u1"), Triple(" and he says the heater", 2000.0, "u1"), Triple(" is fixed tomorrow.", 3000.0, "u1"),
      Triple(" Hundred percent.", 4000.0, "u2"), Triple(" Then we can cook again.", 4900.0, "u3")).forEach { (text, at, id) -> source("zh-Hans", text, at, id) }
    voice("u1", "s-owner"); voice("u2", lin); voice("u3", "s-owner")
  }
  val sure = englishCase("s-lin").signals(5000.0, 4950.0, 0.0)
  // No reaction by its own form: a candidate the app's core decides (FloorTracker.swift).
  check(sure.size == 1 && sure[0].text == "Hundred percent." && sure[0].decision == ReactionSignals.Decision.CANDIDATE && sure[0].holderFamily == "en", "roommate's English reaction in the owner's English is a candidate ($sure)")
  val unsure = englishCase(null)
  check(unsure.signals(5000.0, 4950.0, 0.0).isEmpty() && unsure.runsBySession["zh-Hans"]?.size == 1, "unsure voice: no boundary")
  val late = FloorTracker()
  listOf(Triple("我跟你说,", 1000.0, "v1"), Triple("房东今天又没来。", 2000.0, "v1"), Triple("对对对。", 3000.0, "v2")).forEach { (text, at, id) -> late.source("en", text, at, id) }
  late.voice("v1", "s-lin")
  check(late.signals(3100.0, 3050.0, 0.0).isEmpty(), "before the voice is known: one run")
  late.voice("v2", "s-owner")
  check(late.signals(3150.0, 3050.0, 0.0).firstOrNull()?.decision == ReactionSignals.Decision.PENDING, "owner's 对对对 pending once known")
  late.source("en", "他说明天来。", 3900.0, "v3")
  late.voice("v3", "s-lin")
  check(late.signals(4000.0, 3950.0, 0.0).singleOrNull()?.decision == ReactionSignals.Decision.REACTION, "Lin went on: reaction")
  val mid = FloorTracker()
  listOf(Triple("I think we should", 1000.0, "w1"), Triple(" Yeah.", 2000.0, "w2"), Triple(" call him tomorrow.", 2800.0, "w3")).forEach { (text, at, id) -> mid.source("zh-Hans", text, at, id) }
  mid.voice("w1", "a"); mid.voice("w2", "b"); mid.voice("w3", "a")
  check(mid.signals(2900.0, 2850.0, 0.0).firstOrNull()?.decision == ReactionSignals.Decision.REACTION, "another voice mid-clause: not embedded")
  val book = ReactionBook("t")
  book.update(englishCase("s-lin").signals(4100.0, 4050.0, 0.0), 4100.0)
  check(book.entries.size == 1 && book.pending("zh") == null, "the voice translating the holder is not held")
  println("FloorTracker voice (Kotlin): $passes passed, $failures failed")
  if (failures > 0) kotlin.system.exitProcess(1)
}
