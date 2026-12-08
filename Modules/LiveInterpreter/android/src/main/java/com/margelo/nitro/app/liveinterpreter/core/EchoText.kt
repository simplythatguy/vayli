package com.margelo.nitro.app.liveinterpreter.core

/**
 * Source captions that are the microphone hearing the loudspeaker, judged by what it said (EchoText.swift):
 * the played text as one running text; one character only as the next played character after the last echo
 * fragment; a fragment lining up with it in order (one character in four may be
 * missing; two and three characters exactly) at or after the last echo fragment is echo, earlier only when six
 * characters or more. No time window.
 */
class EchoText {
  private val played = ArrayList<Pair<Double, Char>>()
  private var forgotten = 0
  private var cursor = 0
  private var singleStep = false

  fun played(text: String, atMs: Double) {
    for (character in normalized(text)) played.add(atMs to character)
    forget(atMs - WINDOW_MS)
  }

  fun isEcho(fragment: String, atMs: Double): Boolean {
    forget(atMs - WINDOW_MS)
    val needle = normalized(fragment).toCharArray()
    if (needle.isEmpty() || played.isEmpty()) return false
    // One character: echo only as the very next played character after the last echo fragment.
    if (needle.size == 1) {
      val next = cursor - forgotten
      if (next < 0 || next >= played.size || played[next].second != needle[0]) return false
      cursor += 1
      singleStep = true
      return true
    }
    // After a one-character step (maybe a reply that matched by chance) the next fragment may start at it.
    val from = if (singleStep) cursor - 1 else cursor
    singleStep = false
    val required = needle.size - needle.size / 4
    var earlier: Int? = null
    for (start in played.indices) {
      val first = played[start].second
      if (first != needle[0] && !(needle.size >= 4 && first == needle[1])) continue
      val span = minOf(played.size - start, if (needle.size < 4) needle.size else needle.size + needle.size / 4 + 1)
      val (count, end) = inOrder(needle, CharArray(span) { played[start + it].second })
      if (count < required) continue
      val position = forgotten + start
      if (position >= from) {
        cursor = position + end
        return true
      }
      if (earlier == null) earlier = position + end
    }
    val found = earlier ?: return false
    if (needle.size < ANYWHERE_LENGTH) return false
    cursor = maxOf(cursor, found)
    return true
  }

  private fun forget(beforeMs: Double) {
    var old = 0
    while (old < played.size && played[old].first < beforeMs) old += 1
    if (old == 0) return
    played.subList(0, old).clear()
    forgotten += old
  }

  companion object {
    const val WINDOW_MS = 8000.0
    const val ANYWHERE_LENGTH = 6

    /** Longest common subsequence of [needle] within [text]: its length, and where in [text] it ends. */
    fun inOrder(needle: CharArray, text: CharArray): Pair<Int, Int> {
      val row = IntArray(text.size + 1)
      for (character in needle) {
        var diagonal = 0
        for (index in text.indices) {
          val above = row[index + 1]
          row[index + 1] = if (character == text[index]) diagonal + 1 else maxOf(above, row[index])
          diagonal = above
        }
      }
      val count = row[text.size]
      return count to row.indexOfFirst { it == count }
    }

    fun normalized(text: String) = text.lowercase().filter { it.isLetterOrDigit() }
  }
}
