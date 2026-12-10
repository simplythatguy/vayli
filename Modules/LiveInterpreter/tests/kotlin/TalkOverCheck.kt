// Checks the Android talk-over mirror (core/TalkOver.kt, CaptureGate.kt, EchoText.kt) against the cases the
// Swift core tests run (tests/swift/main.swift): the recorded echo captions, the gate, and the detector on the
// probe clips (zh-paragraph played, its echo 30 ms late at -6 dB in a room at -65 dBFS, zh-male over it at 20 s).
import com.margelo.nitro.app.liveinterpreter.core.CaptureGate
import com.margelo.nitro.app.liveinterpreter.core.EchoText
import com.margelo.nitro.app.liveinterpreter.core.ResumePoint
import com.margelo.nitro.app.liveinterpreter.core.TalkOverDetector
import com.margelo.nitro.app.liveinterpreter.core.WavCodec
import java.io.File
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.sqrt
import kotlin.system.exitProcess

var failures = 0
var passes = 0
fun check(ok: Boolean, message: String) {
  if (ok) passes += 1 else { failures += 1; println("FAIL $message") }
}

fun main(args: Array<String>) {
  val clips = File(args[0])
  // Recorded echo captions (simulator echo runs, 2026-12-07 05:35 gate off and 05:36 timing only).
  val gateOff = listOf(
    Triple(0.0, true, "那么，这就是"), Triple(1023.0, true, "周末"), Triple(1964.0, true, "的计划。周六"), Triple(3052.0, true, "早上，我想"),
    Triple(4024.0, true, "打扫厨房"), Triple(5022.0, true, "和客厅，"), Triple(6012.0, true, "因为地板"), Triple(6976.0, true, "真的很脏"),
    Triple(8053.0, true, "了。之后，"), Triple(9046.0, true, "我们可以步行"), Triple(10009.0, true, "去车站"), Triple(11004.0, true, "附近的市场，"),
    Triple(11981.0, true, "买一周的水果。"), Triple(13082.0, true, "下午，"), Triple(13992.0, true, "我同事要"), Triple(15042.0, true, "过来。所以"),
    Triple(15956.0, true, "请不要把鞋子"), Triple(16964.0, true, "留在走廊"), Triple(17966.0, true, "里。周日，"), Triple(18997.0, true, "我可能会"),
    Triple(19997.0, true, "睡个懒觉，"), Triple(20999.0, true, "然后也许我们可以"), Triple(21971.0, true, "晚上一起"), Triple(23013.0, true, "看电影。"),
    Triple(24790.0, false, "然后也许我们晚上一起"),
    Triple(27037.0, true, " we can watch a movie together in the evening. I bought我买了牛奶"), Triple(28017.0, true, " milk and eggs this和鸡蛋。"),
    Triple(29863.0, false, "我买了牛奶"), Triple(30857.0, false, "和鸡蛋。"),
  )
  val timingOnly = listOf(
    Triple(19963.0, true, "睡个懒觉，然后"), Triple(21047.0, true, "也许我们可以"), Triple(22008.0, true, "晚上一起"), Triple(22947.0, true, "看电影。"),
    Triple(26948.0, true, "我买了牛奶"), Triple(27952.0, true, "和鸡蛋，今天"), Triple(29042.0, true, "早上。"), Triple(29800.0, false, "我买了牛奶"),
    Triple(33025.0, true, "来碗"), Triple(33993.0, true, "蔬菜"), Triple(34972.0, true, "面怎么样？"), Triple(35713.0, false, "来碗"),
    Triple(35952.0, true, "来碗"), Triple(37762.0, false, "蔬菜面怎么"), Triple(37948.0, true, "蔬菜面怎么"), Triple(38934.0, true, "样？来碗"),
  )
  for ((name, run) in listOf("gate off" to gateOff, "timing only" to timingOnly)) {
    val echo = EchoText()
    for ((atMs, played, text) in run) if (played) echo.played(text, atMs) else check(echo.isEcho(text, atMs), "$name: echo caption $text found")
  }
  val echo = EchoText()
  echo.played("你今天晚上想吃饺子还是面条？", 0.0)
  check(echo.isEcho("你今天晚上想", 1500.0), "echo, in order")
  check(echo.isEcho("吃饺子面条", 2500.0), "echo dropping a word")
  check(!echo.isEcho("饺子", 3200.0), "a reply naming a word the echo has passed is kept")
  check(!echo.isEcho("我想吃面", 3400.0), "a new sentence is kept")
  check(!echo.isEcho("面条吧", 3600.0), "three characters out of order: kept")
  check(echo.isEcho("你今天晚上想吃饺子", 4000.0), "six characters or more anywhere: echo")
  val single = EchoText()
  single.played("我买了牛奶和鸡蛋。", 0.0)
  check(single.isEcho("我", 2800.0) && single.isEcho("买了牛奶", 3800.0), "the echo split as 我 + 买了牛奶: both caught")
  check(!single.isEcho("对", 4000.0) && !single.isEcho("嗯", 4200.0), "a reply's 对 and 嗯: kept")
  val chance = EchoText()
  chance.played("是的。是的。", 0.0)
  check(chance.isEcho("是", 2600.0) && chance.isEcho("是的", 2800.0), "a reply 是 equal to the next word: taken (cost); the phone's 是的 after it still caught")
  val reuse = EchoText()
  reuse.played("你要去商店吗？", 0.0)
  check(reuse.isEcho("去商店", 2500.0) && reuse.isEcho("你要去商店吗", 2900.0), "a reply 去商店 before its echo: taken (cost); the whole echo after it still caught")

  // The gate: clear at once; echo waits for 300 ms of newer audio; detector off decides at once.
  fun chunk(index: Int, audible: Boolean) = CaptureGate.Chunk(ShortArray(640), index * 640L, index * 40.0, index * 40.0 + 40, if (audible) listOf("zh-Hans") else emptyList(), false)
  val gate = CaptureGate(TalkOverDetector())
  val clear = gate.push(chunk(0, false)).first
  check(clear.size == 1 && clear[0].decision == CaptureGate.Decision.CLEAR, "clear decided at once")
  val decided = (1..9).flatMap { gate.push(chunk(it, true)).first }
  check(decided.size == 1 && decided[0].start == 640L && decided[0].isSilenced("en") && !decided[0].isSilenced("zh-Hans") && decided[0].isImmediate("zh-Hans"),
    "echo decided after the lookahead: EN silenced, ZH heard at once")
  check(CaptureGate(null).push(chunk(0, true)).first.single().decision == CaptureGate.Decision.ECHO, "detector off: decided at once")

  // The detector on recorded speech, as the Swift core test.
  val played = WavCodec.decode(File(clips, "zh-paragraph.wav").readBytes()).samples
  val talker = WavCodec.decode(File(clips, "zh-male.wav").readBytes()).samples
  var state = 7L
  var b0 = 0.0; var b1 = 0.0; var b2 = 0.0
  val raw = DoubleArray(played.size) {
    state = state * 6364136223846793005L + 1442695040888963407L
    val white = ((state ushr 11) % 2_000_000L).toDouble() / 1_000_000 - 1
    b0 = 0.99765 * b0 + white * 0.0990460; b1 = 0.96300 * b1 + white * 0.2965164; b2 = 0.57000 * b2 + white * 1.0526913
    b0 + b1 + b2 + white * 0.1848
  }
  val rms = sqrt(raw.sumOf { it * it } / raw.size)
  val room = DoubleArray(raw.size) { raw[it] / rms * Math.pow(10.0, -65.0 / 20) }
  fun level(from: Int): Double {
    val sum = (from until from + 160).sumOf { talker[it].toDouble() * talker[it] }
    val db = 20 * log10(sqrt(sum / 160) / 32768 + 1e-12)
    return ((db + 60) / 60).coerceIn(0.0, 1.0)
  }
  val talkerFirst = ((0 until talker.size / 160).firstOrNull { level(it * 160) >= 0.25 } ?: 0) * 160
  var keep: TalkOverDetector.Snapshot? = null
  fun feed(talkerAtMs: Double?, restore: TalkOverDetector.Snapshot? = null): Pair<List<TalkOverDetector.Onset>, TalkOverDetector.Stats> {
    val detector = TalkOverDetector()
    restore?.let(detector::restore)
    detector.reference.add(played, 0.0)
    val onsets = ArrayList<TalkOverDetector.Onset>()
    var start = 0
    while (start < played.size - 640) {
      val mic = ShortArray(640) { index ->
        val at = start + index
        var value = (if (at >= 480) played[at - 480] * 0.5 else 0.0) + room[at] * 32768
        if (talkerAtMs != null) {
          val t = at - (talkerAtMs * 16).toInt()
          if (t >= 0 && t < talker.size) value += talker[t]
        }
        value.coerceIn(-32767.0, 32767.0).toInt().toShort()
      }
      detector.process(mic, start.toLong(), start / 16.0)?.let { onsets.add(it) }
      start += 640
    }
    if (restore == null && talkerAtMs == null) keep = detector.snapshot
    return onsets to detector.stats
  }
  // Where a voice stopped for a talker resumes (ResumePoint, as tests/swift/talkover `units`): 24 kHz, two 200 ms
  // syllables with a 30 ms gap between them.
  fun tone(ms: Int) = ShortArray(ms * 24) { (8000 * Math.sin(2 * Math.PI * 200 * it / 24000.0)).toInt().toShort() }
  val syllables = tone(200) + ShortArray(30 * 24) + tone(200)
  val resumed = ResumePoint.sample(syllables, 330 * 24, 24000)
  check(resumed in 200 * 24..230 * 24, "stopped inside the second syllable: resumes at its start (the gap), got ${resumed / 24} ms")
  check(ResumePoint.sample(syllables, 215 * 24, 24000) == 215 * 24, "stopped in the gap: resumes where it stopped")
  check(ResumePoint.sample(tone(500), 400 * 24, 24000) == 400 * 24, "no dip within 300 ms: resumes where it stopped")
  check(ResumePoint.sample(syllables, 5, 24000) == 5, "stopped at the very start: resumes there")

  val (alone, aloneStats) = feed(null)
  check(alone.isEmpty(), "echo alone: no onset (${alone.map { it.atMs.toInt() }})")
  check(aloneStats.isReady && aloneStats.delayMs == 30.0, "echo path learned, 30 ms late: ${aloneStats.delayMs} ms, ${aloneStats.readyBands} bands")
  val (over, _) = feed(20_000.0)
  val firstSound = 20_000 + talkerFirst / 16.0
  check(over.isNotEmpty() && abs(over[0].atMs - firstSound) <= 250 && over[0].decidedAtMs - firstSound <= 400,
    "talker over the phone: onset near ${firstSound.toInt()} ms: ${over.map { it.atMs.toInt() to it.decidedAtMs.toInt() }}")
  // A kept path, written and read back as the engine stores it, restored: echo alone still never decides, and a
  // talker 2 s into the playback (before a detector learning from nothing is ready, about 4 s) is caught.
  val stored = keep?.encode()?.let(TalkOverDetector.Snapshot::decode)
  check(stored != null && stored.encode() == keep?.encode(), "the kept path survives its stored form")
  if (stored != null) {
    val (restoredAlone, _) = feed(null, stored)
    check(restoredAlone.isEmpty(), "restored path, echo alone: no onset (${restoredAlone.map { it.atMs.toInt() }})")
    val (early, _) = feed(2_000.0, stored)
    val (earlyCold, _) = feed(2_000.0)
    check(early.any { it.atMs >= 2_000 && it.atMs <= 2_600 + talkerFirst / 16.0 } && earlyCold.none { it.atMs <= 2_600 + talkerFirst / 16.0 },
      "a talker 2 s in: caught from a restored path (${early.take(2).map { it.atMs.toInt() }}), not from nothing (${earlyCold.take(2).map { it.atMs.toInt() }})")
  }
  println("TalkOver (Kotlin): $passes passed, $failures failed; talker onsets ${over.map { it.atMs.toInt() to it.decidedAtMs.toInt() }}")
  if (failures > 0) exitProcess(1)
}
