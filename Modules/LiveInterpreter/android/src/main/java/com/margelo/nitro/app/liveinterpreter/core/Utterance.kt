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
  /** When its first translation piece arrived. */
  var translationFirstMs: Double? = null
  var isTranslationFinal = false
  var translationReceivedMs: Double? = null

  /** The session whose transcript is shown, or "" when no session heard Ting's scripts (Utterance.swift). */
  val sourceSession: String
    get() {
      val clean = sourceBySession.mapNotNull { (session, text) -> SpokenLanguage.family(text)?.let { Triple(session, text, it) } }
      if (clean.isEmpty()) return ""
      var zh = 0
      var en = 0
      for ((_, text, _) in clean) for (run in ScriptRuns.split(text)) if (run.family == "zh") zh += run.units else en += run.units
      val spoken = if (zh >= en && zh > 0) "zh" else "en"
      val sameScript = clean.filter { it.third == spoken }
      val longest = sameScript.maxByOrNull { it.second.length }
      val matching = sameScript.firstOrNull { LanguageFamily.of(it.first) == spoken } ?: return longest?.first ?: ""
      if (longest != null && longest.second.length > matching.second.length + 3) return longest.first
      return matching.first
    }

  /** The language spoken (`zh` or `en`), else a guess from what the sessions misheard; null before any text. */
  val spokenFamily: String?
    get() {
      val session = sourceSession
      if (session.isNotEmpty()) return SpokenLanguage.family(sourceBySession[session] ?: "")
      val texts = sourceBySession.values.filter { it.isNotBlank() }
      return if (texts.isEmpty()) null else SpokenLanguage.guess(texts)
    }

  /** The translation says something in its target's script. */
  val isTranslationUsable: Boolean
    get() = SpokenLanguage.isUsable(translation, translationSession)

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

  /** `en`, or for Chinese the session's zh label when it agrees, else `zh`. Never another language's label. */
  val sourceLanguage: String
    get() {
      val family = spokenFamily ?: return ""
      val label = languageBySession[sourceSession] ?: ""
      return if (family == "zh") (if (LanguageFamily.of(label) == "zh") label else "zh") else "en"
    }
}
