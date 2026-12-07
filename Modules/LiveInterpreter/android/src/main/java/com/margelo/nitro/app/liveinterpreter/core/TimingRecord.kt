package com.margelo.nitro.app.liveinterpreter.core

/** Stage timestamps of one utterance, before conversion to `UtteranceTiming`. */
data class TimingRecord(
  val utteranceId: String,
  val sourceLanguage: String,
  val speechStartMs: Double,
  val firstAudioSentMs: Double,
  val firstTranslationReceivedMs: Double,
  val firstTranslationPlayedMs: Double,
)
