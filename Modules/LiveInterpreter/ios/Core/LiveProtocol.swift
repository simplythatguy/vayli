import Foundation

/// Gemini Live Translate wire format. Byte-for-byte the messages in src/live/protocol.ts, which
/// tools/live-probe verified against the live service.
enum LiveProtocol {
  static let model = "gemini-4-live-translate"
  static let endpoint =
    "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"
  static let inputSampleRate = 16_000
  static let outputSampleRate = 24_000

  static func url(apiKey: String) -> URL? {
    var components = URLComponents(string: endpoint)
    components?.queryItems = [URLQueryItem(name: "key", value: apiKey)]
    return components?.url
  }

  static func setupMessage(target: String, resumptionHandle: String?) -> String {
    var resumption: [String: Any] = [:]
    if let handle = resumptionHandle { resumption["handle"] = handle }
    let setup: [String: Any] = [
      "setup": [
        "model": "models/\(model)",
        "inputAudioTranscription": [String: Any](),
        "outputAudioTranscription": [String: Any](),
        "generationConfig": [
          "responseModalities": ["AUDIO"],
          "translationConfig": ["targetLanguageCode": target, "echoTargetLanguage": false],
        ],
        "sessionResumption": resumption,
        "contextWindowCompression": ["slidingWindow": [String: Any]()],
      ]
    ]
    let data = (try? JSONSerialization.data(withJSONObject: setup, options: [.sortedKeys])) ?? Data()
    return String(decoding: data, as: UTF8.self)
  }

  /// Base64 is JSON-safe, so the hot path concatenates instead of serializing.
  static func audioMessage(_ samples: [Int16]) -> String {
    let data = samples.withUnsafeBufferPointer { Data(buffer: $0) }
    return "{\"realtimeInput\":{\"audio\":{\"data\":\"\(data.base64EncodedString())\",\"mimeType\":\"audio/pcm;rate=16000\"}}}"
  }

  static let audioStreamEndMessage = "{\"realtimeInput\":{\"audioStreamEnd\":true}}"

  static func parse(_ data: Data) -> [ServerEvent] {
    guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return [] }
    var events: [ServerEvent] = []
    if root["setupComplete"] != nil { events.append(.setupComplete) }
    if let content = root["serverContent"] as? [String: Any] {
      let parts = ((content["modelTurn"] as? [String: Any])?["parts"] as? [[String: Any]]) ?? []
      for part in parts {
        if let inline = part["inlineData"] as? [String: Any], let base64 = inline["data"] as? String,
           let bytes = Data(base64Encoded: base64) {
          events.append(.audio(pcm: pcm(from: bytes)))
        }
      }
      let kinds: [(String, ServerEvent.TranscriptKind)] = [
        ("interimInputTranscription", .interimInput), ("inputTranscription", .input), ("outputTranscription", .output),
      ]
      for (key, kind) in kinds {
        if let transcription = content[key] as? [String: Any], let text = transcription["text"] as? String {
          events.append(.transcript(kind: kind, text: text, language: transcription["languageCode"] as? String ?? ""))
        }
      }
      if content["interrupted"] as? Bool == true { events.append(.interrupted) }
      if content["generationComplete"] as? Bool == true { events.append(.generationComplete) }
      if content["turnComplete"] as? Bool == true { events.append(.turnComplete) }
    }
    if let goAway = root["goAway"] as? [String: Any] {
      events.append(.goAway(timeLeft: goAway["timeLeft"] as? String ?? ""))
    }
    if let update = root["sessionResumptionUpdate"] as? [String: Any] {
      let handle = (update["newHandle"] as? String).flatMap { $0.isEmpty ? nil : $0 }
      events.append(.resumption(handle: handle, resumable: update["resumable"] as? Bool ?? false))
    }
    return events
  }

  /// A protobuf JSON duration ("50s", "1.5s") in ms; nil when it is not one.
  static func durationMs(_ text: String) -> Double? {
    guard text.hasSuffix("s"), let seconds = Double(text.dropLast()) else { return nil }
    return seconds * 1000
  }

  static func pcm(from bytes: Data) -> [Int16] {
    let count = bytes.count / 2
    var samples = [Int16](repeating: 0, count: count)
    samples.withUnsafeMutableBytes { target in
      _ = bytes.copyBytes(to: target.bindMemory(to: UInt8.self), count: count * 2)
    }
    return samples.map { Int16(littleEndian: $0) }
  }
}
