import Foundation

/// A grown or finished transcript for one utterance, before conversion to `TranscriptEvent`.
struct TranscriptUpdate: Equatable {
  enum Role: Equatable { case source, translation }
  /// A run of the source text in one script (`zh` or `en`), with when it arrived.
  struct Segment: Equatable {
    let family: String
    let text: String
    let units: Int
    let startMs: Double
    let endMs: Double
  }
  let utteranceId: String
  let role: Role
  /// Target language code of the session that produced the text.
  let sessionTarget: String
  let language: String
  let text: String
  let isFinal: Bool
  let atMs: Double
  let speechStartMs: Double
  /// Source only: the text by script (empty for translations).
  var segments: [Segment] = []
}
