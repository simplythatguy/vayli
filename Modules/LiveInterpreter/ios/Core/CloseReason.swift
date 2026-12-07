import Foundation

/// Why a translation socket closed, from the WebSocket close code and reason text.
/// Measured: a bad key closes with 1007 "API key not valid…", an empty key with 1008
/// "Permission denied on the service.", an unknown model with 1008 "… is not found …".
enum CloseReason: Equatable {
  case keyRejected
  case network
  /// The server ended the session; `retryable` when another attempt can succeed.
  case server(detail: String, retryable: Bool)

  static func classify(code: Int, reason: String) -> CloseReason {
    let lower = reason.lowercased()
    if (code == 1007 || code == 1008) && (lower.contains("api key") || lower.contains("permission denied")) {
      return .keyRejected
    }
    switch code {
    case 0, 1006: return .network
    case 1000, 1001, 1011, 1012, 1013, 1014: return .server(detail: "\(code) \(reason)", retryable: true)
    default: return .server(detail: "\(code) \(reason)", retryable: false)
    }
  }
}
