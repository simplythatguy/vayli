package com.margelo.nitro.app.liveinterpreter.core

/** Mutable record of one stretch of speech, owned by `UtteranceTracker` (see Utterance.swift). */
class Utterance(
  val id: String,
  val speechStartMs: Double,
  val firstAudioSentMs: Double,
  /** Absolute 16 kHz sample index in the microphone stream; -1 when unknown. */
  val startSample: Long,
) {
  var endSample = -1L
  var speechEndMs: Double? = null
  var language: String? = null
  /** Each session's source pieces with arrival times (both sessions hear the same speech). */
  val piecesBySession = LinkedHashMap<String, MutableList<Pair<String, Double>>>()
  val sourceBySession: Map<String, String>
    get() = piecesBySession.mapValues { (_, pieces) -> pieces.joinToString("") { it.first } }
  val languageBySession = HashMap<String, String>()
  var sourceLastMs = 0.0
  var isSourceFinal = false
  var translation = ""
  var translationSession = ""
  var translationLanguage = ""
  var translationLastMs = 0.0
  var isTranslationFinal = false
  var translationReceivedMs: Double? = null

  /** Clean text of the majority script, preferring the session targeting that language. */
  val sourceSession: String
    get() {
      val clean = sourceBySession.mapNotNull { (session, text) ->
        ScriptFamily.of(text).languageFamily?.let { Triple(session, text, it) }
      }
      if (clean.isEmpty()) return sourceBySession.maxByOrNull { it.value.length }?.key ?: ""
      val chinese = clean.filter { it.third == "zh" }.sumOf { it.second.length }
      val english = clean.filter { it.third == "en" }.sumOf { it.second.length }
      val family = if (chinese * 3 >= english && chinese > 0) "zh" else "en"
      val sameScript = clean.filter { it.third == family }
      val matching = sameScript.firstOrNull { LanguageFamily.of(it.first) == family }
      val longest = sameScript.maxByOrNull { it.second.length }
      if (matching == null) return longest?.first ?: ""
      if (longest != null && longest.second.length > matching.second.length + 3) return longest.first
      return matching.first
    }

  val source: String
    get() = sourceBySession[sourceSession] ?: ""

  /** The shown text by script, with when each run's words arrived (Utterance.swift). */
  val segments: List<TranscriptUpdate.Segment>
    get() {
      val characters = ArrayList<Pair<Int, Double>>()
      for ((text, atMs) in piecesBySession[sourceSession] ?: emptyList()) text.codePoints().forEach { characters.add(Pair(it, atMs)) }
      while (characters.isNotEmpty() && Character.isWhitespace(characters.first().first)) characters.removeAt(0)
      while (characters.isNotEmpty() && Character.isWhitespace(characters.last().first)) characters.removeAt(characters.size - 1)
      val text = StringBuilder().apply { characters.forEach { appendCodePoint(it.first) } }.toString()
      var offset = 0
      return ScriptRuns.split(text).map { run ->
        val count = run.text.codePointCount(0, run.text.length)
        val slice = characters.subList(offset, offset + count)
        offset += count
        val worded = slice.filter { Character.isLetterOrDigit(it.first) }.ifEmpty { slice }
        TranscriptUpdate.Segment(run.family, run.text, run.units, worded.minOf { it.second }, worded.maxOf { it.second })
      }
    }

  val sourceLanguage: String
    get() {
      val session = sourceSession
      val label = languageBySession[session] ?: ""
      val family = ScriptFamily.of(sourceBySession[session] ?: "").languageFamily ?: return label
      return if (LanguageFamily.of(label) == family) label else family
    }
}
