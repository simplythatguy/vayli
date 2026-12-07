import Foundation

/// Mutable record of one stretch of speech, owned by `UtteranceTracker`.
final class Utterance {
  let id: String
  let speechStartMs: Double
  let firstAudioSentMs: Double
  /// Absolute 16 kHz sample range in the microphone stream; -1 when unknown.
  let startSample: Int64
  var endSample: Int64 = -1
  var speechEndMs: Double?
  var language: String?
  /// Source text as each session transcribed it (both sessions hear the same speech).
  var sourceBySession: [String: String] = [:]
  var languageBySession: [String: String] = [:]
  var sourceLastMs = 0.0
  var isSourceFinal = false
  var translation = ""
  var translationSession = ""
  var translationLanguage = ""
  var translationLastMs = 0.0
  var isTranslationFinal = false
  var translationReceivedMs: Double?

  /// The session whose transcript is shown. Texts not clearly written in English or Chinese
  /// (misheard as another language) are skipped when a clean one exists. Among clean texts of
  /// the majority script, the session targeting that language wins (its Chinese uses simplified
  /// characters), unless another session's text in the same script is clearly more complete.
  var sourceSession: String {
    let clean = sourceBySession.compactMap { session, text -> (String, String, String)? in
      guard let family = ScriptFamily.of(text).languageFamily else { return nil }
      return (session, text, family)
    }
    guard !clean.isEmpty else { return sourceBySession.max { $0.value.count < $1.value.count }?.key ?? "" }
    let chinese = clean.filter { $0.2 == "zh" }.map { $0.1.count }.reduce(0, +)
    let english = clean.filter { $0.2 == "en" }.map { $0.1.count }.reduce(0, +)
    let family = chinese * 3 >= english ? (chinese > 0 ? "zh" : "en") : "en"
    let sameScript = clean.filter { $0.2 == family }
    let matching = sameScript.first { LanguageFamily.of($0.0) == family }
    let longest = sameScript.max { $0.1.count < $1.1.count }
    guard let matching else { return longest?.0 ?? "" }
    if let longest, longest.1.count > matching.1.count + 3 { return longest.0 }
    return matching.0
  }

  /// Language of the shown text: the script's family, refined by the service's label when it agrees.
  var sourceLanguage: String {
    let session = sourceSession
    let text = sourceBySession[session] ?? ""
    let label = languageBySession[session] ?? ""
    guard let family = ScriptFamily.of(text).languageFamily else { return label }
    return LanguageFamily.of(label) == family ? label : family
  }

  var source: String {
    sourceBySession[sourceSession] ?? ""
  }

  init(id: String, speechStartMs: Double, firstAudioSentMs: Double, startSample: Int64) {
    self.id = id
    self.speechStartMs = speechStartMs
    self.firstAudioSentMs = firstAudioSentMs
    self.startSample = startSample
  }
}
