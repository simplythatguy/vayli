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
  fun out(text: String, language: String = "en") = ServerEvent.Transcript(ServerEvent.TranscriptKind.OUTPUT, text, language)
  fun voice(ms: Int = 250) = ServerEvent.Audio(ShortArray(ms * 24) { 8000 })
  val silence = ServerEvent.Audio(ShortArray(6000))
  /** Feeds (label, event, received at) and returns the labels delivered, in order, after a final flush. */
  fun replay(filter: RotationRepeat<String>, events: List<Triple<String, ServerEvent, Double>>): List<String> {
    val kept = ArrayList<String>()
    for ((label, event, at) in events) kept += filter.deliver(event, label, at, at)
    return kept + filter.flush(Double.POSITIVE_INFINITY)
  }

  // Sol P1 (council round 4): old "I will wash the dishes.", fresh "I will wash the" + " clothes.".
  val fresh = RotationRepeat<String>(0.0, listOf("I will wash the dishes."))
  val freshKept = replay(fresh, listOf(Triple("t1", out("I will wash the"), 1.0), Triple("a1", voice(), 2.0), Triple("t2", out(" clothes."), 3.0), Triple("a2", voice(), 4.0)))
  check(freshKept == listOf("t1", "a1", "t2", "a2") && fresh.droppedPieces == 0, "a fresh piece matching the old words is delivered when what follows diverges ($freshKept)")
  // Probe 14-20-44, every held-back event seen at 21,011 ms.
  val probe = RotationRepeat<String>(15_962.0, listOf(" the kitchen and", " living room because"))
  listOf(" the floor is really", " dirty.", " After I finish", " cleaning,").forEach(probe::oldSaid)
  val probeKept = replay(probe, listOf(
    Triple("kitchen", out("the kitchen and"), 21_011.0), Triple("k1", voice(), 21_011.0), Triple("k2", voice(120), 21_011.0),
    Triple("living", out(" living room,"), 21_011.0), Triple("l1", voice(), 21_011.0),
    Triple("because", out(" because we can walk"), 21_011.0), Triple("b1", voice(), 21_011.0), Triple("market", out(" to the market"), 21_011.0),
  ))
  check(probeKept == listOf("l1", "because", "b1", "market") && probe.droppedText == "the kitchen and living room," && probe.state == RotationRepeat.State.DONE, "probe 14-20-44: five words said again are a replay ($probeKept)")
  // Probe 14-07-39 (drain): the old connection's last words.
  val drain = RotationRepeat<String>(14_328.0, listOf(" After I finish", " cleaning,"))
  val drainKept = replay(drain, listOf(
    Triple("after", out("After"), 19_356.0), Triple("a1", voice(240), 19_356.0), Triple("a2", voice(250), 19_356.0),
    Triple("finish", out(" I finish cleaning,"), 19_356.0), Triple("f1", voice(), 19_356.0), Triple("f2", voice(), 19_356.0), Triple("f3", voice(), 19_356.0), Triple("f4", voice(), 19_356.0),
    Triple("go", out(" I'll go to the market"), 19_356.0), Triple("g1", voice(), 19_356.0),
  ))
  check(drain.droppedText == "After I finish cleaning," && drainKept == listOf("f2", "f3", "f4", "go", "g1"), "a run that ends the old words is dropped; last 850 ms before the new piece kept ($drainKept)")
  val bounded = RotationRepeat<String>(0.0, listOf("we can watch a movie together"))
  check(bounded.deliver(out("we can watch"), "t", 100.0, 100.0).isEmpty() && bounded.deliver(voice(), "a", 300.0, 300.0).isEmpty(), "a possible repeat is held")
  check(bounded.deadlineMs == 100.0 + RotationRepeat.HOLD_MS && bounded.flush(1599.0).isEmpty() && bounded.flush(1600.0) == listOf("t", "a"), "and delivered after the hold")
  val swapped = RotationRepeat<String>(0.0, listOf("We can eat after we clean."))
  check(swapped.deliver(out("We can clean after we eat."), "t", 1.0, 1.0) == listOf("t") && swapped.deliver(voice(), "a", 2.0, 2.0) == listOf("a"), "same words, new order: delivered at once")
  check(replay(RotationRepeat(0.0, listOf("我们先吃饭，然后再打扫厨房。")), listOf(Triple("t", out("然后我们再吃饭。", "zh"), 1.0))) == listOf("t"), "Chinese of characters already said, new order: delivered")
  check(replay(RotationRepeat(0.0, listOf("我今天早上买了牛奶和鸡蛋。")), listOf(Triple("repeat", out("牛奶和鸡蛋。", "zh"), 1.0), Triple("new", out("你想吃什么？", "zh"), 2.0))) == listOf("new"), "Chinese repeat dropped, new line kept")
  check(replay(RotationRepeat(0.0, listOf("Yes.")), listOf(Triple("t", out("Yes."), 1.0), Triple("a", voice(), 2.0))) == listOf("t", "a"), "a one-word answer is delivered")
  val ahead = RotationRepeat<String>(0.0, listOf(" the kitchen and", " living room because"))
  check(ahead.deliver(silence, "silence", 1.0, 1.0) == listOf("silence") && ahead.deliver(voice(), "early", 1.0, 1.0).isEmpty() &&
    ahead.deliver(ServerEvent.Transcript(ServerEvent.TranscriptKind.INPUT, "我們可以", "zh"), "input", 1.0, 1.0) == listOf("input"), "voice before text waits; silence and input pass")
  check(replay(ahead, listOf(Triple("new", out("Hello,"), 2.0))) == listOf("early", "new"), "and plays before a new piece")
  check(replay(RotationRepeat(0.0, listOf(" the kitchen and", " living room because")), listOf(Triple("early", voice(), 1.0), Triple("kitchen", out("the kitchen and"), 2.0), Triple("living", out(" living room"), 3.0), Triple("new", out(" so we can eat"), 4.0))) == listOf("new"), "or is dropped with a repeated piece")
  val quiet = RotationRepeat<String>(0.0, emptyList())
  check(quiet.deliver(voiced, "a", 10.0, 10.0) == listOf("a") && quiet.deliver(out("After cleaning,"), "t", 20.0, 20.0) == listOf("t"), "quiet rotation untouched")
  val tailBounded = RotationRepeat<String>(0.0, listOf(" we can eat after") + (0 until RotationRepeat.MAX_TAIL_UNITS).map { " w$it" })
  check(tailBounded.deliver(out("we can eat after"), "t", 1.0, 1.0) == listOf("t"), "words older than the bounded tail are not a repeat")
  val late = RotationRepeat<String>(0.0, listOf("we can watch a movie"))
  check(late.deliver(out("we can watch"), "held", 9_000.0, 9_000.0).isEmpty() && late.deliver(out(" a movie"), "after", 10_001.0, 10_001.0) == listOf("held", "after"), "the window ends the filter and delivers what it held")
  check(RotationRepeat.units("I'll  sleep—in, 明天") == listOf("i'll", "sleep", "in", "明", "天"), "units (${RotationRepeat.units("I'll  sleep—in, 明天")})")
  // Sol, round 5 (a): every split of the same sentence, pieces together, 300 ms and 1000 ms apart (main.swift).
  fun splits(words: List<String>): List<List<String>> =
    if (words.size <= 1) listOf(words) else splits(words.drop(1)).flatMap { rest -> listOf(listOf(words[0]) + rest, listOf(words[0] + rest[0]) + rest.drop(1)) }
  fun hanPiece(piece: String) = piece.codePoints().anyMatch { com.margelo.nitro.app.liveinterpreter.core.ScriptRuns.isHan(it) }
  val splitFailures = ArrayList<String>()
  val chars = { text: String -> text.map { it.toString() } }
  for ((old, words, isRepeat) in listOf(
    Triple("I will wash the dishes.", listOf("I", " will", " wash", " the", " clothes."), false),
    Triple("我今天早上买了牛奶和鸡蛋。", chars("我今天早上买了面包。"), false),
    Triple("I will wash the dishes.", listOf("I", " will", " wash", " the", " dishes."), true),
    Triple("我今天早上买了牛奶和鸡蛋。", chars("我今天早上买了牛奶和鸡蛋。"), true),
  )) {
    for (pieces in splits(words)) for (gap in listOf(0.0, 300.0, 1000.0)) {
      val events = pieces.flatMapIndexed { index, piece ->
        val at = 100 + index * gap
        listOf(Triple(piece, out(piece, if (hanPiece(piece)) "zh" else "en") as ServerEvent, at), Triple("$piece~", voice() as ServerEvent, at + 10))
      }
      val texts = replay(RotationRepeat(0.0, listOf(old)), events).filter { !it.endsWith("~") }
      if (!isRepeat) {
        if (texts.joinToString("") != words.joinToString("")) splitFailures += "$pieces at $gap: $texts"
      } else if (gap == 0.0) {
        val strip = { text: String -> text.filter { it != '。' && it != '.' } }
        val heard = strip(texts.filter { label -> label.any { it.isLetter() } }.joinToString(""))
        val distinctive = pieces.dropLast(1).all { piece -> if (hanPiece(piece)) piece.count { it != '。' } >= 3 else piece.trim().split(" ").size >= 2 }
        if (!strip(words.joinToString("")).startsWith(heard) || (distinctive && heard.isNotEmpty())) splitFailures += "$pieces replay: $texts"
      }
    }
  }
  check(splitFailures.isEmpty(), "every split: fresh words whole, a replay in order (${splitFailures.take(3)})")
  // Sol, round 5 (b): the hold counts from the oldest held piece.
  val oldest = RotationRepeat<String>(0.0, listOf("I will wash the dishes."))
  check(oldest.deliver(out("I"), "i", 0.0, 0.0).isEmpty() && oldest.deliver(out(" will"), "will", 1000.0, 1000.0).isEmpty() &&
    oldest.deadlineMs == RotationRepeat.HOLD_MS && oldest.flush(RotationRepeat.HOLD_MS) == listOf("i", "will"), "the hold counts from the oldest held piece")
  // Council round 5, S-1: a short Chinese piece far from the end of the old words is not held; near the end it may be.
  check(RotationRepeat<String>(0.0, listOf("我们先吃饭，然后再打扫厨房，最后一起看电影。")).deliver(out("我们", "zh"), "fresh", 1.0, 1.0) == listOf("fresh"), "a two-character piece far from the end is delivered")
  check(RotationRepeat<String>(0.0, listOf("我们先吃饭，然后再打扫厨房，最后一起看电影。")).deliver(out("电影。", "zh"), "held", 1.0, 1.0).isEmpty(), "near the end it may start a run")

  fun input(text: String) = ServerEvent.Transcript(ServerEvent.TranscriptKind.INPUT, text, "")
  // Council round 6 (Sol 3) and round 7 (A-1): the replacement's own first input, not its words, tells new words from a
  // replay (main.swift).
  for (pieces in listOf(listOf("I will wash the dishes", " tomorrow."), listOf("I", " will", " wash", " the", " dishes", " tomorrow."), listOf("I will wash the dishes tomorrow."))) {
    val again = RotationRepeat<String>(0.0, listOf("I will wash the dishes tonight."))
    val events = listOf(Triple("i1", input("我明天") as ServerEvent, 1000.0), Triple("i2", input("洗碗。") as ServerEvent, 1900.0)) +
      pieces.flatMapIndexed { index, piece -> listOf(Triple(piece, out(piece) as ServerEvent, 2400.0 + index * 300), Triple("$piece~", voice() as ServerEvent, 2450.0 + index * 300)) }
    val kept = replay(again, events)
    check(kept == events.map { it.first } && again.droppedPieces == 0, "new words said again are heard whole ($pieces): $kept")
  }
  val paraphrase = replay(RotationRepeat(0.0, listOf(" I will wash the dishes tonight.")), listOf(Triple("in", input("碗明天再刷吧"), 3000.0), Triple("out1", out(" I will wash the dishes"), 4500.0), Triple("out2", out(" tomorrow."), 5500.0)))
  check(paraphrase == listOf("in", "out1", "out2"), "the reviewer's paraphrase is heard whole ($paraphrase)")
  // Council round 8 (Sol Accuracy 1): output 300 ms before its input waits the grace with its voice and is heard whole.
  val lateFilter = RotationRepeat<String>(0.0, listOf(" I will wash the dishes tonight."))
  val lateInput = replay(lateFilter, listOf(Triple("out1", out(" I will wash the dishes"), 2500.0), Triple("out1~", voice(500), 2550.0), Triple("in", input("我明天会洗碗"), 2800.0), Triple("out2", out(" tomorrow."), 3500.0)))
  check(lateInput == listOf("out1", "out1~", "in", "out2") && lateFilter.droppedPieces == 0, "output 300 ms before its input is heard whole, voice first ($lateInput)")
  val door = replay(RotationRepeat(0.0, listOf(" Please leave the door open tonight.")), listOf(Triple("v", voice(500), 2400.0), Triple("t", out(" Please leave the door open"), 2500.0), Triple("in", input("请让门开着"), 2800.0)))
  check(door == listOf("v", "t", "in"), "Sol's fresh words before their input are heard, voice and text ($door)")
  val tooLateFilter = RotationRepeat<String>(0.0, listOf(" Please leave the door open tonight."))
  val tooLate = replay(tooLateFilter, listOf(Triple("t", out(" Please leave the door open"), 2500.0), Triple("in", input("请让门开着"), 3800.0), Triple("next", out(" for the cat."), 4500.0)))
  check(tooLate == listOf("in", "next") && tooLateFilter.droppedText == " Please leave the door open", "input after the grace: the run is a replay ($tooLate)")
  val behind = RotationRepeat<String>(0.0, listOf(" Please leave the door open tonight."))
  check(behind.deliver(out(" Please leave the door open"), "t", 2500.0, 2500.0).isEmpty() && behind.deliver(out(" for the cat."), "cat", 2900.0, 2900.0).isEmpty() &&
    behind.deadlineMs == 2500.0 + RotationRepeat.INPUT_GRACE_MS && behind.flush(2500.0 + RotationRepeat.INPUT_GRACE_MS) == listOf("cat") &&
    behind.droppedText == " Please leave the door open", "pieces behind a run that waits for its input wait with it, then are decided as before")
  val againZh = replay(RotationRepeat(0.0, listOf("我今晚洗碗。")), listOf(Triple("i1", input(" I will wash"), 1000.0), Triple("t1", out("我今晚", "zh"), 2000.0), Triple("t2", out("洗碗。", "zh"), 2300.0)))
  check(againZh == listOf("i1", "t1", "t2"), "the same in Chinese ($againZh)")
  val replayed = RotationRepeat<String>(0.0, listOf("I will wash the dishes tonight."))
  val replayedKept = replay(replayed, listOf(Triple("t1", out("I will wash the dishes"), 2400.0), Triple("t2", out(" tonight."), 2700.0), Triple("i1", input("我们一起"), 3700.0), Triple("t3", out(" Then we can go"), 4400.0)))
  check(replayedKept == listOf("i1", "t3") && replayed.droppedText == "I will wash the dishes tonight.", "a replay before any input, none within the grace, is dropped ($replayedKept)")
  val replayedSoon = replay(RotationRepeat(0.0, listOf("I will wash the dishes tonight.")), listOf(Triple("t1", out("I will wash the dishes"), 2400.0), Triple("t2", out(" tonight."), 2700.0), Triple("i1", input("我们一起"), 3000.0), Triple("t3", out(" Then we can go"), 3700.0)))
  check(replayedSoon == listOf("t1", "t2", "i1", "t3"), "a replay followed by new input within the grace is heard ($replayedSoon)")
  val replayLate = replay(RotationRepeat(0.0, listOf("I will wash the dishes tonight.")), listOf(Triple("i1", input("我们一起"), 1000.0), Triple("t1", out("I will wash the dishes"), 2400.0), Triple("t2", out(" tonight."), 2700.0)))
  check(replayLate == listOf("i1", "t1", "t2"), "a replay after the first new input is heard ($replayLate)")
  val straddle = replay(RotationRepeat(0.0, listOf("This weekend, let's go")), listOf(Triple("t1", out("This weekend, let's go"), 2200.0), Triple("i1", input("超市买菜吧。"), 2300.0), Triple("t2", out(" to the supermarket to buy groceries."), 2600.0)))
  check(straddle == listOf("t1", "i1", "t2"), "a sentence across the switch, input within the grace: all heard ($straddle)")
  val straddleLate = replay(RotationRepeat(0.0, listOf("This weekend, let's go")), listOf(Triple("t1", out("This weekend, let's go"), 2200.0), Triple("i1", input("超市买菜吧。"), 3500.0), Triple("t2", out(" to the supermarket to buy groceries."), 3800.0)))
  check(straddleLate == listOf("i1", "t2"), "a sentence across the switch, input after the grace: the said-again part dropped ($straddleLate)")
  val sameOpening = replay(RotationRepeat(0.0, listOf(" I bought milk and eggs this morning.")), listOf(Triple("i1", input("我今天早上"), 3000.0), Triple("i2", input("买了面包。"), 4000.0), Triple("t1", out("I bought"), 4400.0), Triple("t2", out(" bread this morning."), 5300.0)))
  check(sameOpening == listOf("i1", "i2", "t1", "t2"), "the same opening said again is heard whole ($sameOpening)")
  val held = RotationRepeat<String>(0.0, listOf("I will wash the dishes tonight."))
  check(held.deliver(out("I will"), "t1", 1000.0, 1000.0).isEmpty() && held.deliver(input("洗碗"), "i1", 1100.0, 1100.0) == listOf("i1") &&
    held.deliver(out(" wash"), "t2", 1300.0, 1300.0) == listOf("t1", "t2") && held.state == RotationRepeat.State.DONE && held.firstInputMs == 1100.0,
    "held words are delivered with the first output after the replacement's input")
  check(RotationPlan.owesOutput(out(" cleaning,"), "en"), "output owed")
  check(RotationPlan.owesOutput(input("打扫完以后，"), "en"), "Chinese heard by the English session is owed")
  check(!RotationPlan.owesOutput(input(" want to clean the kitchen"), "en"), "English heard by the English session owes nothing")
  check(RotationPlan.owesOutput(input("cái nhỉ"), "en"), "a mishearing may still be translated")
  check(!RotationPlan.owesOutput(ServerEvent.Audio(ShortArray(6000)), "en") && RotationPlan.owesOutput(voiced, "en"), "silent chunks owe nothing")
  println("Rotation (Kotlin): $passes passed, $failures failed")
  if (failures > 0) kotlin.system.exitProcess(1)
}
