package com.margelo.nitro.app.liveinterpreter.core

/**
 * Which of Ting's two languages was spoken, from transcripts, and whether a translation is usable.
 * The same rules as ios/Core/SpokenLanguage.swift (unit-tested there).
 */
object SpokenLanguage {
  private class Counts(text: String) {
    var han = 0
    var kana = 0
    var ascii = 0
    var otherLetters = 0

    init {
      text.codePoints().forEach { point ->
        when {
          point in 0x3040..0x30FF -> kana += 1
          point in 0x41..0x5A || point in 0x61..0x7A -> ascii += 1
          ScriptRuns.isHan(point) -> han += 1
          Character.isLetter(point) -> otherLetters += 1
        }
      }
    }
  }

  /** `zh` or `en` for text in Ting's scripts (a mix by units); null for text heard as another language. */
  fun family(text: String): String? {
    val counts = Counts(text)
    if (counts.kana > 0 || counts.han + counts.ascii == 0 || counts.otherLetters * 10 > counts.ascii + counts.han) return null
    val runs = ScriptRuns.split(text)
    val zh = runs.filter { it.family == "zh" }.sumOf { it.units }
    val en = runs.filter { it.family == "en" }.sumOf { it.units }
    return if (zh >= en && zh > 0) "zh" else "en"
  }

  /** The language most likely spoken when no session heard Ting's scripts (SpokenLanguage.swift). */
  fun guess(misheard: List<String>): String {
    val counts = misheard.map(::Counts)
    if (counts.any { it.han > 0 || (it.otherLetters > 0 && it.kana == 0) }) return "zh"
    if (counts.any { it.kana > 0 }) return "en"
    return "zh"
  }

  /** A translation piece without phonetic symbols (IPA and its modifiers). */
  fun cleanTranslation(piece: String): String {
    val out = StringBuilder()
    piece.codePoints().forEach { point -> if (point !in 0x0250..0x02FF && point !in 0x1D00..0x1DBF) out.appendCodePoint(point) }
    return out.toString()
  }

  /** Whether a translation into `target` says something in that language's script. */
  fun isUsable(translation: String, target: String): Boolean {
    val counts = Counts(cleanTranslation(translation))
    return when (LanguageFamily.of(target)) {
      "zh" -> counts.han > 0
      "en" -> counts.ascii > 0 && counts.ascii >= counts.otherLetters && counts.kana == 0
      else -> true
    }
  }
}
