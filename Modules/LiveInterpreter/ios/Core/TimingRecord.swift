import Foundation

/// Stage timestamps of one utterance, before conversion to `UtteranceTiming`.
struct TimingRecord: Equatable {
  let utteranceId: String
  let sourceLanguage: String
  let speechStartMs: Double
  let firstAudioSentMs: Double
  let firstTranslationReceivedMs: Double
  let firstTranslationPlayedMs: Double
}
