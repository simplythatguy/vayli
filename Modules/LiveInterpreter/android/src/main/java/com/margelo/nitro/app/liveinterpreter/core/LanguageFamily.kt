package com.margelo.nitro.app.liveinterpreter.core

/** Groups BCP-47 codes by spoken language: zh, zh-Hans and zh-Hant are all Chinese. */
object LanguageFamily {
  fun of(code: String): String {
    val lower = code.lowercase()
    if (lower.startsWith("zh") || lower.startsWith("cmn") || lower.startsWith("yue")) return "zh"
    if (lower.startsWith("en")) return "en"
    return lower.substringBefore('-')
  }
}
