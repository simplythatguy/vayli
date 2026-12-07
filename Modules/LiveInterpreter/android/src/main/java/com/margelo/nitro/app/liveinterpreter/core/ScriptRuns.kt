package com.margelo.nitro.app.liveinterpreter.core

/** One stretch of a transcript in one script: `zh` (Han) or `en` (Latin). Units: Han characters or words. */
data class ScriptRun(val family: String, val text: String, val units: Int)

/** Splits a transcript by the script actually spoken. Same rules as ScriptRuns.swift. */
object ScriptRuns {
  private enum class Kind { HAN, LATIN, DIGIT, NEUTRAL }

  fun split(text: String): List<ScriptRun> {
    val points = text.codePoints().toArray()
    val kinds = points.map(::kind).toMutableList()
    var index = 0
    while (index < kinds.size) {
      if (kinds[index] != Kind.DIGIT) { index++; continue }
      var end = index
      while (end < kinds.size && kinds[end] == Kind.DIGIT) end++
      val before = if (index > 0) kinds[index - 1] else null
      val after = if (end < kinds.size) kinds[end] else null
      val resolved = if (before == Kind.HAN || after == Kind.HAN) Kind.HAN else Kind.LATIN
      for (position in index until end) kinds[position] = resolved
      index = end
    }
    val families = ArrayList<String>()
    val texts = ArrayList<StringBuilder>()
    val leading = StringBuilder()
    for ((point, kind) in points.zip(kinds)) {
      if (kind == Kind.NEUTRAL) {
        if (texts.isEmpty()) leading.appendCodePoint(point) else texts.last().appendCodePoint(point)
        continue
      }
      val family = if (kind == Kind.HAN) "zh" else "en"
      if (families.lastOrNull() == family) {
        texts.last().appendCodePoint(point)
      } else {
        families.add(family)
        texts.add(StringBuilder(leading).appendCodePoint(point))
        leading.setLength(0)
      }
    }
    return families.indices.map { ScriptRun(families[it], texts[it].toString(), units(texts[it].toString(), families[it])) }
  }

  fun units(text: String, family: String): Int {
    if (family == "zh") return text.codePoints().filter(::isHan).count().toInt()
    var words = 0
    var inWord = false
    text.codePoints().forEach { point ->
      val wordPoint = Character.isLetterOrDigit(point) || point == '\''.code || point == '’'.code
      if (wordPoint && !inWord) words++
      inWord = wordPoint
    }
    return words
  }

  fun isHan(point: Int): Boolean =
    point in 0x4E00..0x9FFF || point in 0x3400..0x4DBF || point in 0xF900..0xFAFF || point in 0x20000..0x2A6DF

  private fun kind(point: Int): Kind = when {
    isHan(point) -> Kind.HAN
    point in '0'.code..'9'.code -> Kind.DIGIT
    point in 0x3040..0x30FF || point in 0xAC00..0xD7AF -> Kind.NEUTRAL
    Character.isLetter(point) -> Kind.LATIN
    else -> Kind.NEUTRAL
  }

  /** Letters, digits and Han characters only, lowercased, for comparing transcripts. */
  fun normalized(text: String): String {
    val builder = StringBuilder()
    text.lowercase().codePoints().forEach { if (Character.isLetterOrDigit(it)) builder.appendCodePoint(it) }
    return builder.toString()
  }
}
