// Checks the Android engine's HeldAudio: bounded when it cannot spill, order kept across segment files,
// and the files on disk bounded by the waiting audio plus one segment. Run: sh Modules/LiveInterpreter/tests/kotlin/run.sh
import com.margelo.nitro.app.liveinterpreter.core.HeldAudio
import java.io.File
import java.nio.file.Files
import java.util.concurrent.TimeUnit

var failures = 0
var passes = 0
fun check(condition: Boolean, message: String) {
  if (condition) passes++ else { failures++; println("FAIL: $message") }
}

fun item(n: Int) = HeldAudio.Item(0, ShortArray(6000) { n.toShort() }, false)

fun main() {
  // Cannot spill: a directory under a regular file can never be created.
  val blocker = Files.createTempFile("held-blocker", "").toFile()
  val stuck = HeldAudio("t", File(blocker, "spill"), memoryLimitSamples = 24_000, maxSamples = 240_000)
  val worker = Thread { for (n in 1..30) stuck.append(item(n)) }.also { it.start() }
  worker.join(TimeUnit.SECONDS.toMillis(3))
  check(!worker.isAlive, "append returns when the spill file cannot be written")
  if (worker.isAlive) { println("HeldAudio (Kotlin): hung"); kotlin.system.exitProcess(1) }
  check(stuck.memoryBytes <= 24_000 * 2, "memory stays under the limit without a file (${stuck.memoryBytes} B)")
  check(stuck.droppedSamples == 26 * 6000 && stuck.totalSamples == 4 * 6000, "the 26 oldest dropped and counted (${stuck.droppedSamples})")
  val kept = generateSequence { stuck.popFirst() }.map { it.pcm[0].toInt() }.toList()
  check(kept == (27..30).toList(), "the newest kept, in order ($kept)")
  blocker.delete()

  // A standing backlog of 20 items while 2,000 more pass through.
  val directory = Files.createTempDirectory("held-segments").toFile()
  val held = HeldAudio("t", directory, memoryLimitSamples = 12_000, maxSamples = 2_400_000, segmentBytes = 60_000)
  fun diskBytes() = directory.listFiles()?.sumOf { it.length() } ?: 0L
  var next = 1
  var expected = 1
  var inOrder = true
  var peakDisk = 0L
  repeat(20) { held.append(item(next++)) }
  repeat(2000) {
    held.append(item(next++))
    held.popFirst()?.let { inOrder = inOrder && it.pcm[0] == expected.toShort(); expected++ }
    peakDisk = maxOf(peakDisk, diskBytes())
  }
  val liveBytes = 20L * (9 + 6000 * 2)
  check(inOrder, "order kept across segments")
  check(peakDisk <= liveBytes + 60_000 + 9 + 12_000, "disk stays at the live backlog plus one segment (peak $peakDisk B, live $liveBytes B)")
  while (held.popFirst() != null) {}
  check(held.isEmpty && diskBytes() == 0L, "every segment file deleted once drained")
  directory.delete()
  println("HeldAudio (Kotlin): $passes passed, $failures failed")
  if (failures > 0) kotlin.system.exitProcess(1)
}
