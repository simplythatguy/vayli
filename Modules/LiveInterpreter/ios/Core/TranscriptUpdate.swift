import Foundation

/// A grown or finished transcript for one utterance, before conversion to `TranscriptEvent`.
struct TranscriptUpdate: Equatable {
  enum Role: Equatable { case source, translation }
  let utteranceId: String
  let role: Role
  /// Target language code of the session that produced the text.
  let sessionTarget: String
  let language: String
  let text: String
  let isFinal: Bool
  let atMs: Double
  let speechStartMs: Double
}
