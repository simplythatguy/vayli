package com.margelo.nitro.app.platform

import android.speech.tts.TextToSpeech
import android.speech.tts.Voice
import java.util.Locale

/** The best installed voice for a language: exact locale, works offline, highest quality. */
internal object VoiceChooser {
  fun locale(language: SpeechLanguage): Locale = when (language) {
    SpeechLanguage.ZH_CN -> Locale.SIMPLIFIED_CHINESE
    SpeechLanguage.EN_US -> Locale.US
  }

  fun best(tts: TextToSpeech, language: SpeechLanguage): Voice? {
    val wanted = locale(language)
    val voices = runCatching { tts.voices }.getOrNull() ?: return null
    return voices
      .filter { it.locale.language == wanted.language && it.locale.country == wanted.country }
      .filter { !it.isNetworkConnectionRequired && TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features }
      .maxWithOrNull(compareBy<Voice> { it.quality }.thenBy { -it.latency })
  }

  /**
   * Whether the engine can speak `language`. Google's engine lists its voices a moment after it connects, so a
   * language with data on the phone but no voice listed yet still counts.
   */
  fun canSpeak(tts: TextToSpeech, language: SpeechLanguage): Boolean =
    best(tts, language) != null || tts.isLanguageAvailable(locale(language)) >= TextToSpeech.LANG_AVAILABLE

  /** Sets the engine to speak `language`: its best voice, or, while the voice list loads, the engine's own for the locale. */
  fun select(tts: TextToSpeech, language: SpeechLanguage): Boolean {
    best(tts, language)?.let { return tts.setVoice(it) == TextToSpeech.SUCCESS }
    val locale = locale(language)
    return tts.isLanguageAvailable(locale) >= TextToSpeech.LANG_AVAILABLE && tts.setLanguage(locale) >= TextToSpeech.LANG_AVAILABLE
  }
}
