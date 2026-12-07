import Foundation

/// Which of Ting's two languages a transcript is written in, judged from its characters.
/// Measured: the service's input transcription sometimes hears Mandarin as Vietnamese or
/// Japanese and labels languages loosely, so the label alone cannot pick the caption.
enum ScriptFamily: Equatable {
  case chinese, english, other

  static func of(_ text: String) -> ScriptFamily {
    var han = 0, kana = 0, ascii = 0, otherLetters = 0
    for scalar in text.unicodeScalars {
      switch scalar.value {
      case 0x4E00...0x9FFF, 0x3400...0x4DBF, 0xF900...0xFAFF: han += 1
      case 0x3040...0x30FF: kana += 1
      case 0x41...0x5A, 0x61...0x7A: ascii += 1
      default:
        if CharacterSet.letters.contains(scalar) { otherLetters += 1 }
      }
    }
    if han > 0 && kana == 0 && han >= ascii { return .chinese }
    if ascii > 0 && han == 0 && kana == 0 && otherLetters * 10 <= ascii { return .english }
    return .other
  }

  var languageFamily: String? {
    switch self {
    case .chinese: return "zh"
    case .english: return "en"
    case .other: return nil
    }
  }
}
