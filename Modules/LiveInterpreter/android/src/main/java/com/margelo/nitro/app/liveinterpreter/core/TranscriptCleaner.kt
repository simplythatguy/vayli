package com.margelo.nitro.app.liveinterpreter.core

/** Removes control tags the service leaves in input transcripts, e.g. "[zh-Already zh-Hans> ". */
object TranscriptCleaner {
  private val tag = Regex("""\[[^\[\]>]{1,40}>\s?""")

  fun clean(text: String): String = tag.replace(text, "")
}
