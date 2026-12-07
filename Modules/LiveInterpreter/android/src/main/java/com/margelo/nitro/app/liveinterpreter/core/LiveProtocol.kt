package com.margelo.nitro.app.liveinterpreter.core

import android.util.Base64
import java.net.URLEncoder
import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.json.JSONArray
import org.json.JSONObject

/** Gemini Live Translate wire format; the same messages as src/live/protocol.ts (verified by tools/live-probe). */
object LiveProtocol {
  const val MODEL = "gemini-4-live-translate"
  const val ENDPOINT =
    "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"
  const val INPUT_SAMPLE_RATE = 16_000
  const val OUTPUT_SAMPLE_RATE = 24_000
  const val AUDIO_STREAM_END = """{"realtimeInput":{"audioStreamEnd":true}}"""

  fun url(apiKey: String): String = "$ENDPOINT?key=${URLEncoder.encode(apiKey, "UTF-8")}"

  fun setupMessage(target: String, resumptionHandle: String?): String {
    val resumption = JSONObject()
    if (resumptionHandle != null) resumption.put("handle", resumptionHandle)
    val translation = JSONObject().put("targetLanguageCode", target).put("echoTargetLanguage", false)
    val generation = JSONObject().put("responseModalities", JSONArray().put("AUDIO")).put("translationConfig", translation)
    val setup = JSONObject()
      .put("model", "models/$MODEL")
      .put("inputAudioTranscription", JSONObject())
      .put("outputAudioTranscription", JSONObject())
      .put("generationConfig", generation)
      .put("sessionResumption", resumption)
      .put("contextWindowCompression", JSONObject().put("slidingWindow", JSONObject()))
    return JSONObject().put("setup", setup).toString()
  }

  /** Base64 is JSON-safe, so the hot path concatenates instead of serializing. */
  fun audioMessage(samples: ShortArray): String {
    val bytes = ByteBuffer.allocate(samples.size * 2).order(ByteOrder.LITTLE_ENDIAN)
    bytes.asShortBuffer().put(samples)
    val data = Base64.encodeToString(bytes.array(), Base64.NO_WRAP)
    return """{"realtimeInput":{"audio":{"data":"$data","mimeType":"audio/pcm;rate=16000"}}}"""
  }

  fun parse(text: String): List<ServerEvent> {
    val root = runCatching { JSONObject(text) }.getOrNull() ?: return emptyList()
    val events = ArrayList<ServerEvent>()
    if (root.has("setupComplete")) events.add(ServerEvent.SetupComplete)
    root.optJSONObject("serverContent")?.let { content ->
      val parts = content.optJSONObject("modelTurn")?.optJSONArray("parts")
      if (parts != null) {
        for (index in 0 until parts.length()) {
          val data = parts.optJSONObject(index)?.optJSONObject("inlineData")?.optString("data", "") ?: ""
          if (data.isNotEmpty()) events.add(ServerEvent.Audio(pcm(Base64.decode(data, Base64.DEFAULT))))
        }
      }
      val kinds = listOf(
        "interimInputTranscription" to ServerEvent.TranscriptKind.INTERIM_INPUT,
        "inputTranscription" to ServerEvent.TranscriptKind.INPUT,
        "outputTranscription" to ServerEvent.TranscriptKind.OUTPUT,
      )
      for ((key, kind) in kinds) {
        val transcription = content.optJSONObject(key) ?: continue
        if (transcription.has("text")) {
          events.add(ServerEvent.Transcript(kind, transcription.optString("text"), transcription.optString("languageCode", "")))
        }
      }
      if (content.optBoolean("interrupted")) events.add(ServerEvent.Interrupted)
      if (content.optBoolean("generationComplete")) events.add(ServerEvent.GenerationComplete)
      if (content.optBoolean("turnComplete")) events.add(ServerEvent.TurnComplete)
    }
    root.optJSONObject("goAway")?.let { events.add(ServerEvent.GoAway(it.optString("timeLeft", ""))) }
    root.optJSONObject("sessionResumptionUpdate")?.let { update ->
      val handle = update.optString("newHandle", "").ifEmpty { null }
      events.add(ServerEvent.Resumption(handle, update.optBoolean("resumable")))
    }
    return events
  }

  fun pcm(bytes: ByteArray): ShortArray {
    val samples = ShortArray(bytes.size / 2)
    ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(samples)
    return samples
  }

  /** A protobuf JSON duration ("50s", "1.5s") in ms; null when it is not one. */
  fun durationMs(text: String): Double? = if (text.endsWith("s")) text.dropLast(1).toDoubleOrNull()?.times(1000) else null
}
