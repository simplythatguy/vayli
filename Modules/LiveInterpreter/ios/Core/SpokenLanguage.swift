import Foundation

/// Which of Ting's two languages was spoken, from transcripts, and whether a translation is usable.
///
/// Measured (tools/live-probe, 2026-12-07, docs/live-engine.md §1): both sessions' input transcripts
/// are the speech as said, never a translation. But a session sometimes hears the speech as another
/// language: Mandarin as Vietnamese or Japanese (with kanji), a short English "Sure." as Japanese
/// kana (そう, 3 of 3). Such text is not what was said and is never shown as the source.
enum SpokenLanguage {
  private struct Counts {
    var han = 0, kana = 0, ascii = 0, otherLetters = 0
    init(_ text: String) {
      for scalar in text.unicodeScalars {
        switch scalar.value {
        case 0x3040...0x30FF: kana += 1
        case 0x41...0x5A, 0x61...0x7A: ascii += 1
        default:
          if ScriptRuns.isHan(scalar) { han += 1 } else if CharacterSet.letters.contains(scalar) { otherLetters += 1 }
        }
      }
    }
  }

  /// `zh` or `en` for text written in Ting's scripts (Han, English letters, or a mix of the two,
  /// by the larger number of units: Han characters against English words); nil for text heard as
  /// another language (kana, Vietnamese letters) or without letters.
  static func family(of text: String) -> String? {
    let counts = Counts(text)
    guard counts.kana == 0, counts.han + counts.ascii > 0, counts.otherLetters * 10 <= counts.ascii + counts.han else { return nil }
    let runs = ScriptRuns.split(text)
    let zh = runs.filter { $0.family == "zh" }.reduce(0) { $0 + $1.units }
    let en = runs.filter { $0.family == "en" }.reduce(0) { $0 + $1.units }
    return zh >= en && zh > 0 ? "zh" : "en"
  }

  /// The language most likely spoken when no session heard Ting's scripts. Han characters (Mandarin
  /// heard as Japanese with kanji) or non-English Latin letters (Mandarin heard as Vietnamese) mean
  /// Chinese; kana alone (a short English word heard as Japanese) means English.
  static func guess(fromMisheard texts: [String]) -> String {
    let counts = texts.map(Counts.init)
    if counts.contains(where: { $0.han > 0 || ($0.otherLetters > 0 && $0.kana == 0) }) { return "zh" }
    if counts.contains(where: { $0.kana > 0 }) { return "en" }
    return "zh"
  }

  /// A translation piece without phonetic symbols (IPA and its modifiers: a spoken "Yes." once came
  /// back as "ə.").
  static func cleanTranslation(_ piece: String) -> String {
    String(String.UnicodeScalarView(piece.unicodeScalars.filter { scalar in
      !(0x0250...0x02FF).contains(scalar.value) && !(0x1D00...0x1DBF).contains(scalar.value)
    }))
  }

  /// Whether a translation into `target` says something in that language's script: a Han
  /// character for Chinese; English letters (more than any other letters) for English.
  static func isUsable(translation: String, target: String) -> Bool {
    let counts = Counts(cleanTranslation(translation))
    switch LanguageFamily.of(target) {
    case "zh": return counts.han > 0
    case "en": return counts.ascii > 0 && counts.ascii >= counts.otherLetters && counts.kana == 0
    default: return true
    }
  }
}
