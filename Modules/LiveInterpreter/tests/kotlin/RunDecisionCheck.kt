// Checks the Android engine's FloorTracker and LineForm.reacts against the learning core's decisions on every line of
// Modules/LiveInterpreter/tests/fixtures/run-decisions.jsonl (written from the core by run-decisions.test.ts; the same
// rows tests/swift/main.swift checks). Run: sh Modules/LiveInterpreter/tests/kotlin/run.sh
import com.margelo.nitro.app.liveinterpreter.core.FloorTracker
import com.margelo.nitro.app.liveinterpreter.core.LineForm
import com.margelo.nitro.app.liveinterpreter.core.ReactionSignals
import java.io.File

fun main(args: Array<String>) {
  val row = Regex("\\{\"text\":\"((?:[^\"\\\\]|\\\\.)*)\",\"language\":\"(en|zh)\",\"reacts\":(true|false),\"echo\":(true|false),\"turn\":(true|false),\"resumed\":(true|false),\"offline\":\"(\\w+)\",\"checked\":\"(\\w+)\"\\}")
  val lines = File(args[0]).readLines().filter { it.isNotBlank() }
  val differ = ArrayList<String>()
  var unseen = 0
  var parsed = 0
  for (line in lines) {
    val m = row.matchEntire(line) ?: continue
    parsed++
    val text = m.groupValues[1].replace("\\\"", "\"").replace("\\\\", "\\")
    val language = m.groupValues[2]
    val resumed = m.groupValues[6] == "true"
    val expected = if (m.groupValues[7] == "ack") "reaction" else if (m.groupValues[8] == "ack") "candidate" else "turn"
    if (LineForm(text, language).reacts.toString() != m.groupValues[3]) differ.add("$text: reacts core ${m.groupValues[3]}")
    val floor = FloorTracker()
    val holder = if (language == "zh") Pair("We're going to the market tomorrow,", " and then we cook.") else Pair("我们明天去超市，", "然后做饭。")
    floor.source("en", holder.first, 1000.0, "u1")
    floor.source("en", text, 2000.0, "u1")
    if (resumed) floor.source("en", holder.second, 3000.0, "u1")
    val signals = floor.signals(if (resumed) 3100.0 else 3600.0, 0.0, 0.0).filter { it.family == language }
    if (signals.size != 1) { unseen++; continue }
    val got = when (signals[0].decision) {
      ReactionSignals.Decision.REACTION -> "reaction"
      ReactionSignals.Decision.CANDIDATE -> "candidate"
      ReactionSignals.Decision.TURN -> "turn"
      ReactionSignals.Decision.PENDING -> "pending"
      ReactionSignals.Decision.EMBEDDED -> "embedded"
    }
    if (got != expected) differ.add("$text (${if (resumed) "went on" else "stopped"}): core $expected, engine $got")
  }
  println("Run decisions (Kotlin): ${parsed - unseen - differ.size} of ${parsed - unseen} rows as the core decides them ($unseen not one run of their script)")
  for (line in differ.take(10)) println("  differs: $line")
  if (parsed != lines.size || parsed < 1000 || unseen > 20 || differ.isNotEmpty()) kotlin.system.exitProcess(1)
}
