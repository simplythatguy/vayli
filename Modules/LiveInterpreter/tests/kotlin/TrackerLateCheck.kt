// Checks the Android engine's UtteranceTracker on the late translation of results/simulator-2026-12-07T15-07-45-552Z.json
// (run 1), the same replay as tests/swift/main.swift: a late translation is placed on the line it translates, never on
// a newer one; and the two cases timing alone cannot tell apart (council round 4): a stalled connection (case A) and a
// skipped line (case B).
// Run: sh Modules/LiveInterpreter/tests/kotlin/run.sh
import com.margelo.nitro.app.liveinterpreter.core.UtteranceTracker

sealed class Step {
  data class Start(val name: String) : Step()
  object End : Step()
  data class Source(val session: String, val text: String, val connection: Int) : Step()
  data class Translation(val session: String, val text: String, val connection: Int) : Step()
}

fun main() {
  var failures = 0
  var passes = 0
  fun check(condition: Boolean, message: String) {
    if (condition) passes++ else { failures++; println("FAIL: $message") }
  }
  fun replay(steps: List<Pair<Double, Step>>): Triple<UtteranceTracker, Map<String, String>, List<Pair<String, String>>> {
    val tracker = UtteranceTracker("late")
    val ids = HashMap<String, String>()
    val placed = ArrayList<Pair<String, String>>()
    var clock = steps.minOf { it.first }
    fun tick() { placed += tracker.tick(clock).filter { !it.isSource }.map { Pair(it.utteranceId, it.text) } }
    for ((at, step) in steps.sortedBy { it.first }) {
      while (clock + 100 < at) { clock += 100; tick() }
      when (step) {
        is Step.Start -> ids[step.name] = tracker.speechStarted(at, at + 40, (at * 16).toLong()).id
        is Step.End -> tracker.speechEnded(at, (at * 16).toLong())
        is Step.Source -> tracker.source(step.text, if (step.session == "en") "en" else "zh-Hans", step.session, at, step.connection)
        is Step.Translation -> placed += tracker.translation(step.text, step.session, step.session, at, step.connection).filter { !it.isSource }.map { Pair(it.utteranceId, it.text) }
      }
    }
    repeat(120) { clock += 100; tick() }
    return Triple(tracker, ids, placed)
  }
  fun src(session: String, text: String) = Step.Source(session, text, 2)
  val before = listOf(300.0 to Step.Start("U1"), 1500.0 to Step.Source("en", "So, here is the plan.", 1), 1600.0 to Step.Source("zh-Hans", "So, here is the plan.", 1),
    2000.0 to Step.End, 2500.0 to Step.Translation("zh-Hans", "那么，这就是计划。", 1))
  val lines = listOf(
    55_100.0 to Step.Start("U3"), 56_300.0 to src("en", "Hey,"), 56_700.0 to src("zh-Hans", "Hey, did you"), 57_300.0 to src("en", " did you finish the"),
    58_300.0 to src("en", " groceries? I bought"), 58_800.0 to src("zh-Hans", " finish the groceries? I bought milk"),
    59_300.0 to src("en", " milk and eggs this morning."), 59_800.0 to src("zh-Hans", " and eggs this morning."), 60_500.0 to Step.End,
    60_800.0 to Step.Start("U4"), 62_000.0 to src("zh-Hans", "你好,今天晚上"), 62_100.0 to src("en", "你好,今天晚上我們"), 64_000.0 to src("zh-Hans", "我们一起做饭吧,你想吃什么?"), 66_000.0 to Step.End,
    67_100.0 to Step.Start("U5"), 68_300.0 to src("en", "Sure,"), 68_700.0 to src("zh-Hans", "Sure, I can"), 69_300.0 to src("en", " I can cook"),
    69_800.0 to src("zh-Hans", " cook tonight."), 70_300.0 to src("en", " tonight. How about noodles"),
    70_300.0 to Step.Translation("en", "Hello, tonight we're going to cook dinner together, what do you want to eat?", 2),
    70_800.0 to src("zh-Hans", " How about"), 72_300.0 to src("en", " with some vegetables?"), 73_000.0 to Step.End,
    73_500.0 to Step.Start("U6"), 75_000.0 to src("zh-Hans", "好啊,我下班以后去超市买菜。"), 77_000.0 to src("zh-Hans", "大概七点到家。"), 79_000.0 to Step.End,
    83_400.0 to Step.Translation("en", "Honey, I'll go to the supermarket after work to buy groceries and will be home around 7 o'clock.", 2),
  )
  val late = listOf(79_300.0 to "嘿，你", 80_800.0 to "买完", 82_100.0 to "菜了吗？我", 82_900.0 to "今天", 84_300.0 to "早上买了牛奶", 85_500.0 to "和鸡蛋。")
    .map { it.first to Step.Translation("zh-Hans", it.second, 2) }
  val (tracker, ids, placed) = replay(before + lines + late)
  val chinese = placed.filter { it.second.contains("嘿") }
  check(chinese.isNotEmpty() && chinese.all { it.first == ids["U3"] }, "late translation on the line it translates (${chinese.map { it.first }})")
  check(placed.none { it.first == ids["U5"] }, "nothing on the newer line")
  check(tracker.utterance(ids["U3"]!!)?.translation == "嘿，你买完菜了吗？我今天早上买了牛奶和鸡蛋。" && tracker.utterance(ids["U3"]!!)?.isTranslationFinal == true, "and it closes there")
  val onTime = listOf(69_200.0 to "当然，", 70_100.0 to "我今晚可以做饭。").map { it.first to Step.Translation("zh-Hans", it.second, 2) }
  val known = listOf(53_000.0 to Step.Start("U2"), 53_800.0 to src("zh-Hans", "Okay."), 54_000.0 to Step.End, 54_900.0 to Step.Translation("zh-Hans", "好的。", 2))
  val skipped = replay(before + known + lines.filter { it.first < 73_000.0 } + onTime)
  val placedOnTime = skipped.third.filter { it.second.contains("当然") }
  check(placedOnTime.all { it.first == skipped.second["U5"] } && skipped.first.unplacedTranslations == 1, "a skipped line does not capture the newer line's translation; undecided, it goes on no line (${placedOnTime.map { it.first }})")

  // Case A: a connection with a known lag stalls; U3's translation comes 9.9 s after U3 began, 4 s after U5 began.
  val stalledLines = listOf(
    55_100.0 to Step.Start("U3"), 56_700.0 to src("zh-Hans", "Hey, did you"), 58_800.0 to src("zh-Hans", " finish the groceries? I bought milk"),
    59_800.0 to src("zh-Hans", " and eggs this morning."), 60_000.0 to Step.End,
    61_000.0 to Step.Start("U5"), 62_600.0 to src("zh-Hans", "Sure, I can"), 63_800.0 to src("zh-Hans", " cook tonight."), 64_500.0 to Step.End,
  )
  val stalled = listOf(65_000.0 to "嘿，你", 66_000.0 to "买完", 67_000.0 to "菜了吗？我", 68_000.0 to "今天", 69_000.0 to "早上买了牛奶", 70_000.0 to "和鸡蛋。")
    .map { it.first to Step.Translation("zh-Hans", it.second, 2) }
  val caseA = replay(before + known + stalledLines + stalled)
  check(caseA.third.none { it.first == caseA.second["U5"] }, "case A: a stalled connection's late translation is not given to the newer line")
  check(caseA.first.utterance(caseA.second["U3"]!!)?.translation == "嘿，你买完菜了吗？我今天早上买了牛奶和鸡蛋。", "case A: its question mark places it on its own line")
  val bothAsk = stalledLines.map { if (it.second == src("zh-Hans", " cook tonight.")) it.first to src("zh-Hans", " cook tonight? Noodles?") else it }
  val caseA2 = replay(before + known + bothAsk + stalled)
  check(caseA2.third.none { it.first == caseA2.second["U5"] && it.second.contains("嘿") } && caseA2.first.unplacedTranslations >= 1, "case A, both lines ask: on no line, counted")
  // Case B: a fresh connection (no known lag) and the model skips U3; U5's translation arrives on time for U5.
  val skipLines = listOf(
    300.0 to Step.Start("U3"), 1500.0 to Step.Source("zh-Hans", "Okay, so let me think about it.", 1), 2500.0 to Step.End,
    5000.0 to Step.Start("U5"), 6200.0 to Step.Source("zh-Hans", "Do you want", 1), 7200.0 to Step.Source("zh-Hans", " noodles tonight?", 1), 7600.0 to Step.End,
  )
  val caseB = replay(skipLines + listOf(8300.0 to "你今晚", 9300.0 to "想吃面条吗？").map { it.first to Step.Translation("zh-Hans", it.second, 1) })
  check(caseB.third.none { it.first == caseB.second["U3"] }, "case B: a skipped line does not capture the next line's translation")
  check(caseB.first.utterance(caseB.second["U5"]!!)?.translation == "你今晚想吃面条吗？", "case B: it goes to its own line")
  val shortSkip = listOf(
    300.0 to Step.Start("U3"), 1300.0 to Step.Source("zh-Hans", "Okay.", 1), 1000.0 to Step.End,
    1800.0 to Step.Start("U5"), 3000.0 to Step.Source("zh-Hans", "Sure, I can cook", 1), 3900.0 to Step.Source("zh-Hans", " tonight.", 1), 4200.0 to Step.End,
    4400.0 to Step.Translation("zh-Hans", "当然，我今晚可以", 1), 5400.0 to Step.Translation("zh-Hans", "做饭。", 1),
  )
  val caseB2 = replay(shortSkip)
  check(caseB2.first.utterance(caseB2.second["U5"]!!)?.translation == "当然，我今晚可以做饭。" && caseB2.first.utterance(caseB2.second["U3"]!!)?.translation == "", "case B, short skipped line: its length rules it out")
  println("UtteranceTracker late translation (Kotlin): $passes passed, $failures failed")
  if (failures > 0) kotlin.system.exitProcess(1)
}
