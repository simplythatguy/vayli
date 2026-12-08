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
  /// Source text as each session transcribed it (both sessions hear the same speech), piece by
  /// piece with arrival times.
  var piecesBySession: [String: [(text: String, atMs: Double)]] = [:]
  var sourceBySession: [String: String] {
    piecesBySession.mapValues { $0.map(\.text).joined() }
  }
  var languageBySession: [String: String] = [:]
  var sourceLastMs = 0.0
  var isSourceFinal = false
  var translation = ""
  var translationSession = ""
  var translationLanguage = ""
  var translationLastMs = 0.0
  /// When its first translation piece arrived.
  var translationFirstMs: Double?
  var isTranslationFinal = false
  var translationReceivedMs: Double?

  /// The session whose transcript is shown, or "" when no session heard Ting's scripts (the speech
  /// was heard as another language; that text is not what was said). Among texts of the spoken
  /// language, the session targeting that language wins (its Chinese uses simplified characters),
  /// unless another session's text is clearly more complete.
  var sourceSession: String {
    let clean = sourceBySession.compactMap { session, text -> (session: String, text: String, family: String)? in
      SpokenLanguage.family(of: text).map { (session, text, $0) }
    }
    guard let spoken = Self.majority(clean.map { ($0.text, $0.family) }) else { return "" }
    let sameScript = clean.filter { $0.family == spoken }
    let longest = sameScript.max { $0.text.count < $1.text.count }
    guard let matching = sameScript.first(where: { LanguageFamily.of($0.session) == spoken }) else { return longest?.session ?? "" }
    if let longest, longest.text.count > matching.text.count + 3 { return longest.session }
    return matching.session
  }

  /// The spoken language (`zh` or `en`) by units over the sessions' clean texts.
  private static func majority(_ texts: [(text: String, family: String)]) -> String? {
    guard !texts.isEmpty else { return nil }
    var zh = 0, en = 0
    for (text, _) in texts {
      for run in ScriptRuns.split(text) {
        if run.family == "zh" { zh += run.units } else { en += run.units }
      }
    }
    return zh >= en && zh > 0 ? "zh" : "en"
  }

  /// The language spoken (`zh` or `en`): from the text in Ting's scripts, else a guess from what the
  /// sessions misheard; nil before any source text.
  var spokenFamily: String? {
    let session = sourceSession
    if !session.isEmpty { return SpokenLanguage.family(of: sourceBySession[session] ?? "") }
    let texts = sourceBySession.values.filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
    return texts.isEmpty ? nil : SpokenLanguage.guess(fromMisheard: Array(texts))
  }

  /// The spoken language as a code: `en`, or for Chinese the session's `zh-Hans` / `zh-Hant` label
  /// when it agrees, else `zh`. Never another language's label.
  var sourceLanguage: String {
    guard let family = spokenFamily else { return "" }
    let label = languageBySession[sourceSession] ?? ""
    if family == "zh" { return LanguageFamily.of(label) == "zh" ? label : "zh" }
    return "en"
  }

  /// The translation says something in its target's script.
  var isTranslationUsable: Bool {
    SpokenLanguage.isUsable(translation: translation, target: translationSession)
  }

  var source: String {
    sourceBySession[sourceSession] ?? ""
  }

  /// The shown source text split by the script actually spoken, each run with when its first and
  /// last characters arrived. The runs' texts joined equal the shown (trimmed) text.
  var segments: [TranscriptUpdate.Segment] {
    var characters: [(Character, Double)] = []
    for piece in piecesBySession[sourceSession] ?? [] {
      for character in piece.text { characters.append((character, piece.atMs)) }
    }
    while let first = characters.first, first.0.isWhitespace || first.0.isNewline { characters.removeFirst() }
    while let last = characters.last, last.0.isWhitespace || last.0.isNewline { characters.removeLast() }
    var offset = 0
    return ScriptRuns.split(String(characters.map(\.0))).map { run in
      let count = run.text.count
      let slice = characters[offset..<(offset + count)]
      offset += count
      // Spaces and punctuation join the run before them; time the run by its own words.
      let worded = slice.filter { $0.0.isLetter || $0.0.isNumber }
      let times = (worded.isEmpty ? Array(slice) : worded).map(\.1)
      return TranscriptUpdate.Segment(family: run.family, text: run.text, units: run.units,
                                      startMs: times.min() ?? 0, endMs: times.max() ?? 0)
    }
  }

  init(id: String, speechStartMs: Double, firstAudioSentMs: Double, startSample: Int64) {
    self.id = id
    self.speechStartMs = speechStartMs
    self.firstAudioSentMs = firstAudioSentMs
    self.startSample = startSample
  }
}
