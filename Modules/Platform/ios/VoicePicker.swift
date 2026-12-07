import AVFoundation

/// Chooses the installed voice for a language, by exact BCP 47 tag.
///
/// Known iOS problem: with Siri set to Cantonese, asking for a voice by language
/// (`AVSpeechSynthesisVoice(language: "zh-CN")`, or an utterance with no voice) can resolve to the
/// Cantonese Siri-linked voice and read Mandarin text in Cantonese. So the player never resolves a
/// voice by language: it lists the installed voices, keeps only those whose own language is exactly
/// `zh-CN` (never `zh-HK`, `zh-TW` or `yue`), drops novelty and Personal Voice entries, prefers modern voices over the old
/// MacinTalk ones, takes the highest quality, and sets that voice on the utterance by identifier.
enum VoicePicker {
  static func best(for language: SpeechLanguage) -> AVSpeechSynthesisVoice? {
    let tag = language.stringValue
    let candidates = AVSpeechSynthesisVoice.speechVoices().filter { voice in
      voice.language == tag && !isNoveltyOrPersonal(voice)
    }
    return candidates.max { a, b in
      if isLegacy(a) != isLegacy(b) { return isLegacy(a) }
      if a.quality.rawValue != b.quality.rawValue { return a.quality.rawValue < b.quality.rawValue }
      return a.identifier > b.identifier
    }
  }

  /// The old MacinTalk voices (Fred, Albert, Bahh…) are robotic; any modern voice is preferred.
  private static func isLegacy(_ voice: AVSpeechSynthesisVoice) -> Bool {
    voice.identifier.hasPrefix("com.apple.speech.synthesis.voice.")
  }

  private static func isNoveltyOrPersonal(_ voice: AVSpeechSynthesisVoice) -> Bool {
    if #available(iOS 17.0, *) {
      return voice.voiceTraits.contains(.isNoveltyVoice) || voice.voiceTraits.contains(.isPersonalVoice)
    }
    return false
  }
}
