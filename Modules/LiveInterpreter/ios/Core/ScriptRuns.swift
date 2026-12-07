import Foundation

/// One stretch of a transcript written in one script: Chinese (Han) or English (Latin).
struct ScriptRun: Equatable {
  /// `zh` or `en`.
  var family: String
  var text: String
  /// Han characters (`zh`) or words (`en`).
  var units: Int
}

/// Splits a transcript into runs by the script actually spoken. Measured (tools/live-probe,
/// mix-words): each session's input transcript keeps both languages of a mixed sentence in their
/// own scripts ("明天去Costco,你要什么吗?", "Can you pass the酱油, please?"), so the script is the
/// language. Spaces and punctuation join the run before them. Digits join an adjacent Han
/// character ("7点", "天上午10"), otherwise they are English (" 100%,", "at 10:00").
enum ScriptRuns {
  private enum Kind { case han, latin, digit, neutral }

  static func split(_ text: String) -> [ScriptRun] {
    let characters = Array(text)
    var kinds = characters.map(kind)
    // Digits take the script of an adjacent Han character, otherwise English.
    var index = 0
    while index < kinds.count {
      guard kinds[index] == .digit else { index += 1; continue }
      var end = index
      while end < kinds.count, kinds[end] == .digit { end += 1 }
      let before = index > 0 ? kinds[index - 1] : nil
      let after = end < kinds.count ? kinds[end] : nil
      let resolved: Kind = before == .han || after == .han ? .han : .latin
      for position in index..<end { kinds[position] = resolved }
      index = end
    }
    var runs: [ScriptRun] = []
    var leading = ""
    for (character, kind) in zip(characters, kinds) {
      switch kind {
      case .neutral:
        if runs.isEmpty { leading.append(character) } else { runs[runs.count - 1].text.append(character) }
      case .han, .latin, .digit:
        let family = kind == .han ? "zh" : "en"
        if let last = runs.last, last.family == family {
          runs[runs.count - 1].text.append(character)
        } else {
          runs.append(ScriptRun(family: family, text: leading + String(character), units: 0))
          leading = ""
        }
      }
    }
    if runs.isEmpty { return [] }
    return runs.map { ScriptRun(family: $0.family, text: $0.text, units: units(of: $0.text, family: $0.family)) }
  }

  /// Han characters for Chinese, words (letters or digits, with apostrophes) for English.
  static func units(of text: String, family: String) -> Int {
    if family == "zh" { return text.unicodeScalars.filter(isHan).count }
    var words = 0
    var inWord = false
    for scalar in text.unicodeScalars {
      let isWordScalar = CharacterSet.alphanumerics.contains(scalar) || scalar == "'" || scalar == "’"
      if isWordScalar && !inWord { words += 1 }
      inWord = isWordScalar
    }
    return words
  }

  static func isHan(_ scalar: Unicode.Scalar) -> Bool {
    switch scalar.value {
    case 0x4E00...0x9FFF, 0x3400...0x4DBF, 0xF900...0xFAFF, 0x20000...0x2A6DF: return true
    default: return false
    }
  }

  private static func kind(_ character: Character) -> Kind {
    guard let scalar = character.unicodeScalars.first else { return .neutral }
    if isHan(scalar) { return .han }
    if scalar.properties.numericType != nil, scalar.isASCII { return .digit }
    if CharacterSet.letters.contains(scalar) {
      // Kana and Hangul are not Ting's languages; they stay with the run they are in.
      if (0x3040...0x30FF).contains(scalar.value) || (0xAC00...0xD7AF).contains(scalar.value) { return .neutral }
      return .latin
    }
    return .neutral
  }

  /// Text reduced to letters, digits and Han characters, lowercased, for comparing transcripts.
  static func normalized(_ text: String) -> String {
    String(text.lowercased().unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }.map(Character.init))
  }
}
