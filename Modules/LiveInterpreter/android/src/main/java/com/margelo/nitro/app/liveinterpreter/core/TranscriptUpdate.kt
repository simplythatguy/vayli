package com.margelo.nitro.app.liveinterpreter.core

/** A grown or finished transcript for one utterance, before conversion to `TranscriptEvent`. */
data class TranscriptUpdate(
  val utteranceId: String,
  val isSource: Boolean,
  val sessionTarget: String,
  val language: String,
  val text: String,
  val isFinal: Boolean,
  val atMs: Double,
  val speechStartMs: Double,
  /** Source only: the text by script, with arrival times. */
  val segments: List<Segment> = emptyList(),
) {
  data class Segment(val family: String, val text: String, val units: Int, val startMs: Double, val endMs: Double)
}
