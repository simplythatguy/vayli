// Checks the Android engine's UtteranceTracker on the late translation of results/simulator-2026-12-07T15-07-45-552Z.json
// (run 1), the same replay as tests/swift/main.swift: a late translation is placed on the line it translates, never on
// a newer one; and the two cases timing alone cannot tell apart (council round 4): a stalled connection (case A) and a
// skipped line (case B). Then every constructed conversation of tests/fixtures/conversations.tsv (council round 5, A-1;
// written by tests/conversations.ts, replayed the same way by tests/swift/Conversations.swift): every line outside the
// event's touched lines ends with exactly its own translation, and no line shows another line's.
// Run: sh Modules/LiveInterpreter/tests/kotlin/run.sh
import com.margelo.nitro.app.liveinterpreter.core.UtteranceTracker

sealed class Step {
  data class Start(val name: String) : Step()
  object End : Step()
  data class Source(val session: String, val text: String, val connection: Int) : Step()
  data class Translation(val session: String, val text: String, val connection: Int) : Step()
}

fun main(args: Array<String>) {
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
  check(placedOnTime.isNotEmpty() && placedOnTime.all { it.first == skipped.second["U5"] }, "a skipped line does not capture the newer line's translation; its question mark places it (${placedOnTime.map { it.first }})")
  // The Chinese session's decision passes only the lines it owes: U4 keeps the English session's translation (council round 6, Sol 1).
  check(skipped.first.utterance(skipped.second["U4"]!!)?.translation?.startsWith("Hello, tonight") == true && skipped.first.unplacedTranslations == 0,
    "the other session's line keeps its translation (${skipped.first.utterance(skipped.second["U4"]!!)?.translation}, ${skipped.first.unplacedTranslations} unplaced)")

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
  // Source placement (R6B-SOURCE), the recorded cases, as in tests/swift/main.swift. A step: (ms, kind, a, b): kind
  // "start" (a: name, b: speech start), "end" (b: speech end), "source" / "output" (a: session, b: text).
  fun placement(steps: List<List<Any>>): Pair<UtteranceTracker, Map<String, String>> {
    val tracker = UtteranceTracker("p")
    val ids = HashMap<String, String>()
    var clock = (steps.first()[0] as Number).toDouble() - 100
    for (step in steps) {
      val at = (step[0] as Number).toDouble()
      while (clock + 100 <= at) { clock += 100; tracker.tick(clock) }
      when (step[1]) {
        "start" -> { val ms = (step[3] as Number).toDouble(); ids[step[2] as String] = tracker.speechStarted(ms, ms + 40, (ms * 16).toLong()).id }
        "end" -> { val ms = (step[3] as Number).toDouble(); tracker.speechEnded(ms, (ms * 16).toLong()) }
        "source" -> { val text = step[3] as String; tracker.source(text, if (com.margelo.nitro.app.liveinterpreter.core.SpokenLanguage.family(text) == "zh") "zh-Hans" else "en", step[2] as String, at) }
        else -> tracker.translation(step[3] as String, step[2] as String, step[2] as String, at)
      }
    }
    repeat(100) { clock += 100; tracker.tick(clock) }
    return Pair(tracker, ids)
  }
  fun said(result: Pair<UtteranceTracker, Map<String, String>>, line: String, session: String = "en") =
    result.second[line]?.let { result.first.utterance(it)?.sourceBySession?.get(session) } ?: ""
  fun shown(result: Pair<UtteranceTracker, Map<String, String>>, line: String) = result.second[line]?.let { result.first.utterance(it)?.translation } ?: ""
  val money = placement(listOf(listOf(32310, "start", "Q", 32310), listOf(33455, "source", "en", "多少"), listOf(33480, "end", "", 33170),
    listOf(33790, "start", "A", 33790), listOf(34437, "source", "en", "钱? The"), listOf(35452, "source", "en", " ticket was only"), listOf(36260, "end", "", 35660)))
  check(said(money, "Q") == "多少钱?" && said(money, "A") == " The ticket was only", "a piece split at its sentence end: ${said(money, "Q")} | ${said(money, "A")}")
  val she = placement(listOf(listOf(24660, "start", "W", 24660), listOf(25680, "end", "", 25080), listOf(25700, "start", "S", 25700),
    listOf(26413, "source", "zh-Hans", " She"), listOf(26474, "source", "en", " Chị à, chị"), listOf(26954, "output", "zh-Hans", "她"),
    listOf(27456, "source", "en", " is staying with us for"), listOf(27471, "source", "zh-Hans", " is staying with us for"),
    listOf(27952, "output", "zh-Hans", "要和我们"), listOf(28300, "end", "", 27600)))
  check(said(she, "S", "zh-Hans") == " She is staying with us for" && said(she, "W", "zh-Hans").isEmpty(), "a held first word goes with the piece that continues it")
  check(said(she, "W") == " Chị à, chị" && said(she, "S") == " is staying with us for", "a held mishearing goes to the line in its language")
  check(shown(she, "S") == "她要和我们", "the translation that waited for its source is on that line (${shown(she, "S")})")
  val whenever = placement(listOf(listOf(9790, "start", "W", 9790), listOf(10770, "end", "", 10170), listOf(10780, "start", "C", 10780),
    listOf(11470, "source", "zh-Hans", " When?"), listOf(11471, "source", "en", " When?"), listOf(11955, "output", "zh-Hans", "什么时候？"),
    listOf(12475, "source", "zh-Hans", "这个星期六"), listOf(12476, "source", "en", "这个星期六"), listOf(14310, "end", "", 13710)))
  check(said(whenever, "W") == " When?" && said(whenever, "C") == "这个星期六" && shown(whenever, "W") == "什么时候？", "a held piece goes to the older line when the newer one is in another language")
  val one = placement(listOf(listOf(860, "start", "L", 860), listOf(4417, "source", "en", " washing machine."), listOf(4480, "end", "", 3880),
    listOf(4600, "start", "R", 4600), listOf(5420, "end", "", 4820), listOf(5450, "start", "N", 5450), listOf(5475, "source", "en", " One,"),
    listOf(6449, "source", "en", " he says"), listOf(8460, "end", "", 7860)))
  check(said(one, "R") == " One," && said(one, "N") == " he says", "a short line holds no more words than its speech allows")
  val can = placement(listOf(listOf(1000, "start", "A", 1000), listOf(2050, "end", "", 1450), listOf(2450, "start", "B", 2450),
    listOf(3100, "source", "en", " Can"), listOf(4100, "source", "en", " Please we should"), listOf(4850, "end", "", 4250)))
  check(said(can, "A") == " Can" && said(can, "B") == " Please we should", "a held piece followed by a new sentence stays with the older line")
  val lateReadBack = placement(listOf(listOf(6330, "start", "Z", 6330), listOf(7516, "source", "zh-Hans", "他说明天上午50点一定会来。"), listOf(9740, "end", "", 9140),
    listOf(9860, "start", "E", 9860), listOf(10797, "output", "zh-Hans", "他说明天"), listOf(11040, "end", "", 10440),
    listOf(11396, "source", "zh-Hans", " No way."), listOf(14116, "output", "zh-Hans", "不可能。")))
  check(shown(lateReadBack, "E") == "不可能。", "a late read-back of a long line is not a translation (${shown(lateReadBack, "E")})")
  val ticket = placement(listOf(listOf(30000, "start", "T", 30000), listOf(31200, "source", "en", " The ticket was only $20."), listOf(32600, "end", "", 32000),
    listOf(33000, "output", "en", " The ticket was only"), listOf(34000, "output", "en", " $20."), listOf(35500, "start", "K", 35500),
    listOf(36700, "source", "en", " She is staying with us for two nights."), listOf(38000, "end", "", 37500), listOf(38500, "output", "en", " She's staying with us for two nights.")))
  check(ticket.first.utterances.all { it.translation.isEmpty() }, "a letterless piece continues a read-back, and a contraction says back the same words")
  // The constructed conversations.
  class Conversation(val name: String, val touched: Set<Int>, val skipped: Set<Int>) {
    val lines = ArrayList<String>()
    val steps = ArrayList<List<String>>()
  }
  val conversations = ArrayList<Conversation>()
  fun numbers(cell: String) = cell.split(',').mapNotNull { it.toIntOrNull() }.toSet()
  java.io.File(args[0]).readLines().filter { it.isNotEmpty() }.forEach { row ->
    val cells = row.split('\t')
    when (cells[0]) {
      "conversation" -> conversations.add(Conversation(cells[1], numbers(cells[2]), numbers(cells[3])))
      "line" -> conversations.last().lines.add(cells[2])
      else -> conversations.last().steps.add(cells.drop(1))
    }
  }
  check(conversations.size >= 36 || args.size > 1, "conversations loaded (${conversations.size})")
  for (conversation in conversations) {
    val tracker = UtteranceTracker("c")
    val ids = HashMap<Int, String>()
    var clock = -100.0
    fun tickUntil(at: Double) { while (clock + 100 <= at) { clock += 100; tracker.tick(clock) } }
    for (step in conversation.steps) {
      val at = step[0].toDouble()
      val session = step[2]
      val connection = step[4].toInt()
      tickUntil(at)
      when (step[1]) {
        "start" -> ids[step[5].toInt()] = tracker.speechStarted(at, at + 40, (at * 16).toLong()).id
        "end" -> tracker.speechEnded(at, (at * 16).toLong())
        "source" -> tracker.source(step[6], step[3], session, at, connection)
        else -> tracker.translation(step[6], session, session, at, connection)
      }
    }
    tickUntil(clock + 60_000)
    val failed = conversation.lines.indices.filter { index ->
      val own = if (index in conversation.skipped) "" else conversation.lines[index]
      val shown = ids[index]?.let { tracker.utterance(it)?.translation } ?: ""
      if (index in conversation.touched) !(shown.isEmpty() || (own.isNotEmpty() && own.contains(shown))) else shown != own
    }
    check(failed.isEmpty(), "${conversation.name}: lines ${failed.map { it + 1 }} (${failed.map { ids[it]?.let { id -> tracker.utterance(id)?.translation } }})")
  }
  // Two source pieces held between the same two lines are both kept, in order, each decided by its own arrival (council
  // round 7, Sol: the second used to replace the first; main.swift).
  run {
    val tracker = UtteranceTracker("h")
    val older = tracker.speechStarted(0.0, 40.0, 0)
    tracker.speechEnded(1000.0, 16000)
    val newer = tracker.speechStarted(1500.0, 1540.0, 24000)
    check(tracker.source(" Hello.", "en", "en", 2200.0).isEmpty() && tracker.source(" Please", "en", "en", 2600.0).isEmpty(), "both pieces are held")
    var firstDecidedMs: Double? = null
    var at = 2700.0
    while (at <= 4200.0) { if (tracker.tick(at).isNotEmpty() && firstDecidedMs == null) firstDecidedMs = at; at += 100.0 }
    check(firstDecidedMs == 3700.0, "the first is decided 1.5 s after its own arrival ($firstDecidedMs)")
    val shown = (older.sourceBySession["en"] ?: "") + "|" + (newer.sourceBySession["en"] ?: "")
    check(shown.contains("Hello.") && shown.contains("Please") && shown.indexOf("Hello.") < shown.indexOf("Please"), "no held piece lost, order kept ($shown)")
  }
  // Council round 8 (main.swift): a reply in the same words is held with its voice heard while its line is still said, shown
  // at its sentence end when nothing else can own it; a line never translated does not cost the next line its text.
  run {
    // Members are qualified with `this`: a local of main with the same name would shadow a member.
    class Run(val subject: UtteranceTracker) {
      var clock = 0.0
      val voiced = ArrayList<Boolean>()
      var shownAt: Double? = null
      var watch: String? = null
      fun until(at: Double) {
        while (clock + 50 < at) {
          clock += 50
          this.subject.tick(clock)
          if (shownAt == null && watch?.let { this.subject.utterance(it)?.translation?.isNotEmpty() } == true) shownAt = clock
        }
      }
      fun line(start: Double, text: String, language: String, ms: Double, sourceAt: Double = start + 600): String {
        until(start)
        val id = this.subject.speechStarted(start, start + 40, (start * 16).toLong()).id
        until(sourceAt)
        for (session in listOf("en", "zh-Hans")) this.subject.source(text, language, session, sourceAt)
        until(start + ms)
        this.subject.speechEnded(start + ms, ((start + ms) * 16).toLong())
        return id
      }
      fun said(at: Double, text: String, session: String = "en") {
        until(at)
        this.subject.translation(text, session, session, at)
        if (session == "en") voiced += this.subject.lastTranslationUsable
        if (shownAt == null && watch?.let { this.subject.utterance(it)?.translation?.isNotEmpty() } == true) shownAt = at
      }
    }
    // Sol UX 1: " Good night." while 晚安，明天见，记得带上钥匙。 is still said, then the rest.
    val sol = Run(UtteranceTracker("r8a"))
    sol.line(0.0, "Good night.", "en", 800.0, sourceAt = 900.0)
    sol.said(2100.0, "晚安。", "zh-Hans")
    sol.until(1400.0)
    val solReply = sol.subject.speechStarted(1400.0, 1440.0, 22400).id
    sol.until(2000.0)
    for (session in listOf("en", "zh-Hans")) sol.subject.source("晚安，明天见，记得带上钥匙。", "zh", session, 2000.0)
    sol.said(3000.0, " Good night.")
    sol.said(4000.0, " See you tomorrow, remember your keys.")
    sol.until(5000.0)
    sol.subject.speechEnded(5000.0, 80000)
    sol.until(15000.0)
    val solText = sol.subject.utterance(solReply)?.translation
    check(sol.voiced == listOf(true, true) && solText == " Good night. See you tomorrow, remember your keys.", "a longer reply keeps its opening, voice and text (${sol.voiced} $solText)")
    // Opus 1: " Good night." 900 ms after 晚安。 began, its speech still open (it ends at 4,000 ms); then the next line.
    val fastAgain = Run(UtteranceTracker("r8b"))
    fastAgain.line(0.0, "Good night.", "en", 800.0, sourceAt = 900.0)
    fastAgain.said(2100.0, "晚安。", "zh-Hans")
    fastAgain.until(2600.0)
    val reply = fastAgain.subject.speechStarted(2600.0, 2640.0, 41600).id
    fastAgain.until(3200.0)
    for (session in listOf("en", "zh-Hans")) fastAgain.subject.source("晚安。", "zh", session, 3200.0)
    fastAgain.said(3500.0, " Good night.")
    fastAgain.until(4000.0)
    fastAgain.subject.speechEnded(4000.0, 64000)
    val next = fastAgain.line(9000.0, "垃圾我倒了。", "zh", 1200.0)
    fastAgain.said(11000.0, " I took out the trash.")
    fastAgain.until(30000.0)
    check(fastAgain.voiced.first() && fastAgain.subject.utterance(reply)?.translation == " Good night." &&
      fastAgain.subject.utterance(next)?.translation == " I took out the trash.", "a fast reply while its line is still said is heard and placed; the next line keeps its text")
    // Opus 3: 晚安。 ended, " Good night." 1.3 s after it began: shown at once.
    val timely = Run(UtteranceTracker("r8c"))
    timely.line(0.0, "Good night.", "en", 800.0, sourceAt = 900.0)
    timely.said(2100.0, "晚安。", "zh-Hans")
    timely.watch = timely.line(2600.0, "晚安。", "zh", 700.0)
    timely.said(3900.0, " Good night.")
    check(timely.shownAt == 3900.0, "a reply in the same words is shown at its sentence end (${timely.shownAt})")
    // Opus 2: 晚安。 never translated; a statement 15 s later and the line after it each get their own text.
    val skipped = Run(UtteranceTracker("r8d"))
    skipped.line(0.0, "Good night.", "en", 900.0)
    skipped.said(2000.0, "晚安。", "zh-Hans")
    val never = skipped.line(2600.0, "晚安。", "zh", 800.0)
    val statement = skipped.line(15000.0, "垃圾我倒了。", "zh", 1200.0)
    skipped.said(17000.0, " I took out the trash.")
    val after = skipped.line(19000.0, "你吃饭了吗？", "zh", 1200.0)
    skipped.said(21000.0, " Have you eaten?")
    skipped.until(80000.0)
    check(skipped.subject.utterance(never)?.translation == "" && skipped.subject.utterance(statement)?.translation == " I took out the trash." &&
      skipped.subject.utterance(after)?.translation == " Have you eaten?", "a line never translated does not cost the next line its text")
  }
  println("UtteranceTracker late translation and conversations (Kotlin): $passes passed, $failures failed")
  if (failures > 0) kotlin.system.exitProcess(1)
}
