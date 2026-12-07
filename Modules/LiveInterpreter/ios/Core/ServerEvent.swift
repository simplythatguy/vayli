import Foundation

/// One thing the Live Translate server told us. Mirrors `ServerEvent` in src/live/protocol.ts.
enum ServerEvent: Equatable {
  enum TranscriptKind: Equatable { case input, interimInput, output }

  case setupComplete
  case audio(pcm: [Int16])
  case transcript(kind: TranscriptKind, text: String, language: String)
  case generationComplete
  case turnComplete
  case interrupted
  case goAway(timeLeft: String)
  case resumption(handle: String?, resumable: Bool)
}
