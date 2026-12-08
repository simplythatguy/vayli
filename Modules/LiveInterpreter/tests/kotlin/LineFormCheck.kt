// Checks the Android engine's LineForm against the learning core's lineForm, line for line
// (src/core/__tests__/fixtures/line-form.json). Run: sh Modules/LiveInterpreter/tests/kotlin/run.sh
import com.margelo.nitro.app.liveinterpreter.core.LineForm
import java.io.File

fun main(args: Array<String>) {
  val json = File(args[0]).readText()
  val row = Regex("\\{\\s*\"text\":\\s*\"((?:[^\"\\\\]|\\\\.)*)\",\\s*\"language\":\\s*\"(en|zh)\",\\s*\"asks\":\\s*(true|false),\\s*\"tells\":\\s*(true|false),\\s*\"echo\":\\s*(true|false),\\s*\"turn\":\\s*(true|false)\\s*\\}")
  val rows = row.findAll(json).toList()
  val differ = rows.filter { m ->
    val text = m.groupValues[1].replace("\\\"", "\"").replace("\\\\", "\\")
    val form = LineForm(text, m.groupValues[2])
    form.asks.toString() != m.groupValues[3] || form.tells.toString() != m.groupValues[4] || form.echo.toString() != m.groupValues[5] || form.turn.toString() != m.groupValues[6]
  }
  println("LineForm (Kotlin): ${rows.size - differ.size} of ${rows.size} lines as the core reads them")
  for (m in differ.take(10)) println("  differs: ${m.groupValues[1]} (${m.groupValues[2]})")
  if (rows.size < 400 || differ.isNotEmpty()) kotlin.system.exitProcess(1)
}
