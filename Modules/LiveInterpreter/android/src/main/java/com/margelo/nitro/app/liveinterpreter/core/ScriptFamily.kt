package com.margelo.nitro.app.liveinterpreter.core

/** Which of Ting's two languages a transcript is written in, from its characters (see ScriptFamily.swift). */
enum class ScriptFamily(val languageFamily: String?) {
  CHINESE("zh"), ENGLISH("en"), OTHER(null);

  companion object {
    fun of(text: String): ScriptFamily {
      var han = 0
      var kana = 0
      var ascii = 0
      var otherLetters = 0
      var index = 0
      while (index < text.length) {
        val code = text.codePointAt(index)
        when (code) {
          in 0x4E00..0x9FFF, in 0x3400..0x4DBF, in 0xF900..0xFAFF -> han++
          in 0x3040..0x30FF -> kana++
          in 0x41..0x5A, in 0x61..0x7A -> ascii++
          else -> if (Character.isLetter(code)) otherLetters++
        }
        index += Character.charCount(code)
      }
      if (han > 0 && kana == 0 && han >= ascii) return CHINESE
      if (ascii > 0 && han == 0 && kana == 0 && otherLetters * 10 <= ascii) return ENGLISH
      return OTHER
    }
  }
}
